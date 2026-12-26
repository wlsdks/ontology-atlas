//! Keeps the control tower's answer true while Atlas runs, with nobody asking for it.
//!
//! `control-tower` works out who waits, and `session-signals` when a list is worth its cost. Here the
//! two meet: a look at the lists of Claude Code is taken when one is due, each session is given to the
//! project whose folder it runs in, and whoever draws the answer follows it.
//!
//! What it reads, it is handed ([`Surroundings`]). It names folders of the person, so nothing here is
//! printed.
#![forbid(unsafe_code)]
#![deny(unreachable_pub)]

mod post;
mod projects;
mod watch;

pub use control_tower::Doing;
pub use post::{NotAsked, ToldHome, ToldSession};
pub use projects::Projects;
pub use watch::{Standing, Surroundings, TowerWatch, Whereabouts};
