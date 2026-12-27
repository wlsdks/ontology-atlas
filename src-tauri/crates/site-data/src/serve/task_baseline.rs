//! The faked runtime's answer to a turn's baseline, as the app's command gives it.
//! Registered ahead of the build; every line is answered `not-built` until it is.

use serde::Deserialize;

const NOT_BUILT: &str = "not-built";

/// What an `acp_task_baseline_capture` line carries.
#[derive(Debug, Deserialize)]
pub(super) struct CaptureAsked {}

pub(super) fn capture(_asked: CaptureAsked) -> Result<(), &'static str> {
    Err(NOT_BUILT)
}
