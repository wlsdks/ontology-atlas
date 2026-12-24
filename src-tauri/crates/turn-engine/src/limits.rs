//! Every number of this crate. One that is a budget names it in
//! `docs/architecture/quality-and-budgets.md`; any other says why it is none.

/// The longest line an agent may send.
pub const LONGEST_LINE_BYTES: usize = 16 * 1024 * 1024; // not a budget: it is the fact N21, held by the app's line reader
