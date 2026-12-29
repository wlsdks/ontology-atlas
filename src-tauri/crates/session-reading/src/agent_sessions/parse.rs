//! Claude Code's session list, reduced to what a room needs. The schema is promised to no one, so
//! every value comes from a closed list and anything else means unknown.

use std::path::PathBuf;

use serde::de::IgnoredAny;
use serde::{Deserialize, Serialize};

use agents_at_work::plain_text::SessionName;

const KINDS: [&str; 2] = ["interactive", "background"];
const STATUSES: [&str; 3] = ["busy", "waiting", "idle"];
const WAITS: [&str; 5] = [
    "permission prompt",
    "sandbox request",
    "input needed",
    "dialog open",
    "worker request",
];
const BACKGROUND_STATES: [&str; 5] = ["working", "blocked", "done", "failed", "stopped"];

/// An id is a short run of letters, digits, `-` and `_`; anything else is no id.
const ID_MAX_CHARS: usize = 64;

/// Session ids and subagent ids, so that one cannot name another folder.
pub(crate) fn is_id(text: &str) -> bool {
    !text.is_empty()
        && text.len() <= ID_MAX_CHARS
        && text
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

/// A session's id as its list gives it: used to find its files, and given to Claude Code alone where a person
/// goes on with it. Never sent to the page, logged or shown.
#[derive(Clone, PartialEq, Eq, Hash)]
pub(crate) struct SessionKey(String);

impl std::fmt::Debug for SessionKey {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("SessionKey(..)")
    }
}

impl SessionKey {
    /// A key from a listed id that `is_id`; `None` for any other.
    pub(crate) fn from_listed(raw: &str) -> Option<Self> {
        is_id(raw).then(|| Self(raw.to_string()))
    }

    /// The id as the session's file and folder are named.
    pub(crate) fn file_stem(&self) -> &str {
        &self.0
    }
}

/// What a session says of itself, as far as a room shows it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(
    any(test, feature = "typescript"),
    derive(ts_rs::TS),
    ts(rename = "AgentSessionState")
)]
#[serde(rename_all = "camelCase")]
pub(crate) enum SessionState {
    WaitingApproval,
    WaitingAnswer,
    Working,
    Replied,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ListedSession {
    pub(crate) pid: u32,
    /// Milliseconds since the epoch: when the session began, at or after its process did.
    pub(crate) started_at_ms: i64,
    pub(crate) folder: PathBuf,
    pub(crate) state: SessionState,
    /// Absent when the person switched names off, or the entry has no usable one.
    pub(crate) name: Option<SessionName>,
    /// Which session files are this session's; absent when the list gives no usable id.
    pub(crate) key: Option<SessionKey>,
}

/// One entry of the list. A field outside these makes the entry unknown. `id` is never read into a
/// value, and `sessionId` only into a key that stays in Rust; the name is read only while the
/// person leaves names on.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Entry {
    pid: Option<u32>,
    cwd: Option<String>,
    #[serde(rename = "startedAt")]
    started_at: Option<i64>,
    kind: Option<String>,
    status: Option<String>,
    #[serde(rename = "waitingFor")]
    waiting_for: Option<String>,
    state: Option<String>,
    #[serde(default)]
    name: Option<serde_json::Value>,
    #[serde(rename = "sessionId", default)]
    session_id: Option<serde_json::Value>,
    #[serde(rename = "id", default)]
    _id: IgnoredAny,
}

/// The entries that are wholly understood, with their names when `keep_names`; `None` when the
/// text is not a JSON list. O(entries).
pub(crate) fn parse_sessions(text: &str, keep_names: bool) -> Option<Vec<ListedSession>> {
    let entries: Vec<serde_json::Value> = serde_json::from_str(text).ok()?;
    Some(
        entries
            .into_iter()
            .filter_map(|entry| Entry::deserialize(entry).ok())
            .filter_map(|entry| listed(entry, keep_names))
            .collect(),
    )
}

fn listed(entry: Entry, keep_names: bool) -> Option<ListedSession> {
    if !KINDS.contains(&entry.kind.as_deref()?) {
        return None;
    }
    Some(ListedSession {
        pid: entry.pid?,
        started_at_ms: entry.started_at?,
        folder: PathBuf::from(entry.cwd?),
        state: session_state(
            entry.status.as_deref(),
            entry.waiting_for.as_deref(),
            entry.state.as_deref(),
        )?,
        name: match (keep_names, entry.name) {
            (true, Some(serde_json::Value::String(raw))) => SessionName::name(&raw),
            _ => None,
        },
        key: match entry.session_id {
            Some(serde_json::Value::String(raw)) => SessionKey::from_listed(&raw),
            _ => None,
        },
    })
}

/// The room state for one entry's own words; `None` when any of them is outside its list, or when
/// together they say nothing a room shows (a stopped session, a wait with no reason).
pub(crate) fn session_state(
    status: Option<&str>,
    waiting_for: Option<&str>,
    state: Option<&str>,
) -> Option<SessionState> {
    let known = |value: Option<&str>, list: &[&str]| value.is_none_or(|text| list.contains(&text));
    if !known(status, &STATUSES) || !known(waiting_for, &WAITS) || !known(state, &BACKGROUND_STATES)
    {
        return None;
    }
    match (status, waiting_for, state) {
        (Some("waiting"), Some("permission prompt" | "sandbox request"), _) => {
            Some(SessionState::WaitingApproval)
        }
        (Some("waiting"), Some(_), _) | (_, _, Some("blocked")) => {
            Some(SessionState::WaitingAnswer)
        }
        (Some("waiting"), None, _) => None,
        (_, _, Some("failed")) => Some(SessionState::Failed),
        (Some("busy"), _, _) | (_, _, Some("working")) => Some(SessionState::Working),
        (Some("idle"), _, _) | (_, _, Some("done")) => Some(SessionState::Replied),
        _ => None,
    }
}
