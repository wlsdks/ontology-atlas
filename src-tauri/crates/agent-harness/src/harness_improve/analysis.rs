//! Session files into numbers: a ledger row per file, and the findings a check ranks from them.
//! Pure: it reads only what the caller hands it and takes the time as an argument.

//!
//! For the runtime: `read_session` / `read_session_gated` per file and `findings` per check;
//! `raise::{shown, dismiss}` for the page and Dismiss; `verdict::starting_point_for_keep` for
//! Keep.

pub mod overlap;
pub(crate) mod past_sessions;
pub mod raise;
pub mod reader;
mod records;
pub(crate) mod units;
pub mod verdict;
mod waits;
pub mod weekly;

#[cfg(test)]
mod tests;

use reader::read_from;

use super::contract::{
    CommandKey, ConfigFs, Findings, FindingsInput, KeepJudgment, Kind, Reason, SCHEMA, SessionFile,
    SessionRow,
};
use answer_format::number;
use std::io::Read;

/// Context past this many tokens in a turn makes a long session.
pub const CONTEXT_BAR: u64 = 150_000;
/// More typed messages than this make a long session.
pub const TYPED_MESSAGES: u32 = 15;
/// A tool result longer than this many characters is a big output.
pub const BIG_RESULT_CHARS: u64 = 15_000;
/// The run of one command, within one file, from which it counts as repeated.
pub const REPEAT_RUN: u32 = 3;
/// A subagent run with more tool calls than this has too wide a brief.
pub const SUBAGENT_CALLS: u32 = 80;
/// A Bash or Agent call longer than this, not in the background, is a long call.
pub const LONG_CALL_MS: u64 = 180_000;
/// A Bash call not in the background whose result came this long after it is a long command.
pub const LONG_COMMAND_MS: u64 = 30_000;
/// A session file keeps the start and end of at most this many long commands, the newest.
pub const MAX_LONG_COMMANDS: usize = 200;
/// A session with this many turns that only check again waits by checking.
pub const WAIT_TURNS: u32 = 10;
/// A session whose long commands overlapped another session's this many minutes takes no turns.
pub const OVERLAP_MINUTES: f64 = 2.0;
/// A kind is raised from this net share of the week.
pub const RAISE_BAR: f64 = 0.02;
/// A session written this recently is still going and waits for the next check.
pub const SETTLE_MS: u64 = 30 * 60_000;

pub(crate) const DAY_MS: u64 = 86_400_000;
pub(crate) const WEEK_MS: u64 = 7 * DAY_MS;
/// A subagent's `.meta.json` is read up to this size.
const META_BYTES: u64 = 64 * 1024;

/// The figure a kind's largest instance may reach, in the unit `ProblemArgs` gives it; `None` for a
/// kind that no single figure decides.
pub(crate) fn largest_allowed(kind: Kind) -> Option<f64> {
    match kind {
        Kind::WideSubagent => Some(f64::from(SUBAGENT_CALLS)),
        Kind::LongSession => Some(number::nearest(CONTEXT_BAR)),
        Kind::BigOutput => Some(number::nearest(BIG_RESULT_CHARS)),
        Kind::LongCall => Some(number::nearest(LONG_CALL_MS) / 60_000.0),
        Kind::WaitTurns => Some(f64::from(WAIT_TURNS)),
        Kind::RepeatCommand | Kind::Overlap => None,
    }
}

/// Why a gated read did not finish.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stop {
    Failed(Reason),
    /// The gate said stop; the file is read again from its start at the next pass.
    Paused,
}

/// Reads one session or subagent file through `fs` into its numbers. Bash commands are compared by
/// a hash under `key`, within this file only; `salt` keys the row's id hash. No text survives.
pub fn read_session(
    fs: &dyn ConfigFs,
    file: &SessionFile,
    key: &CommandKey,
    salt: &[u8],
) -> Result<SessionRow, Reason> {
    read_session_gated(fs, file, key, salt, &mut || true).map_err(|stop| match stop {
        Stop::Failed(reason) => reason,
        Stop::Paused => Reason::Unreadable,
    })
}

/// `read_session` asking `gate` every few MiB whether to go on, so a check can pause inside a
/// large file. A subagent run also reads its `.meta.json` for the agent's type.
pub fn read_session_gated(
    fs: &dyn ConfigFs,
    file: &SessionFile,
    key: &CommandKey,
    salt: &[u8],
    gate: &mut dyn FnMut() -> bool,
) -> Result<SessionRow, Stop> {
    let agent = if file.subagent {
        subagent_type(fs, file)
    } else {
        None
    };
    let reader = fs.open_read(&file.path).map_err(Stop::Failed)?;
    read_from(reader, file, key, salt, agent, gate)
}

fn subagent_type(fs: &dyn ConfigFs, file: &SessionFile) -> Option<String> {
    let meta = file.path.with_extension("meta.json");
    let mut bytes = Vec::new();
    fs.open_read(&meta)
        .ok()?
        .take(META_BYTES)
        .read_to_end(&mut bytes)
        .ok()?;
    reader::agent_type(&bytes)
}

/// Raises, ranks and withdraws kinds, draws the weekly rows and judges kept changes that are due.
/// Rows written in the last 30 minutes wait; a gone file's row counts for history and verdicts
/// but never raises or evidences a proposal.
pub fn findings(input: &FindingsInput) -> Findings {
    let now = input.now_ms;
    let settled: Vec<&SessionRow> = input
        .sessions
        .iter()
        .filter(|row| row.changed_at_ms.saturating_add(SETTLE_MS) <= now)
        .collect();
    let live: Vec<&SessionRow> = settled.iter().filter(|row| !row.gone).copied().collect();
    let recent = raise::last_week(&live, now);
    let week = raise::Week::of(&recent);
    let context = raise::Context {
        now_ms: now,
        week,
        previous: input.previous.as_ref(),
        overlap_peak: input.overlap_peak,
    };

    let mut proposals: Vec<_> = Kind::ALL
        .iter()
        .filter_map(|kind| raise::proposal(*kind, &recent, &settled, &context))
        .collect();
    raise::rank(&mut proposals);
    let raised: Vec<Kind> = proposals.iter().map(|proposal| proposal.kind).collect();

    let mut notices = Vec::new();
    let before = proposals.len();
    proposals.retain(|proposal| raise::index_has_room(&input.load, proposal.bytes_added));
    if proposals.len() < before {
        notices.push(raise::over_limit(&input.load));
    }
    notices.extend(raise::slow_hooks(&recent, &week));

    let judgments = input
        .keeps
        .iter()
        .filter(|keep| keep.judgment.is_none() && keep.undone_at_ms.is_none())
        .filter_map(|keep| {
            let earlier = input.previous.as_ref().and_then(|findings| {
                findings
                    .judgments
                    .iter()
                    .find(|judged| judged.keep_id == keep.keep_id)
            });
            let judgment = match earlier {
                Some(judged) => judged.judgment.clone(),
                None => verdict::judge(keep, &units::units(&settled, keep.kind), now)?,
            };
            Some(KeepJudgment {
                keep_id: keep.keep_id.clone(),
                judgment,
            })
        })
        .collect();

    Findings {
        schema: SCHEMA,
        checked_at_ms: now,
        proposals,
        notices,
        weekly: weekly::weekly(
            &settled,
            &raised,
            &input.keeps,
            input.previous.as_ref(),
            now,
        ),
        judgments,
        measured: raise::measured(&recent, &week),
    }
}
