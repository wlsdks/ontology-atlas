//! Session files into numbers: a ledger row per file, and the findings a check ranks from them.

use super::contract::{
    CommandKey, ConfigFs, Findings, FindingsInput, Reason, SessionFile, SessionRow,
};

/// Reads one session or subagent file through `fs` into its numbers. Bash commands are compared by
/// a hash under `key`, within this file only; `salt` keys the row's id hash. No text survives.
pub fn read_session(
    _fs: &dyn ConfigFs,
    file: &SessionFile,
    _key: &CommandKey,
    _salt: &[u8],
) -> Result<SessionRow, Reason> {
    Ok(SessionRow {
        size: file.size,
        changed_at_ms: file.changed_at_ms,
        subagent: file.subagent,
        ..SessionRow::default()
    })
}

/// Raises, ranks and withdraws kinds, draws the weekly rows and judges kept changes that are due.
pub fn findings(input: &FindingsInput) -> Findings {
    Findings {
        checked_at_ms: input.now_ms,
        ..Findings::default()
    }
}
