//! When to ask Claude Code for its session list, so that nobody has to ask it every few seconds.
//!
//! Claude Code keeps a small file for each session that runs, `sessions/<pid>.json` in its settings
//! folder, and was seen to write it when the session's state changes and not while it works on
//! (`docs/research/2026-12-25-what-an-app-costs-while-nobody-looks.md`). `Watch` tells of such a
//! write and `Turns` says when it is worth a list, which starts a program.
//!
//! No file is opened. The form of these files is promised to nobody, so a write is only a reason to
//! ask, and the list alone says what a session does. The key files that lie beside them are passed
//! over by name.

#![forbid(unsafe_code)]

mod turns;
mod watch;

pub use turns::{Asked, Turns};
pub use watch::{Signal, Watch};
