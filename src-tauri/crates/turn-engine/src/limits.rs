//! Every number of this crate. One that is a budget names it in
//! `docs/architecture/quality-and-budgets.md`; any other says why it is none.

use std::time::Duration;

/// The longest line an agent may send.
pub const LONGEST_LINE_BYTES: usize = 16 * 1024 * 1024; // not a budget: it is the fact N21, held by the app's line reader
/// What is kept of a longer line. Agents write a message's id and method before its `params`.
pub const LINE_FRONT_BYTES: usize = 4 * 1024; // not a budget: it holds two short members

/// How long a program may take over a call. A turn has no such limit: it can take minutes.
pub(crate) const CALL_ANSWER: Duration = Duration::from_secs(45); // not a budget: a first start downloads the program and restarts it
/// A change of mode touches only the program's own state, and writes may go unasked until it is
/// answered.
pub(crate) const MODE_ANSWER: Duration = Duration::from_secs(5); // not a budget: past it the turn is stopped
