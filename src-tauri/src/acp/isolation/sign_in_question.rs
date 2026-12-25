//! Asking an agent's program whether it is signed in. The program may be renewing the sign-in while
//! it answers, and one ended then can lose it. So nothing ends a question: the caller stops waiting,
//! the program finishes, a thread reaps it, and until then nobody asks the same thing again.
//!
//! The program writes to nowhere and leads its own process group, so neither a quit of Atlas nor a
//! Ctrl-C in a developer's terminal reaches it. Only its exit code is read: what it prints names the
//! person's email.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Condvar, LazyLock, Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::{Duration, Instant};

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

/// Empty while the program runs.
type Answer = Arc<OnceLock<Option<bool>>>;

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

/// Whether the tool is signed in; `None` when it gives no answer within `wait`, or its folder is
/// being cleared. `command` is built anew for the second try: "signed out" is asked twice, since a
/// load spike rarely repeats and would send a signed-in person to the browser. `keep` lives until the
/// program is done.
pub(crate) fn ask(
    about: About,
    command: impl Fn() -> Command + Send + 'static,
    keep: impl Send + 'static,
    wait: Duration,
) -> Option<bool> {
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
                let said = answer_of(&command);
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
    answer.get().copied().flatten()
}

fn answer_of(command: &impl Fn() -> Command) -> Option<bool> {
    let first = run_to_its_end(command());
    if first != Some(false) {
        return first;
    }
    run_to_its_end(command()).filter(|signed_in| !signed_in)
}

fn run_to_its_end(mut command: Command) -> Option<bool> {
    let started = Instant::now();
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    let ended = command.spawn().and_then(|mut child| child.wait());
    let answer = ended
        .as_ref()
        .ok()
        .and_then(|status| answer_in(status.code()));
    log::info!(
        "sign-in question: {} after {} ms ({})",
        match answer {
            Some(true) => "signed in",
            Some(false) => "signed out",
            None => "no answer",
        },
        started.elapsed().as_millis(),
        ended.map_or_else(|err| err.to_string(), |status| status.to_string())
    );
    answer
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
