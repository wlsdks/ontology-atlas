//! The deadline over a start that the system holds. `machine-calls` keeps the deadline; the start is
//! held with `pre_exec`, which is `unsafe` and stands in `system_calls/`.

use std::process::Command;
use std::time::{Duration, Instant};

use super::command_output::{CaptureError, run};

/// What the caller waits when it must not wait for `HELD`.
const SOON: Duration = Duration::from_secs(8);
const HELD: Duration = Duration::from_secs(20);

#[test]
fn a_start_the_system_holds_does_not_escape_the_deadline() {
    let mut command = Command::new("true");
    crate::system_calls::unix::hold_start(&mut command, HELD);
    let asked = Instant::now();
    let result = run(command, Duration::from_millis(300), 1024 * 1024);
    assert_eq!(result, Err(CaptureError::TimedOut));
    assert!(asked.elapsed() < SOON, "waited for the program to start");
}
