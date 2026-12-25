use std::ffi::OsStr;
use std::fs::File;
use std::io::{self, Read};
use std::path::Path;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

use rustix::event::{PollFd, PollFlags, Timespec, poll};
use uuid::Uuid;

use super::line::Name;
use super::{Answered, Question, SignIn};
use crate::Size;
use crate::account::Account;
use crate::claude_line::{account_variables, line_shell};
use crate::environment::environment;
use crate::pseudo_terminal::{Start, Started, start};
use crate::terminals::{login_name, of_atlas};

const LONGEST_ANSWER: usize = 256 * 1024;

/// The questions to the tools. One runs at a time, because two at once may renew one sign-in and
/// lose it, and what each told is shared for a while.
#[derive(Clone, Default)]
pub struct SignIns(Arc<Shared>);

#[derive(Default)]
struct Shared {
    held: Mutex<Held>,
    changed: Condvar,
    limits: Limits,
    /// Whose home it asks in. None for that of the person who runs Atlas.
    account: Option<Account>,
}

struct Limits {
    /// How long an answer is shared.
    shared: Duration,
    /// How long the startup files may take. Past it their shell is ended, as no tool runs yet.
    startup: Duration,
    /// The same for a question in a folder, before a start: shorter than the start waits, so that the next
    /// press does not wait for a shell this one gave up.
    startup_before_a_start: Duration,
    /// How long a question holds back the next. It runs on, as none is ever ended.
    turn: Duration,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            shared: Duration::from_mins(1),
            startup: Duration::from_mins(1),
            startup_before_a_start: Duration::from_secs(25),
            turn: Duration::from_mins(1),
        }
    }
}

#[derive(Default)]
struct Held {
    questions: Vec<(Question, Stands)>,
    /// The question whose turn it is, and since when.
    running: Option<(Uuid, Instant)>,
}

enum Stands {
    /// By the thread with this number.
    Asked(Uuid),
    Answered(Answered, Instant),
}

impl Held {
    fn asked_by(&mut self, question: &Question, by: Uuid) -> Option<&mut Stands> {
        let mut questions = self.questions.iter_mut();
        let is_it = |stands: &Stands| matches!(stands, Stands::Asked(asked) if *asked == by);
        questions
            .find(|(asked, stands)| asked == question && is_it(stands))
            .map(|(_, stands)| stands)
    }
}

impl Shared {
    fn held(&self) -> MutexGuard<'_, Held> {
        self.held.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn account(&self) -> Option<Account> {
        self.account.clone().or_else(Account::of_this_person)
    }

    /// Waits for the turn of a question, and gives its number.
    fn take_turn(&self) -> Uuid {
        let mut held = self.held();
        while let Some((_, since)) = held.running {
            let left = self.limits.turn.saturating_sub(since.elapsed());
            if left.is_zero() {
                break;
            }
            let waited = self.changed.wait_timeout(held, left);
            held = waited.unwrap_or_else(PoisonError::into_inner).0;
        }
        let turn = Uuid::new_v4();
        held.running = Some((turn, Instant::now()));
        turn
    }

    /// The turn is over. An answer to a question that was forgotten meanwhile is dropped.
    fn answered(&self, question: &Question, asked: Uuid, turn: Option<Uuid>, answer: Answered) {
        let mut held = self.held();
        held.running.take_if(|(running, _)| turn == Some(*running));
        if let Some(stands) = held.asked_by(question, asked) {
            *stands = Stands::Answered(answer, Instant::now());
        }
        drop(held);
        self.changed.notify_all();
    }
}

impl SignIns {
    /// Waits for the answer to `question` no longer than `patience`. None says that the tool is
    /// still asked: it finishes, and a later call gets what it says.
    pub fn ask(&self, question: &Question, patience: Duration) -> Option<Answered> {
        let until = Instant::now() + patience;
        let Self(shared) = self;
        let mut held = shared.held();
        loop {
            let asked = held.questions.iter().find(|(asked, _)| asked == question);
            match asked.map(|(_, stands)| stands) {
                Some(Stands::Answered(answer, at)) if at.elapsed() < shared.limits.shared => {
                    return Some(answer.clone());
                }
                Some(Stands::Asked(_)) => {}
                _ => {
                    let asked = Uuid::new_v4();
                    held.questions.retain(|(asked, _)| asked != question);
                    held.questions
                        .push((question.clone(), Stands::Asked(asked)));
                    self.begin(question, asked);
                }
            }
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return None;
            }
            let waited = shared.changed.wait_timeout(held, left);
            held = waited.unwrap_or_else(PoisonError::into_inner).0;
        }
    }

    /// The next [`Self::ask`] puts `question` anew, after one that runs: that may have begun before the
    /// person signed in or out. It is not ended, and nobody gets its answer.
    pub fn forget(&self, question: &Question) {
        let Self(shared) = self;
        let mut held = shared.held();
        held.questions.retain(|(asked, _)| asked != question);
    }

    /// As [`Self::forget`], but one that runs is waited for: it began only now, and a second would come
    /// after it.
    pub fn forget_answered(&self, question: &Question) {
        let Self(shared) = self;
        let mut held = shared.held();
        held.questions
            .retain(|(asked, stands)| asked != question || matches!(stands, Stands::Asked(_)));
    }

    /// Never waits for the lock, which its caller holds.
    fn begin(&self, question: &Question, number: Uuid) {
        let (shared, asked) = (Arc::clone(&self.0), question.clone());
        let thread = thread::Builder::new().name("sign-in question".into());
        let began = thread.spawn(move || {
            let turn = shared.take_turn();
            let answered = |answer| shared.answered(&asked, number, Some(turn), answer);
            let startup = match asked.folder {
                Some(_) => shared.limits.startup_before_a_start,
                None => shared.limits.startup,
            };
            let is_forgotten = shared.held().asked_by(&asked, number).is_none();
            match shared.account() {
                // Dropped: this only gives the turn on.
                _ if is_forgotten => answered(Answered::NoShell),
                Some(account) => put(&account, &asked, startup, answered),
                None => answered(Answered::NoShell),
            }
        });
        if began.is_err() {
            let (shared, asked) = (Arc::clone(&self.0), question.clone());
            shared.answered(&asked, number, None, Answered::NoShell);
        }
    }

    /// Asks in the home of `name`, so that a test reads no file of the person who runs it.
    #[cfg(any(test, feature = "test-hooks"))]
    pub fn for_account(name: &str, home: &Path, shell: &Path) -> Self {
        let account = Account {
            name: name.into(),
            home: home.to_path_buf(),
            shell: shell.to_path_buf(),
        };
        Self(Arc::new(Shared {
            account: Some(account),
            ..Shared::default()
        }))
    }
}

fn begun(account: &Account, folder: &Path, line: &str, opens_in: Option<&Path>) -> Option<Started> {
    let mut variables = environment(account, folder, of_atlas);
    variables.extend(account_variables(opens_in, true));
    let shell = line_shell(&account.shell);
    let started = start(Start {
        program: &shell,
        called: login_name(&shell),
        arguments: ["-i", "-c", line].map(OsStr::new).to_vec(),
        environment: variables,
        folder,
        size: Size { cols: 80, rows: 24 },
    });
    started.ok()
}

/// Puts `question` to the tool, tells the answer, and collects the shell once it ended.
fn put(account: &Account, question: &Question, startup: Duration, told: impl FnOnce(Answered)) {
    let name = Name::new();
    let line = name.line(question);
    let opens_in = question.account.as_deref().map(Path::new);
    let folder = question.folder.as_ref().unwrap_or(&account.home);
    let Some(mut started) = begun(account, folder, &line, opens_in) else {
        return told(Answered::NoShell);
    };
    let shown = read_until_told(&started.atlas_side.file, &name, startup);
    if matches!(shown, Shown::OnlyStartupFiles) {
        // They may keep the hangup from it, and it would run for ever. No tool of the line runs yet.
        let _ = started.program.kill();
    }
    told(match shown {
        Shown::Whole(shown) => name.answer(question, &shown),
        Shown::OnlyStartupFiles => Answered::NoShell,
        Shown::TooMuch => Answered::Program {
            path: None,
            version: None,
            sign_in: SignIn::Unclear,
        },
    });
    drop(started.atlas_side);
    let _ = started.program.wait();
}

enum Shown {
    /// From the first step on.
    Whole(Vec<u8>),
    /// The time was over before the first step.
    OnlyStartupFiles,
    /// More than any tool answers.
    TooMuch,
}

fn read_until_told(mut terminal: &File, name: &Name, startup: Duration) -> Shown {
    let until = Instant::now() + startup;
    let (mut shown, mut has_begun) = (Vec::new(), false);
    let mut buffer = [0; 4096];
    loop {
        let left = until.saturating_duration_since(Instant::now());
        if !has_begun && left.is_zero() {
            return Shown::OnlyStartupFiles;
        }
        let limit = Timespec {
            tv_sec: left.as_secs().cast_signed(),
            tv_nsec: left.subsec_nanos().into(),
        };
        let mut sources = [PollFd::new(&terminal, PollFlags::IN)];
        let _ = poll(&mut sources, (!has_begun).then_some(&limit));
        match terminal.read(&mut buffer) {
            Ok(0) => return Shown::Whole(shown),
            Ok(read) => shown.extend(buffer.iter().take(read)),
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {}
            Err(_) => return Shown::Whole(shown),
        }
        has_begun = has_begun || name.has_begun(&shown);
        if has_begun && name.is_over(&shown) {
            return Shown::Whole(shown);
        }
        if shown.len() > LONGEST_ANSWER {
            if has_begun {
                return Shown::TooMuch;
            }
            // Only the start of a step can still matter of what a startup file showed.
            shown.drain(..shown.len() - 64);
        }
    }
}

#[cfg(test)]
mod tests;
