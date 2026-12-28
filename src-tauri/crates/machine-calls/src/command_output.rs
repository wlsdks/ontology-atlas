//! What a program printed, within a time and a number of bytes, and its whole group ended past them.

use futures_util::future::{Either, select};
use std::process::{Command, ExitStatus, Stdio};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::{Duration, Instant};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWriteExt};
use tokio::process::ChildStdout;

/// What a call waits past its limit for the program it ended to be gone.
const ENDING: Duration = Duration::from_secs(1);
/// The most of its output that is handed on at once.
const CHUNK: usize = 64 * 1024;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum CaptureError {
    Unavailable,
    TooLarge,
    TimedOut,
}

pub fn run(
    command: Command,
    limit: Duration,
    max_bytes: u64,
) -> Result<(bool, String), CaptureError> {
    run_to_exit(command, limit, max_bytes).map(|(status, stdout)| (status.success(), stdout))
}

/// As `run`, for a caller whose program says different things with different exit codes.
pub fn run_to_exit(
    command: Command,
    limit: Duration,
    max_bytes: u64,
) -> Result<(ExitStatus, String), CaptureError> {
    let printed = run_up_to(command, limit, max_bytes)?;
    let status = printed.status.ok_or(CaptureError::TooLarge)?;
    let text = String::from_utf8(printed.bytes).map_err(|_| CaptureError::Unavailable)?;
    Ok((status, text))
}

/// The first bytes a program printed.
#[derive(Debug)]
pub struct Printed {
    pub bytes: Vec<u8>,
    /// `None` when there was more to print, and the program was ended there.
    pub status: Option<ExitStatus>,
}

/// As `run`, for a caller to whom the first `max_bytes` are worth having without the rest.
pub fn run_up_to(
    command: Command,
    limit: Duration,
    max_bytes: u64,
) -> Result<Printed, CaptureError> {
    let captured = begun(command, limit, None, move |stdout| {
        read_pipe(stdout, max_bytes)
    })?;
    let (bytes, status) = ended(&captured, limit.saturating_add(ENDING))?;
    Ok(Printed { bytes, status })
}

/// Gives `take` what the program prints as it comes, until `take` answers that it has enough: then
/// the program is ended, and there is no status.
pub fn run_while(
    command: Command,
    limit: Duration,
    take: impl FnMut(&[u8]) -> bool,
) -> Result<Option<ExitStatus>, CaptureError> {
    run_told(command, limit, None, take)
}

/// As `run_while`, for a program that answers what it is told on its input. That stays open until `take` has
/// enough, as such a program may end with its input and leave what it was asked unanswered.
pub fn run_asked(
    command: Command,
    limit: Duration,
    asked: Vec<u8>,
    take: impl FnMut(&[u8]) -> bool,
) -> Result<Option<ExitStatus>, CaptureError> {
    run_told(command, limit, Some(asked), take)
}

fn run_told(
    command: Command,
    limit: Duration,
    told: Option<Vec<u8>>,
    mut take: impl FnMut(&[u8]) -> bool,
) -> Result<Option<ExitStatus>, CaptureError> {
    // Few, so that a caller slower than the program holds it back and not its output in memory.
    let (sender, chunks) = mpsc::sync_channel::<Vec<u8>>(16);
    let (wanted, mut enough) = tokio::sync::oneshot::channel::<()>();
    let captured = begun(command, limit, told, async move |mut stdout| {
        let mut chunk = vec![0; CHUNK];
        loop {
            let next = std::pin::pin!(stdout.read(&mut chunk));
            let Either::Right((read, _)) = select(&mut enough, next).await else {
                return Ok(((), false));
            };
            let count = read.map_err(|_| CaptureError::Unavailable)?;
            let printed = chunk.get(..count).unwrap_or_default().to_vec();
            if printed.is_empty() || sender.send(printed).is_err() {
                return Ok(((), count == 0));
            }
        }
    })?;
    let until = Instant::now() + limit + ENDING;
    let left = || until.saturating_duration_since(Instant::now());
    loop {
        match chunks.recv_timeout(left()) {
            Ok(printed) if take(&printed) => {}
            Ok(_) | Err(RecvTimeoutError::Disconnected) => break,
            Err(RecvTimeoutError::Timeout) => return Err(CaptureError::TimedOut),
        }
    }
    drop((chunks, wanted));
    ended(&captured, left()).map(|((), status)| status)
}

/// What a program printed, and how it ended: `None` when it was ended before it had printed all.
type Captured<T> = Result<(T, Option<ExitStatus>), CaptureError>;

/// Starts the program on a thread of its own, where `read` takes its output and says whether that
/// was all of it.
fn begun<T: Send + 'static>(
    command: Command,
    limit: Duration,
    told: Option<Vec<u8>>,
    read: impl AsyncFnOnce(ChildStdout) -> Result<(T, bool), CaptureError> + Send + 'static,
) -> Result<mpsc::Receiver<Captured<T>>, CaptureError> {
    let (sender, captured) = mpsc::channel();
    // Synchronous callers also occupy Tauri's workers; this runtime drives its own I/O and timer.
    std::thread::Builder::new()
        .name("bounded-output".into())
        .spawn(move || {
            let Ok(runtime) = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
            else {
                return;
            };
            // Before the runtime is dropped: on Windows that waits for the read of a pipe a
            // program left behind keeps open.
            let _ = sender.send(runtime.block_on(capture(command, limit, told, read)));
        })
        .map_err(|_| CaptureError::Unavailable)?;
    Ok(captured)
}

/// The thread is not joined: neither a start nor an end the system holds can be cut short from here.
/// Left alone, it still holds the program to the limit once it starts.
fn ended<T>(captured: &mpsc::Receiver<Captured<T>>, longest: Duration) -> Captured<T> {
    captured
        .recv_timeout(longest)
        .map_err(|error| match error {
            RecvTimeoutError::Timeout => CaptureError::TimedOut,
            RecvTimeoutError::Disconnected => CaptureError::Unavailable,
        })?
}

async fn capture<T>(
    command: Command,
    limit: Duration,
    told: Option<Vec<u8>>,
    read: impl AsyncFnOnce(ChildStdout) -> Result<(T, bool), CaptureError>,
) -> Captured<T> {
    #[cfg(unix)]
    let command = {
        use std::os::unix::process::CommandExt;
        let mut command = command;
        command.process_group(0);
        command
    };
    let mut child = tokio::process::Command::from(command)
        .stdin(if told.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| CaptureError::Unavailable)?;
    let stdout = child.stdout.take().expect("piped stdout");
    let mut stdin = child.stdin.take();
    let answer = tokio::time::timeout(limit, async {
        if let (Some(stdin), Some(told)) = (&mut stdin, told) {
            let written = stdin.write_all(&told).await;
            written.map_err(|_| CaptureError::Unavailable)?;
        }
        let (printed, whole) = read(stdout).await?;
        drop(stdin.take());
        let status = if whole {
            Some(child.wait().await.map_err(|_| CaptureError::Unavailable)?)
        } else {
            None
        };
        Ok((printed, status))
    })
    .await
    .unwrap_or(Err(CaptureError::TimedOut));
    if matches!(&answer, Ok((_, Some(_)))) {
        return answer;
    }
    #[cfg(unix)]
    if let Some(pid) = child.id() {
        // wait is polled only after EOF, so an inherited pipe cannot release this group's PID early.
        crate::signal::kill_group_of_own_child(pid);
    }
    let _ = child.start_kill();
    let _ = child.wait().await;
    answer
}

/// At most `max_bytes` of what `reader` gives, and whether that was all of it.
// O(received bytes) work and O(max_bytes) retained output; probe only one overflow byte.
async fn read_pipe(
    reader: impl AsyncRead + Unpin,
    max_bytes: u64,
) -> Result<(Vec<u8>, bool), CaptureError> {
    let mut bytes = Vec::new();
    reader
        .take(max_bytes.saturating_add(1))
        .read_to_end(&mut bytes)
        .await
        .map_err(|_| CaptureError::Unavailable)?;
    let whole = bytes.len() as u64 <= max_bytes;
    if !whole {
        bytes.pop();
    }
    Ok((bytes, whole))
}

#[cfg(test)]
mod tests {
    use super::*;

    const MAX_OUTPUT_BYTES: u64 = 1024 * 1024;
    /// For a program that ends by itself: it only ends a hang. A busy Windows took 6 s to start Node.
    const ENDS_BY_ITSELF: Duration = Duration::from_secs(60);

    /// Of the kind Tauri runs the app's commands on.
    fn runtime() -> tokio::runtime::Runtime {
        tokio::runtime::Runtime::new().expect("a runtime")
    }

    fn run(command: Command, limit: Duration) -> Result<(bool, String), CaptureError> {
        super::run(command, limit, MAX_OUTPUT_BYTES)
    }

    fn node(script: &str) -> Command {
        let mut command = Command::new("node");
        command.args(["-e", script]);
        command
    }

    #[test]
    fn a_program_is_asked_on_an_input_that_stays_open_until_its_answer_came() {
        // It answers only a while after it was asked, and not at all once its input ends.
        let script = "process.stdin.once('data', (asked) => { const later = setTimeout(() => process.stdout.write(`told ${asked}`), 200); process.stdin.on('end', () => clearTimeout(later)); });";
        let mut told = Vec::new();
        let status = run_asked(node(script), ENDS_BY_ITSELF, b"one".to_vec(), |printed| {
            told.extend_from_slice(printed);
            !told.ends_with(b"one")
        });
        assert_eq!(status, Ok(None));
        assert_eq!(told, b"told one");
    }

    #[test]
    fn complete_output_larger_than_a_pipe_is_drained_before_waiting() {
        let result = run(
            node("process.stdout.write(Buffer.alloc(256 * 1024, 'x'));"),
            ENDS_BY_ITSELF,
        );
        assert!(result.is_ok(), "complete output was treated as a timeout");
        let (success, stdout) = result.unwrap();
        assert!(success);
        assert_eq!(stdout.len(), 256 * 1024);
    }

    /// What the caller waits when it must not wait for `HELD`.
    const SOON: Duration = Duration::from_secs(8);
    const HELD: Duration = Duration::from_secs(20);

    #[test]
    fn an_inherited_stdout_pipe_does_not_escape_the_deadline() {
        // Windows workers need detachment to survive parent exit; a finite life ends a broken run.
        let command = node(&format!(
            "const child = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {{}}, {})'], {{detached: process.platform === 'win32', stdio:['ignore', process.stdout, 'ignore']}}); child.unref(); process.stdout.write('parent done');",
            HELD.as_millis()
        ));
        let asked = Instant::now();
        let result = run(command, Duration::from_millis(300));
        assert_eq!(result, Err(CaptureError::TimedOut));
        assert!(asked.elapsed() < SOON, "waited for the pipe to close");
    }

    #[test]
    fn oversized_output_is_refused_instead_of_truncated() {
        let script = format!(
            "process.stdout.write(Buffer.alloc({}, 'x'));",
            MAX_OUTPUT_BYTES + 1
        );
        assert!(matches!(
            run(node(&script), ENDS_BY_ITSELF),
            Err(CaptureError::TooLarge)
        ));
    }

    #[test]
    fn the_reader_stops_after_one_overflow_byte() {
        runtime().block_on(async {
            let bytes = vec![b'x'; usize::try_from(MAX_OUTPUT_BYTES).unwrap() * 3];
            let mut remaining = bytes.as_slice();
            let (kept, whole) = read_pipe(&mut remaining, MAX_OUTPUT_BYTES).await.unwrap();
            assert!(!whole);
            assert_eq!(kept.len() as u64, MAX_OUTPUT_BYTES);
            assert!(
                bytes.len() - remaining.len() <= usize::try_from(MAX_OUTPUT_BYTES).unwrap() + 1
            );
        });
    }

    #[test]
    fn a_program_that_prints_without_end_is_ended_at_the_bytes_asked_for() {
        let asked = Instant::now();
        let endless =
            node("const more = () => process.stdout.write('x'.repeat(4096), more); more();");
        let printed = run_up_to(endless, Duration::from_mins(1), 10_000).unwrap();
        assert_eq!(printed.bytes, vec![b'x'; 10_000]);
        assert_eq!(printed.status, None);
        assert!(
            asked.elapsed() < Duration::from_secs(30),
            "it was not ended"
        );
    }

    #[test]
    fn output_is_handed_on_until_there_is_enough() {
        let asked = Instant::now();
        let lines =
            "const more = () => process.stdout.write('line\\n'.repeat(1000), more); more();";
        let mut taken = 0;
        let status = run_while(node(lines), Duration::from_mins(1), |printed| {
            taken += printed.len();
            taken < 200_000
        });
        assert_eq!(status, Ok(None));
        assert!((200_000..200_000 + 2 * CHUNK).contains(&taken), "{taken}");

        // One that prints and then is silent is ended at once too.
        let silent = node("process.stdout.write('enough'); setTimeout(() => {}, 60000);");
        assert_eq!(
            run_while(silent, Duration::from_mins(1), |_| false),
            Ok(None)
        );
        assert!(
            asked.elapsed() < Duration::from_secs(30),
            "it was not ended"
        );
    }

    #[test]
    fn output_handed_on_ends_with_the_program_or_at_the_limit() {
        let mut printed = Vec::new();
        let status = run_while(
            node("process.stdout.write('x'.repeat(300000)); process.exitCode = 7;"),
            Duration::from_secs(20),
            |some| {
                printed.extend_from_slice(some);
                true
            },
        );
        assert_eq!(status.unwrap().and_then(|status| status.code()), Some(7));
        assert_eq!(printed.len(), 300_000);

        let asked = Instant::now();
        let hung = node("process.stdout.write('some'); setTimeout(() => {}, 60000);");
        let status = run_while(hung, Duration::from_millis(500), |_| true);
        assert_eq!(status, Err(CaptureError::TimedOut));
        assert!(asked.elapsed() < SOON);
    }

    #[test]
    fn exact_budget_output_is_returned_whole() {
        let script = format!("process.stdout.write(Buffer.alloc({MAX_OUTPUT_BYTES}, 'x'));");
        let (success, stdout) =
            run(node(&script), ENDS_BY_ITSELF).expect("complete budget-sized output");
        assert!(success);
        assert_eq!(stdout.len(), usize::try_from(MAX_OUTPUT_BYTES).unwrap());
    }

    #[test]
    fn a_synchronous_probe_can_run_from_a_tauri_async_worker() {
        runtime().block_on(async {
            assert_eq!(
                run(node("process.stdout.write('nested');"), ENDS_BY_ITSELF),
                Ok((true, "nested".into()))
            );
        });
    }

    #[test]
    fn invalid_utf8_is_unavailable_and_nonzero_exit_is_preserved() {
        assert_eq!(
            run(
                node("process.stdout.write(Buffer.from([255]));"),
                ENDS_BY_ITSELF
            ),
            Err(CaptureError::Unavailable)
        );
        assert_eq!(
            run(
                node("process.stdout.write('no'); process.exitCode = 7;"),
                ENDS_BY_ITSELF
            ),
            Ok((false, "no".into()))
        );
    }
}
