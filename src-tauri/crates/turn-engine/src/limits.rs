//! Every number of this crate. One that is a budget names it in
//! `docs/architecture/quality-and-budgets.md`; any other says why it is none.

use std::time::Duration;

/// How long a program may take over a call. A turn has no such limit: it can take minutes.
pub(crate) const CALL_ANSWER: Duration = Duration::from_secs(45); // not a budget: a first start downloads the program and restarts it
/// A change of mode touches only the program's own state, and writes may go unasked until it is
/// answered.
pub(crate) const MODE_ANSWER: Duration = Duration::from_secs(5); // not a budget: past it the turn is stopped
/// How long a stopped turn may take to end before its program is ended.
pub(crate) const STOP_ANSWER: Duration = Duration::from_secs(5); // Q47

/// How long the look at the disk and the door may take over one question. Past it the person is asked, and
/// a later word on it finds its card.
pub(crate) const JUDGE_ANSWER: Duration = Duration::from_secs(10); // not a budget: a card is never wrong, only slower
/// How long a turn waits for its undo to be taken. Past it its writes ask.
pub(crate) const UNDO_ANSWER: Duration = Duration::from_secs(30); // not a budget: a large folder on a slow disk takes seconds
/// Each open question keeps its whole request. One more is refused.
pub(crate) const OPEN_QUESTIONS: usize = 64; // not a budget: a program asks about the few calls it runs at once

/// Past this a tool's answer is kept as its length, its hash and its count.
pub(crate) const KEPT_OUTPUT_LETTERS: usize = 64 * 1024; // not a budget: a row needs no more than the count
/// The files a call may name on its row.
pub(crate) const CALLED_FILES: usize = 2000; // not a budget: as many as one question about files may name
pub(crate) const CALLED_FILE_BYTES: usize = 1024; // not a budget: the longest path the open folder reads
pub(crate) const PLAN_ENTRIES: usize = 100; // not a budget: a longer plan is no plan a person follows
pub(crate) const PLAN_ENTRY_LETTERS: usize = 2000; // not a budget: as for the entries

/// What waits for a conversation before whoever sends it waits too. The conversation takes each at
/// once, so more of them wait only while its task gets no thread.
pub(crate) const WAITING_COMMANDS: usize = 64; // not a budget: a person and one host send them
pub(crate) const WAITING_LINES: usize = 8; // not a budget: as many of the longest line as may be held at once

/// The last words of a turn are told a moment after its end.
pub(crate) const LAST_WORDS: Duration = Duration::from_secs(2); // not a budget: past it the words its end was told with are shown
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
