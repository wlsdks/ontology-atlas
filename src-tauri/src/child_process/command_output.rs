#[cfg(unix)]
use machine_calls::{process_key::ProcessKey, signal::Signal};
use std::process::{Command, ExitStatus, Stdio};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncReadExt};

/// What a call waits past its limit for the program it ended to be gone.
const ENDING: Duration = Duration::from_secs(1);

#[derive(Debug, PartialEq)]
pub(crate) enum CaptureError {
    Unavailable,
    TooLarge,
    TimedOut,
}

pub(crate) fn run(
    command: Command,
    limit: Duration,
    max_bytes: u64,
) -> Result<(bool, String), CaptureError> {
    run_to_exit(command, limit, max_bytes).map(|(status, stdout)| (status.success(), stdout))
}

/// As `run`, for a caller whose program says different things with different exit codes.
pub(crate) fn run_to_exit(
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
pub(crate) struct Printed {
    pub(crate) bytes: Vec<u8>,
    /// `None` when there was more to print, and the program was ended there.
    pub(crate) status: Option<ExitStatus>,
}

/// As `run`, for a caller to whom the first `max_bytes` are worth having without the rest.
pub(crate) fn run_up_to(
    command: Command,
    limit: Duration,
    max_bytes: u64,
) -> Result<Printed, CaptureError> {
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
            let _ = sender.send(runtime.block_on(capture(command, limit, max_bytes)));
        })
        .map_err(|_| CaptureError::Unavailable)?;
    // The thread is not joined: neither a start nor an end the system holds can be cut short from
    // here. Left alone, it still holds the program to the limit once it starts.
    captured
        .recv_timeout(limit.saturating_add(ENDING))
        .map_err(|error| match error {
            RecvTimeoutError::Timeout => CaptureError::TimedOut,
            RecvTimeoutError::Disconnected => CaptureError::Unavailable,
        })?
}

async fn capture(
    command: Command,
    limit: Duration,
    max_bytes: u64,
) -> Result<Printed, CaptureError> {
    #[cfg(unix)]
    let command = {
        use std::os::unix::process::CommandExt;
        let mut command = command;
        command.process_group(0);
        command
    };
    let mut child = tokio::process::Command::from(command)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| CaptureError::Unavailable)?;
    let stdout = child.stdout.take().expect("piped stdout");
    let answer = tokio::time::timeout(limit, async {
        let (bytes, whole) = read_pipe(stdout, max_bytes).await?;
        let status = if whole {
            Some(child.wait().await.map_err(|_| CaptureError::Unavailable)?)
        } else {
            None
        };
        Ok(Printed { bytes, status })
    })
    .await
    .unwrap_or(Err(CaptureError::TimedOut));
    if matches!(&answer, Ok(printed) if printed.status.is_some()) {
        return answer;
    }
    #[cfg(unix)]
    if let Some(pid) = child.id() {
        // wait is polled only after EOF, so an inherited pipe cannot release this group's PID early.
        let _ = ProcessKey::of_own_child(pid).map(|leader| leader.signal_group(Signal::KILL));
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
    use std::time::Instant;

    const MAX_OUTPUT_BYTES: u64 = 1024 * 1024;

    fn run(command: Command, limit: Duration) -> Result<(bool, String), CaptureError> {
        super::run(command, limit, MAX_OUTPUT_BYTES)
    }

    fn node(script: &str) -> Command {
        let mut command = Command::new("node");
        command.args(["-e", script]);
        command
    }

    #[test]
    fn complete_output_larger_than_a_pipe_is_drained_before_waiting() {
        let result = run(
            node("process.stdout.write(Buffer.alloc(256 * 1024, 'x'));"),
            Duration::from_secs(5),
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

    #[cfg(unix)]
    #[test]
    fn a_start_the_system_holds_does_not_escape_the_deadline() {
        let mut command = Command::new("true");
        crate::system_calls::unix::hold_start(&mut command, HELD);
        let asked = Instant::now();
        let result = run(command, Duration::from_millis(300));
        assert_eq!(result, Err(CaptureError::TimedOut));
        assert!(asked.elapsed() < SOON, "waited for the program to start");
    }

    #[test]
    fn oversized_output_is_refused_instead_of_truncated() {
        let script = format!(
            "process.stdout.write(Buffer.alloc({}, 'x'));",
            MAX_OUTPUT_BYTES + 1
        );
        assert!(matches!(
            run(node(&script), Duration::from_secs(5)),
            Err(CaptureError::TooLarge)
        ));
    }

    #[test]
    fn the_reader_stops_after_one_overflow_byte() {
        tauri::async_runtime::block_on(async {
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
    fn exact_budget_output_is_returned_whole() {
        let script = format!("process.stdout.write(Buffer.alloc({MAX_OUTPUT_BYTES}, 'x'));");
        let (success, stdout) =
            run(node(&script), Duration::from_secs(5)).expect("complete budget-sized output");
        assert!(success);
        assert_eq!(stdout.len(), usize::try_from(MAX_OUTPUT_BYTES).unwrap());
    }

    #[test]
    fn a_synchronous_probe_can_run_from_a_tauri_async_worker() {
        tauri::async_runtime::block_on(async {
            assert_eq!(
                run(
                    node("process.stdout.write('nested');"),
                    Duration::from_secs(5)
                ),
                Ok((true, "nested".into()))
            );
        });
    }

    #[test]
    fn invalid_utf8_is_unavailable_and_nonzero_exit_is_preserved() {
        assert_eq!(
            run(
                node("process.stdout.write(Buffer.from([255]));"),
                Duration::from_secs(5)
            ),
            Err(CaptureError::Unavailable)
        );
        assert_eq!(
            run(
                node("process.stdout.write('no'); process.exitCode = 7;"),
                Duration::from_secs(5)
            ),
            Ok((false, "no".into()))
        );
    }
}
