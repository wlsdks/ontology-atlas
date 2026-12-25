//! `agent-activity.json`: that an agent is at work in the vault now. The app writes it as a turn goes
//! on and clears it as the turn ends (`src/views/home/lib/agent/acp-agent-heartbeat.ts`), and an
//! agent outside the app may write it too. It names no format, and one that does is of this one up to
//! [`FORMAT`].

use std::io::{self, Read};

use atlas_contract::{Millis, Moment, wire};
use confined_files::{FormatStanding, number_standing};

use crate::VaultRecord;
use crate::fields::{Fields, Word};
use crate::log::Pass;
use crate::record::{OneObject, OwnFormat};

/// A heartbeat is a few hundred bytes; a larger file is not one.
const FILE_MAX_BYTES: u64 = 1024 * 1024;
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
    /// Atlas wrote it for a turn of its own, which ends with the app.
    pub by_atlas: bool,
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

impl VaultRecord for HeartbeatRead {
    const FILE: &'static str = "agent-activity.json";
    const ABSENT: Self = Self::Absent;

    fn read(from: impl Read, _: impl FnMut() -> bool) -> io::Result<Pass<Self>> {
        let read = OneObject::read(
            from,
            FILE_MAX_BYTES,
            OwnFormat::Number {
                field: "v",
                own: FORMAT,
            },
            |text| Fields::read(text).and_then(parse),
        )?;
        Ok(Pass::ToTheEnd(match read {
            OneObject::Read(heartbeat) => Self::Written { heartbeat },
            OneObject::Newer => Self::Newer,
            OneObject::Blank(_) | OneObject::Damaged => Self::Damaged,
        }))
    }
}

fn parse(mut file: Fields) -> Option<Heartbeat> {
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
        by_atlas: file.is_true("byAtlas"),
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
