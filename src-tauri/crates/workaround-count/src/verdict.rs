//! Whether a fix counts: its workarounds gone, none added, and a check it added that fails on the
//! old code and passes on the new, as the checking conversation's last line reports.
//!
//! Not built yet: every fix is judged not run.

use serde::{Deserialize, Serialize};

use crate::{FixVerdict, NotRunReason, WorkaroundFinding};

/// How a check ended on one side.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CheckOutcome {
    Fail,
    Pass,
    Error,
}

/// `ATLAS-CHECK-RESULT {"check":"<command>","old":"fail|pass|error","new":"fail|pass|error"}`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckLine {
    pub check: String,
    pub old: CheckOutcome,
    pub new: CheckOutcome,
}

/// The verdict on a fix from the workarounds of its place before and after it, the check files it
/// added or changed, and the checking conversation's line.
pub fn judge(
    _before: &[WorkaroundFinding],
    _after: &[WorkaroundFinding],
    _check_files: &[String],
    _line: Option<&CheckLine>,
) -> FixVerdict {
    FixVerdict::NotRun {
        reason: NotRunReason::NoReport,
    }
}
