//! Every number of this crate. One that is a budget names it in
//! `docs/architecture/quality-and-budgets.md`; any other says why it is none.

use std::time::Duration;

/// The last words of a turn are told a moment after its end.
pub(crate) const LAST_WORDS: Duration = Duration::from_secs(2); // not a budget: past it the words its end was told with are shown
/// The agent says a message back that was entered, or it is told as not confirmed.
pub(crate) const SAID_BACK_WITHIN: Duration = Duration::from_secs(3); // not a budget: the hook of a message takes a tenth of a second
/// The same for a turn that was to stop.
pub(crate) const STOPPED_WITHIN: Duration = Duration::from_secs(3); // not a budget: as for a message
/// The lines a talk holds. The oldest go first.
pub(crate) const TALK_LINES: usize = 2000; // not a budget: the largest case of the task as a conversation
/// How many lines past that go at once, as each time every line moves.
pub(crate) const TALK_LINES_LET_GO: usize = 100; // not a budget: a twentieth
/// The turns a talk holds with what each changed.
pub(crate) const TALK_TURNS: usize = 500; // not a budget: more than its lines are of
/// The lines a page is told at once: the newest first, the rest as it asks.
pub(crate) const LINES_AT_ONCE: usize = 200; // not a budget: several screens
/// The same in bytes, so that a snapshot leaves room for what follows it.
pub(crate) const LINE_BYTES_AT_ONCE: usize = 96 * 1024; // Q27
/// All that one talk holds: its lines, what is early of its messages, its questions and its steps'
/// details. The oldest lines go first.
pub(crate) const TALK_BYTES: usize = 14 * 1024 * 1024; // not a budget: a dozen talks hold 168 MiB at most
/// How much more goes at once, as each time every line moves.
pub(crate) const LET_GO_BEYOND: usize = 256 * 1024; // not a budget: a fiftieth
/// What is kept of all that the steps of one talk were given and gave back. The oldest goes first.
pub(crate) const STEP_DETAIL_BYTES: usize = 4 * 1024 * 1024; // not a budget: a dozen talks hold 48 MiB at most
/// The end of an output, which tells how it went.
pub(crate) const STEP_OUTPUT_BYTES: usize = 256 * 1024; // not a budget: thousands of lines, of which a person reads the last
/// What is remembered as over, so that a late word does not begin it again.
pub(crate) const REMEMBERED_AS_OVER: usize = 64; // not a budget: a word is late by a few turns at most
