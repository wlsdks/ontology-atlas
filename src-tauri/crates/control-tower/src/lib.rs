//! Which agent waits for the person, over every project at once: one state for the menu bar's icon,
//! one sentence, and a row for each agent.
//!
//! Two readings come in, and each is held with its last word. A reading that failed once keeps that
//! word, since the next one is seconds away. One that failed twice in a row is lost: its agents are
//! still told, as they were last seen, but nothing counts them, and no sentence says that nothing
//! waits (`docs/specs/2026-12-25-menu-bar-control-tower.md`, criterion 3).
//!
//! It reads nothing and keeps no clock. Who calls it says what was read and when.

#![forbid(unsafe_code)]

mod answer;
mod tower;

pub use answer::{Answer, IconState, Project, Row, Sentence, Standing};
pub use tower::{Agent, AgentId, Doing, NotRead, Source, Tower};
