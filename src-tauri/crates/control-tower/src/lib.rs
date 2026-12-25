//! Which agent waits for the person, over every project at once: one state for the menu bar's icon,
//! one sentence, and a row for each agent.
//!
//! Each source is held with its last word. A reading that failed once keeps that word, since the
//! next one is seconds away. A source that failed twice in a row is lost: its agents are still told,
//! as they were last seen, but nothing counts them. While a source is lost or was never read, or an
//! agent's state is not known, no sentence says that nothing waits, and the answer names the gap
//! even when something else waits (`docs/specs/2026-12-25-menu-bar-control-tower.md`, criterion 3).
//!
//! It reads nothing and keeps no clock. Who calls it says what was read and when.

#![forbid(unsafe_code)]

mod answer;
mod tower;

pub use answer::{Answer, Gap, IconState, Kind, Missing, Project, Row, Sentence, Standing};
pub use tower::{Agent, AgentId, Doing, NotRead, ProjectId, Source, Tower};
