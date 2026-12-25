//! Asking an agent's program whether it is signed in. The program may be renewing the sign-in while
//! it answers, and one ended then can lose it. So nothing ends a question: the caller stops waiting,
//! the program finishes, a thread reaps it, and until then nobody asks the same thing again.
//!
//! The program writes to nowhere and leads its own process group, so neither a quit of Atlas nor a
//! Ctrl-C in a developer's terminal reaches it. Its exit code says whether someone is signed in. Of
//! what it prints, only the address of Atlas's own folder is read, to show whose the chats are; it is
//! never logged or stored, and nothing else is kept.

use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Condvar, LazyLock, Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::{Duration, Instant};

use crate::child_process::no_console::hide_console;

/// How long a caller waits for the answer. A multiple of the measured times (claude 300 ms, codex
/// 45 ms).
pub(crate) const ANSWER_WAIT: Duration = Duration::from_secs(5);

/// Measured with a throwaway home (Claude Code 2.1.358): 0 signed in, 1 signed out. No vendor
/// documents the codes, so any other one (127, a kill, a changed argument) is no answer.
const SIGNED_OUT_EXIT: i32 = 1;

/// What a question is about; one runs for each at a time.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(crate) enum About {
    Folder(PathBuf),
    /// The tool as the person's own terminal has it.
    Terminal(PathBuf),
    /// Whether the whole computer is signed in, asked of an empty folder.
    Computer(PathBuf),
}

/// What the program said. `address` only for a folder, and only where it named one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Said {
    pub signed_in: bool,
    pub address: Option<String>,
}

impl Said {
    pub(crate) fn bare(signed_in: bool) -> Self {
        Self {
            signed_in,
            address: None,
        }
    }
}

/// Empty while the program runs.
type Answer = Arc<OnceLock<Option<Said>>>;

#[derive(Default)]
struct Questions {
    running: HashMap<About, Answer>,
    /// Folders whose sign-in is being deleted: `claude` may store it again while it is asked.
    closed: HashSet<PathBuf>,
}

static QUESTIONS: LazyLock<Mutex<Questions>> = LazyLock::new(Mutex::default);
static ANSWERED: Condvar = Condvar::new();

fn questions() -> MutexGuard<'static, Questions> {
    QUESTIONS.lock().unwrap_or_else(PoisonError::into_inner)
}

/// As [`who`], for whether alone.
pub(crate) fn ask(
    about: About,
    command: impl Fn() -> Command + Send + 'static,
    keep: impl Send + 'static,
    wait: Duration,
) -> Option<bool> {
    who(about, command, keep, wait).map(|said| said.signed_in)
}

/// Whether the tool is signed in, and as whom; `None` when it gives no answer within `wait`, or its folder is
/// being cleared. `command` is built anew for the second try: "signed out" is asked twice, since a
/// load spike rarely repeats and would send a signed-in person to the browser. `keep` lives until the
/// program is done.
pub(crate) fn who(
    about: About,
    command: impl Fn() -> Command + Send + 'static,
    keep: impl Send + 'static,
    wait: Duration,
) -> Option<Said> {
    let until = Instant::now() + wait;
    let mut all = questions();
    if matches!(&about, About::Folder(folder) if all.closed.contains(folder)) {
        return None;
    }
    let answer = if let Some(running) = all.running.get(&about) {
        Arc::clone(running)
    } else {
        let answer = Answer::default();
        let (told, asked) = (Arc::clone(&answer), about.clone());
        std::thread::Builder::new()
            .name("sign-in-question".into())
            .spawn(move || {
                let reads = match &asked {
                    About::Folder(folder) => Some(folder.as_path()),
                    About::Terminal(_) | About::Computer(_) => None,
                };
                let said = answer_of(&command, reads);
                drop(keep);
                let mut all = questions();
                let _ = told.set(said);
                all.running.remove(&asked);
                ANSWERED.notify_all();
            })
            .ok()?;
        all.running.insert(about, Arc::clone(&answer));
        answer
    };
    let left = until.saturating_duration_since(Instant::now());
    let _all = ANSWERED
        .wait_timeout_while(all, left, |_| answer.get().is_none())
        .unwrap_or_else(PoisonError::into_inner);
    if answer.get().is_none() {
        log::info!("sign-in question: no answer yet; it goes on by itself");
    }
    answer.get().cloned().flatten()
}

/// `reads`: the folder whose address is wanted.
fn answer_of(command: &impl Fn() -> Command, reads: Option<&Path>) -> Option<Said> {
    let first = run_to_its_end(command(), reads)?;
    if first.signed_in {
        return Some(first);
    }
    run_to_its_end(command(), reads).filter(|said| !said.signed_in)
}

/// `claude` itself, with no console window of its own on Windows.
pub(super) fn by_itself(program: &Path) -> Command {
    let mut command = Command::new(program);
    hide_console(&mut command);
    command
}

/// `claude` as a child of a shell that holds what it prints until it is done: with the app gone, only
/// the shell finds nobody reading, and `claude` finishes what it may be renewing.
#[cfg(unix)]
pub(super) fn held_by_a_shell(program: &Path) -> Command {
    let mut command = Command::new("/bin/sh");
    hide_console(&mut command)
        .arg("-c")
        .arg(r#"trap "" HUP PIPE; told=$("$0" "$@"); left=$?; printf %s "$told"; exit $left"#)
        .arg(program);
    command
}

/// Windows has no such shell, so there `claude` prints to nowhere and no address is known.
#[cfg(not(unix))]
pub(super) fn held_by_a_shell(program: &Path) -> Command {
    by_itself(program)
}

fn run_to_its_end(mut command: Command, reads: Option<&Path>) -> Option<Said> {
    let started = Instant::now();
    command
        .stdin(Stdio::null())
        .stdout(if reads.is_some() && cfg!(unix) {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stderr(Stdio::null());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    let ended = command.spawn().and_then(|mut child| {
        let mut told = Vec::new();
        // It closes what it writes to as it ends, so this waits no longer than `wait`.
        if let Some(mut stdout) = child.stdout.take()
            && stdout.read_to_end(&mut told).is_err()
        {
            told.clear();
        }
        child.wait().map(|status| (status, told))
    });
    let answer = ended
        .as_ref()
        .ok()
        .and_then(|(status, _)| answer_in(status.code()));
    log::info!(
        "sign-in question: {} after {} ms ({})",
        match answer {
            Some(true) => "signed in",
            Some(false) => "signed out",
            None => "no answer",
        },
        started.elapsed().as_millis(),
        ended
            .as_ref()
            .map_or_else(std::string::ToString::to_string, |(status, _)| status
                .to_string())
    );
    let signed_in = answer?;
    Some(Said {
        signed_in,
        address: ended.ok().filter(|_| signed_in).and_then(|(_, told)| {
            terminal_host::address_in_folder(&String::from_utf8_lossy(&told), reads?)
        }),
    })
}

fn answer_in(exit: Option<i32>) -> Option<bool> {
    match exit {
        Some(0) => Some(true),
        Some(SIGNED_OUT_EXIT) => Some(false),
        _ => None,
    }
}

/// No question about the folder runs, and none starts until this is dropped.
#[must_use]
#[derive(Debug)]
pub(crate) struct NoQuestions(PathBuf);

/// A question about the folder outlived the wait, so `claude` could still store the sign-in again.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct StillAsked;

/// Waits for the question that runs, which nothing may end. Taken after [`super::hold_login`].
pub(crate) fn hold_questions(config_dir: &Path, wait: Duration) -> Result<NoQuestions, StillAsked> {
    let folder = About::Folder(config_dir.to_path_buf());
    let mut all = questions();
    all.closed.insert(config_dir.to_path_buf());
    let held = NoQuestions(config_dir.to_path_buf());
    let (all, _) = ANSWERED
        .wait_timeout_while(all, wait, |all| all.running.contains_key(&folder))
        .unwrap_or_else(PoisonError::into_inner);
    let still_asked = all.running.contains_key(&folder);
    // Before `held` goes, whose drop takes the lock.
    drop(all);
    if still_asked {
        Err(StillAsked)
    } else {
        Ok(held)
    }
}

impl Drop for NoQuestions {
    fn drop(&mut self) {
        questions().closed.remove(&self.0);
    }
}

#[cfg(test)]
mod tests;
