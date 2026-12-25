//! What stands in a folder a person picked, before any of it is opened: which projects it holds, when
//! each was last worked on here, and which are copies of one repository.
//!
//! A picked folder may hold anything: other people's code, a wrong pick, a folder made to do harm. So
//! nothing here starts a program, not even Git, since a repository's own settings can start one. It
//! reads names, and of each repository the `.git` entry, the ends of its log and its settings, regular
//! files only, 64 KB at most, through no link. No text of them leaves this crate: an address may hold
//! a password and a log holds names, so the answer carries a date, a hash and what is the same as what.

#![forbid(unsafe_code)]

mod answer;
mod apart;
mod asking;
mod choices;
mod desk;
mod git_files;
mod kept;
mod look;
mod names;
mod opened;
mod project_facts;
mod standing;

pub use answer::{Ended, Facts, Found, Look, Project, Stage, Worked};
pub use desk::{Chosen, Desk, Leaving, Needs, NotForgotten, Seen};
pub use look::{Looked, Looking, look_in};
pub use opened::{NotOpened, OpenProject, Opened, OpenedSeen};
