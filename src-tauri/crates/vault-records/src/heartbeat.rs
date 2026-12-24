//! `agent-activity.json`: that an agent is at work in the vault now. The app writes it as a turn goes
//! on and clears it as the turn ends (`src/views/home/lib/agent/acp-agent-heartbeat.ts`), and an
//! agent outside the app may write it too. It names no format, and one that does is of this one up to
//! [`FORMAT`].

use std::io::{self, Read};

use atlas_contract::{Millis, Moment, wire};
use confined_files::{FormatStanding, number_standing, reads_as_newer};

use crate::fields::{Fields, Word};

pub const HEARTBEAT: &str = "agent-activity.json";
/// A heartbeat is a few hundred bytes; a larger file is not one.
const FILE_MAX_BYTES: usize = 1024 * 1024;
const FORMAT: u32 = 1;
/// A heartbeat nobody renewed for longer says nothing of now. `agent-work-session.ts` ends a silent
/// session after the same time.
const STALE_AFTER_MS: u64 = 5 * 60 * 1000;

/// What the vault says of an agent at work in it.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HeartbeatRead {
    Absent,
    Written {
        heartbeat: Heartbeat,
    },
    /// A newer Atlas wrote it.
    Newer,
    Damaged,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Heartbeat {
    /// The runtime's name, as the agent gave it.
    pub agent: String,
    pub state: AgentState,
    pub summary: Option<String>,
    /// The slug of the concept it works on.
    pub concept: Option<String>,
    pub files: Vec<String>,
    /// The first step of its plan.
    pub next_step: Option<String>,
    /// The last of the map's tools it called.
    pub last_tool: Option<String>,
    pub updated_at: Moment,
    /// From then on it says nothing of now.
    pub stale_at: Moment,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AgentState {
    Planning,
    Editing,
    Verifying,
    Blocked,
    Complete,
}

impl Word for AgentState {
    const WORDS: &'static [(&'static str, Self)] = &[
        ("planning", Self::Planning),
        ("editing", Self::Editing),
        ("verifying", Self::Verifying),
        ("blocked", Self::Blocked),
        ("complete", Self::Complete),
    ];
}

impl HeartbeatRead {
    /// Reads a whole file, holding at most [`FILE_MAX_BYTES`] of it.
    pub fn read(mut from: impl Read) -> io::Result<Self> {
        let mut text = Vec::new();
        from.by_ref()
            .take(FILE_MAX_BYTES as u64 + 1)
            .read_to_end(&mut text)?;
        if text.len() <= FILE_MAX_BYTES
            && let Some(heartbeat) = parse(&text)
        {
            return Ok(Self::Written { heartbeat });
        }
        Ok(
            if reads_as_newer(text.as_slice().chain(from), "v", FORMAT)? {
                Self::Newer
            } else {
                Self::Damaged
            },
        )
    }
}

fn parse(text: &[u8]) -> Option<Heartbeat> {
    let mut file = Fields::read(text)?;
    let standing = number_standing(file.get("v"), FORMAT);
    if !matches!(standing, FormatStanding::Own | FormatStanding::Absent) {
        return None;
    }
    let updated_at = file.moment("updatedAt")?;
    let mut focus = file.record("focus");
    let mut of_focus = |name: &str| focus.as_mut().and_then(|focus| focus.trimmed(name));
    Some(Heartbeat {
        agent: file.trimmed("agent")?,
        state: file.word("state")?,
        summary: of_focus("summary"),
        concept: of_focus("ontologySlug"),
        files: focus.map_or_else(Vec::new, |mut focus| said(focus.texts("files"))),
        next_step: said(file.texts("plan")).into_iter().next(),
        last_tool: file
            .record("evidence")
            .and_then(|mut evidence| said(evidence.texts("mcp")).pop()),
        updated_at,
        stale_at: updated_at.after(Millis::of(STALE_AFTER_MS))?,
    })
}

/// The texts that say something, without the white space around them.
fn said(texts: Vec<String>) -> Vec<String> {
    texts
        .into_iter()
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
        .collect()
}

#[cfg(test)]
#[path = "heartbeat_tests.rs"]
mod tests;
