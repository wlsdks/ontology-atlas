//! Text as agents read it from the JavaScript server, written once for every crate that answers
//! them: how long a string is and where it may be cut, what counts as whitespace, how a number is
//! written, in what order text is listed, and how a moment is written and read (`toISOString`,
//! `Date.parse`).
//!
//! The answers are compared with the JavaScript server's, so these rules keep JavaScript's meaning
//! where Rust's differs. One difference is chosen: a cut never falls inside a character
//! ([`utf16::prefix`]).

// Lints that catch a wasted copy, a needless allocation or a value built when it is not used;
// kept on here for good.
#![warn(
    clippy::redundant_clone,
    clippy::assigning_clones,
    clippy::needless_collect,
    clippy::format_push_string,
    clippy::format_collect,
    clippy::or_fun_call,
    clippy::large_stack_arrays,
    clippy::implicit_clone,
    clippy::option_option,
    clippy::needless_pass_by_ref_mut
)]
pub mod code_fence;
pub mod collation;
pub mod json;
pub mod key_order;
pub mod number;
pub mod pagination;
pub mod utf16;
pub mod whitespace;

pub use iso_time;
