//! A worktree lock names who holds it. Claude Code writes
//! `claude agent agent-<id> (pid <pid> start <ctime in UTC>)`; the pid is the session's, and the
//! time is when that process started, so a reused pid shows as a different start.

use serde::Serialize;

use crate::child_process::process_key::{KeyError, StartTime};

/// The reason's time has whole seconds and the kernel's start time may round the other way;
/// Linux derives the start from boot time plus clock ticks, so it may round twice.
#[cfg(not(target_os = "linux"))]
const START_TOLERANCE_SECS: i64 = 1;
#[cfg(target_os = "linux")]
const START_TOLERANCE_SECS: i64 = 2;
const AGENT_ID_MAX_LEN: usize = 64;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) enum LockTool {
    ClaudeCode,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LockReason {
    pub(crate) tool: LockTool,
    pub(crate) agent_id: Option<String>,
    pub(crate) pid: u32,
    pub(crate) started_at: i64,
}

/// What a lock says about its holder now.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) enum LockState {
    /// The named pid runs and started when the reason says.
    Live,
    /// The named pid is gone, or it is another process that reused the number.
    Stale,
    /// The reason has no pid and start Atlas can read; counted as held.
    Unparsed,
}

#[derive(Hash)]
pub(crate) enum ProcessStart {
    StartedAt(i64),
    Gone,
    /// The process exists but Atlas may not read when it started; the lock is believed.
    Unknown,
}

pub(crate) fn parse_lock_reason(reason: &str) -> Option<LockReason> {
    let reason = reason.trim();
    let open = reason.rfind("(pid ")?;
    let inner = reason[open + "(pid ".len()..].strip_suffix(')')?;
    let (pid, start) = inner.split_once(" start ")?;
    let pid: u32 = pid.trim().parse().ok().filter(|pid| *pid > 0)?;
    let started_at = parse_utc_ctime(start)?;
    let head = &reason[..open];
    let tool = if head.split_whitespace().next() == Some("claude") {
        LockTool::ClaudeCode
    } else {
        LockTool::Unknown
    };
    let agent_id = head
        .split_whitespace()
        .find_map(|word| word.strip_prefix("agent-"))
        .filter(|id| {
            !id.is_empty()
                && id.len() <= AGENT_ID_MAX_LEN
                && id.chars().all(|c| c.is_ascii_alphanumeric())
        })
        .map(str::to_string);
    Some(LockReason {
        tool,
        agent_id,
        pid,
        started_at,
    })
}

/// `Sat Nov 21 09:47:42 2026`, read as UTC whatever the local zone; `ctime` pads the day with a space.
fn parse_utc_ctime(text: &str) -> Option<i64> {
    crate::rfc3339::parse_ctime_utc(text)
}

pub(crate) fn judge_lock(
    reason: Option<&LockReason>,
    probe: impl Fn(u32) -> ProcessStart,
) -> LockState {
    let Some(reason) = reason else {
        return LockState::Unparsed;
    };
    match probe(reason.pid) {
        ProcessStart::StartedAt(started) => {
            if (started - reason.started_at).abs() <= START_TOLERANCE_SECS {
                LockState::Live
            } else {
                LockState::Stale
            }
        }
        ProcessStart::Gone => LockState::Stale,
        ProcessStart::Unknown => LockState::Live,
    }
}

/// Reads only the start time of the one pid a lock names; no arguments, environment or files.
pub(crate) fn process_start(pid: u32) -> ProcessStart {
    match StartTime::of(pid) {
        Ok(started) => started
            .unix_seconds()
            .map_or(ProcessStart::Unknown, ProcessStart::StartedAt),
        Err(KeyError::Gone) => ProcessStart::Gone,
        Err(KeyError::Unreadable) => ProcessStart::Unknown,
    }
}
