//! The commands of the page that ask a model, with the shapes of their answers. Only the app's root
//! names them, to register them.
//!
//! A line takes a whole file, as a command is a function and two macros of Tauri's.

pub use super::agent_turn::command::*;
pub use super::agent_turn::compile::command::*;
pub use super::requests::*;
pub use super::secrets::*;
pub use super::verify::*;
