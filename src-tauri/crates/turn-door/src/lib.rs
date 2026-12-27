//! One socket belongs to one agent process, and only a process below that agent is answered. Whoever
//! holds the conversation says when a turn begins and is over; a call outside of one goes no further.
#![forbid(unsafe_code)]
#![deny(unreachable_pub)]

mod door;
mod hand_over;
#[cfg(not(target_os = "macos"))]
mod nowhere;
#[cfg(target_os = "macos")]
mod on_macos;
mod tools;
mod turn;

pub use door::{Door, OpenDoor};
pub use hand_over::{HandFor, HandOver};
pub use tools::{AllowedCall, AnswersTurn, Cancelled, NO_TURN, ToolAnswer, ToolCall, ToolSpec};
pub use turn::{AskedBy, ConversationKey, Reach, Road, Turn};
