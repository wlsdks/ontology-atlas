//! One install command run to its end: its whole tree can be ended, by Stop, by the time limit or
//! by the app's exit, and the last lines of its error stream are kept for the failure.

use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use crate::acp::session::agent_process::{end_tree, start, try_wait_tree};
use crate::acp::session::bounded_line::{BoundedLine, Line};
use machine_calls::process_key::ProcessKey;

const KEPT_LINES: usize = 50;
/// npm's lines are short; a longer one is dropped rather than held.
const MAX_LINE_BYTES: usize = 4096;
/// After the command ended its last lines are already in the pipe; a program it left behind that
/// still holds the pipe must not hold the install.
const LAST_LINES: Duration = Duration::from_secs(1);

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ChildFailure {
    Stopped,
    TimedOut,
    NotStarted(String),
    /// The system could not say whether it still runs.
    Lost(String),
    /// Ended without success; the last lines of its error stream.
    Exited(Vec<String>),
}

pub(crate) struct Watch<'a> {
    pub limit: Duration,
    /// How often Stop and the limit are looked at.
    pub every: Duration,
    pub stop: Option<&'a AtomicBool>,
    pub on_start: &'a dyn Fn(ProcessKey),
    pub on_line: &'a dyn Fn(&str),
    pub on_look: &'a dyn Fn(),
}

impl Watch<'_> {
    fn stopped(&self) -> bool {
        self.stop.is_some_and(|stop| stop.load(Ordering::SeqCst))
    }
}

pub(crate) fn run_to_end(mut command: Command, watch: &Watch<'_>) -> Result<(), ChildFailure> {
    // Nobody reads the standard stream: piped, npm's own output would fill it and hold npm.
    command.stdout(Stdio::null()).stderr(Stdio::piped());
    let (mut child, key) =
        start(&mut command).map_err(|err| ChildFailure::NotStarted(err.to_string()))?;
    (watch.on_start)(key);
    let (sender, lines) = mpsc::channel::<String>();
    if let Some(pipe) = child.stderr.take() {
        std::thread::spawn(move || pass_lines(pipe, &sender));
    } else {
        drop(sender);
    }
    let mut kept = std::collections::VecDeque::with_capacity(KEPT_LINES);
    let mut keep = |line: String| {
        (watch.on_line)(&line);
        if kept.len() == KEPT_LINES {
            kept.pop_front();
        }
        kept.push_back(line);
    };
    let started = Instant::now();
    let status = loop {
        lines.try_iter().for_each(&mut keep);
        match try_wait_tree(&mut child, key) {
            Ok(Some(status)) => break status,
            Ok(None) => {}
            Err(err) => {
                let _ = end_tree(&mut child, key);
                return Err(ChildFailure::Lost(err.to_string()));
            }
        }
        let stopped = watch.stopped();
        if stopped || started.elapsed() > watch.limit {
            // The whole tree: a Volta or asdf shim would leave npm running after its own exit.
            let _ = end_tree(&mut child, key);
            return Err(if stopped {
                ChildFailure::Stopped
            } else {
                ChildFailure::TimedOut
            });
        }
        (watch.on_look)();
        std::thread::sleep(watch.every);
    };
    if status.success() {
        return Ok(());
    }
    std::iter::from_fn(|| lines.recv_timeout(LAST_LINES).ok()).for_each(&mut keep);
    if watch.stopped() {
        return Err(ChildFailure::Stopped);
    }
    Err(ChildFailure::Exited(kept.into()))
}

/// Bytes, made text with a replacement where they are not UTF-8: a code-page line must not end the
/// reading, or the pipe fills and npm waits on it.
fn pass_lines(pipe: std::process::ChildStderr, lines: &mpsc::Sender<String>) {
    let mut reader = std::io::BufReader::new(pipe);
    let mut bounded = BoundedLine::new(MAX_LINE_BYTES);
    loop {
        let line = match bounded.read(&mut reader) {
            Ok(Some(Line::Whole(bytes))) => String::from_utf8_lossy(&bytes).trim().to_string(),
            Ok(Some(Line::TooLong { .. })) => continue,
            Ok(None) | Err(_) => return,
        };
        if !line.is_empty() && lines.send(line).is_err() {
            return;
        }
    }
}
