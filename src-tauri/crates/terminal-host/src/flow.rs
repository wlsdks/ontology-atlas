//! What passes between a program and the page that shows it, without a clock or a system call of its
//! own: the thread that carries it (`carrier.rs`) brings both.

use std::collections::VecDeque;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use crate::agent_marks::AgentMarks;
use crate::history::History;
use crate::program_status::{HearsStatus, OnTold, ToldByAgent, UNDERSTOOD};
use crate::{Agent, Page, Refusal, Size};

/// A page that has this much to draw is sent no more until it says what it drew.
pub(crate) const MOST_UNCONFIRMED: usize = 256 * 1024;

/// While the page draws, this much waits for it here; the program then waits too.
const MOST_WAITING: usize = 256 * 1024;

/// A page that keeps a program waiting this long without drawing anything has stopped, as a hidden
/// one does: the program goes on without it.
const STOPPED_AFTER: Duration = Duration::from_secs(2);

/// macOS hands a terminal's output over about 1 KB at a time. What follows a message this soon is
/// gathered into the next; the first bytes after a pause, such as a typed letter, go at once.
const GATHERED: Duration = Duration::from_millis(4);

/// Typed and pasted text a program has not read yet.
const MOST_INPUT: usize = 16 * 1024 * 1024;

#[derive(Default)]
pub(crate) struct Flow {
    history: History,
    shown: Option<Shown>,
    /// How many pages were shown this terminal; the count names the newest.
    attach_count: u32,
    /// What is typed, until the program takes it.
    input: VecDeque<u8>,
    size: Option<Size>,
    program: Life,
    /// None for a plain shell.
    marks: Option<AgentMarks>,
    /// Of an agent that is heard by what it draws alone.
    hears_status: Option<HearsStatus>,
    /// Nobody will ask for this terminal again.
    is_dismissed: bool,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) enum Life {
    #[default]
    Running,
    /// Its terminal is to be closed.
    Closing,
    /// Its terminal is closed, and the program may still run.
    Closed,
    Ended,
}

struct Shown {
    attach: u32,
    page: Page,
    /// Output held for this page from before it came, sent ahead of the rest.
    replay: VecDeque<u8>,
    needs_replay: bool,
    /// The place in the output up to which the page was sent it.
    sent: u64,
    unconfirmed: usize,
    /// When the page last drew something, or was given something after all was drawn.
    drew_at: Instant,
    has_stopped: bool,
    sent_at: Option<Instant>,
    knows_the_end: bool,
}

pub(crate) struct Message {
    pub(crate) attach: u32,
    pub(crate) page: Page,
    /// Empty for the end of the program.
    pub(crate) bytes: Vec<u8>,
}

/// What the carrying thread does next.
pub(crate) struct Turn {
    pub(crate) message: Option<Message>,
    pub(crate) resize: Option<Size>,
    pub(crate) life: Life,
    pub(crate) is_dismissed: bool,
    pub(crate) reads: bool,
    pub(crate) has_input: bool,
    /// When there is something to do even if nothing happens.
    pub(crate) next_look: Option<Duration>,
}

impl Flow {
    pub(crate) fn with(marks: Option<AgentMarks>) -> Self {
        Self {
            marks,
            ..Self::default()
        }
    }

    pub(crate) fn hears_its_status(&mut self, on_told: Option<OnTold>) {
        self.hears_status = Some(HearsStatus::calling(on_told));
    }

    pub(crate) fn told(&self) -> Option<ToldByAgent> {
        self.hears_status.as_ref().map(HearsStatus::told)
    }

    pub(crate) fn began_anew(&self) -> bool {
        self.marks.as_ref().is_some_and(AgentMarks::began_anew)
    }

    pub(crate) fn took_no_other_rules(&self) -> bool {
        let marks = self.marks.as_ref();
        marks.is_some_and(AgentMarks::took_no_other_rules)
    }

    pub(crate) fn is_spare(&self) -> bool {
        self.marks.as_ref().is_some_and(AgentMarks::is_spare)
    }

    pub(crate) fn agent(&self) -> Option<Agent> {
        self.marks.as_ref().map(AgentMarks::agent)
    }

    /// Returns the number that names this attach to [`Self::leave`].
    pub(crate) fn show_on(&mut self, page: Page, now: Instant) -> u32 {
        self.attach_count = self.attach_count.wrapping_add(1);
        self.shown = Some(Shown {
            attach: self.attach_count,
            page,
            replay: VecDeque::new(),
            needs_replay: true,
            sent: 0,
            unconfirmed: 0,
            drew_at: now,
            has_stopped: false,
            sent_at: None,
            knows_the_end: false,
        });
        self.attach_count
    }

    pub(crate) fn leave_the_page(&mut self) {
        self.shown = None;
    }

    pub(crate) fn confirm(&mut self, bytes: usize, now: Instant) {
        if let Some(shown) = &mut self.shown {
            shown.unconfirmed = shown.unconfirmed.saturating_sub(bytes);
            // A replay ends with the output itself, so what is left is counted from its end.
            let left = (shown.unconfirmed + shown.replay.len()) as u64;
            self.history.was_drawn_to(shown.sent.saturating_sub(left));
            shown.drew_at = now;
            shown.has_stopped = false;
        }
    }

    pub(crate) fn type_in(&mut self, text: &str) -> Result<(), Refusal> {
        if self.program != Life::Running {
            return Err(Refusal::Ended);
        }
        if self.input.len() + text.len() > MOST_INPUT {
            return Err(Refusal::InputFull);
        }
        self.input.extend(text.as_bytes());
        Ok(())
    }

    pub(crate) const fn history(&self) -> &History {
        &self.history
    }

    pub(crate) fn resize(&mut self, size: Size) {
        self.size = Some(size);
    }

    pub(crate) fn life(&self) -> Life {
        self.program
    }

    pub(crate) fn close(&mut self) {
        if self.program == Life::Running {
            self.program = Life::Closing;
        }
    }

    pub(crate) fn dismiss(&mut self) {
        self.is_dismissed = true;
    }

    #[cfg(any(windows, test))]
    pub(crate) fn agent_stands(&mut self, agent: Agent) {
        if let Some(marks) = &mut self.marks {
            marks.stands(agent);
        }
        if let (Agent::Left(_), Some(hears)) = (agent, &mut self.hears_status) {
            hears.agent_left(SystemTime::now());
        }
    }

    #[cfg(windows)]
    pub(crate) const fn begins_anew(&mut self) {
        if let Some(marks) = &mut self.marks {
            marks.begins_anew();
        }
    }

    #[cfg(windows)]
    pub(crate) const fn turns_to_the_spare(&mut self) {
        if let Some(marks) = &mut self.marks {
            marks.turns_to_the_spare();
        }
    }

    /// The terminal closes before all that the program drew was read.
    #[cfg(unix)]
    pub(crate) fn leaves_output_unread(&mut self) {
        if let Some(marks) = &mut self.marks {
            marks.may_have_missed_one();
        }
    }

    pub(crate) fn has_closed(&mut self) {
        self.program = Life::Closed;
        if let Some(marks) = &mut self.marks {
            self.history.add(&marks.rest());
        }
        if let Some(hears) = &mut self.hears_status {
            hears.agent_left(SystemTime::now());
        }
        self.forget_input();
    }

    pub(crate) fn has_ended(&mut self) {
        self.program = Life::Ended;
    }

    pub(crate) fn drew(&mut self, bytes: &[u8]) {
        let Some(marks) = &mut self.marks else {
            self.history.add(bytes);
            return;
        };
        let ran = marks.agent() == Agent::Running;
        let drawn = marks.take_from(bytes);
        self.history.add(&drawn);
        self.hears(&drawn, ran);
    }

    /// What the shell before and after the agent draws says nothing of it.
    fn hears(&mut self, drawn: &[u8], ran: bool) {
        let stands = self.agent();
        let Some(hears) = &mut self.hears_status else {
            return;
        };
        let now = SystemTime::now();
        let runs = stands == Some(Agent::Running);
        let asks = (ran || runs) && hears.hears(drawn, now);
        if matches!(stands, Some(Agent::Left(_))) {
            hears.agent_left(now);
        }
        let waits_already = self.input.len() > MOST_INPUT / 2;
        if asks && runs && !waits_already {
            self.input.extend(UNDERSTOOD.as_bytes());
        }
    }

    pub(crate) fn input(&self) -> &[u8] {
        self.input.as_slices().0
    }

    pub(crate) fn forget_input(&mut self) {
        self.input = VecDeque::new();
    }

    pub(crate) fn has_taken(&mut self, count: usize) {
        self.input.drain(..count);
        if self.input.is_empty() {
            self.input.shrink_to(1024);
        }
    }

    /// What to do now. It is asked again after every message, and when something happened.
    pub(crate) fn turn(&mut self, now: Instant) -> Turn {
        let mut turn = Turn {
            message: None,
            resize: self.size.take(),
            life: self.program,
            is_dismissed: self.is_dismissed,
            reads: true,
            has_input: !self.input.is_empty(),
            next_look: None,
        };
        let Some(shown) = &mut self.shown else {
            return turn;
        };
        shown.catch_up(&self.history);
        let waiting = shown.waiting(&self.history);
        let room = MOST_UNCONFIRMED.saturating_sub(shown.unconfirmed);
        if waiting > 0 && room > 0 && !shown.has_stopped {
            let gathered_at = shown.sent_at.map(|sent| sent + GATHERED);
            if let Some(gathered_at) = gathered_at.filter(|at| *at > now) {
                turn.reads = waiting <= MOST_WAITING;
                turn.next_look = Some(gathered_at - now);
            } else {
                let bytes = shown.next(&self.history, room, now);
                turn.message = Some(shown.message(bytes));
            }
        } else if waiting == 0 && self.program == Life::Ended && !shown.knows_the_end {
            shown.knows_the_end = true;
            turn.message = Some(shown.message(Vec::new()));
        } else if waiting > MOST_WAITING && !shown.has_stopped {
            let stops_at = shown.drew_at + STOPPED_AFTER;
            if stops_at > now {
                turn.reads = false;
                turn.next_look = Some(stops_at - now);
            } else {
                shown.stop();
            }
        }
        turn
    }

    /// The page of `attach` is not there any more. One that came in its place stays.
    pub(crate) fn leave(&mut self, attach: u32) {
        if self
            .shown
            .as_ref()
            .is_some_and(|shown| shown.attach == attach)
        {
            self.shown = None;
        }
    }
}

impl Shown {
    fn message(&self, bytes: Vec<u8>) -> Message {
        Message {
            attach: self.attach,
            page: Arc::clone(&self.page),
            bytes,
        }
    }

    fn waiting(&self, history: &History) -> usize {
        let not_sent = history.end() - self.sent;
        self.replay.len() + usize::try_from(not_sent).unwrap_or(usize::MAX - self.replay.len())
    }

    /// A page that comes, or draws again after output went by it, starts from all that is held.
    fn catch_up(&mut self, history: &History) {
        if !self.has_stopped && (self.needs_replay || !history.holds_from(self.sent)) {
            self.replay = history.replay().into();
            self.sent = history.end();
            self.needs_replay = false;
        }
    }

    fn stop(&mut self) {
        self.has_stopped = true;
        self.needs_replay |= !self.replay.is_empty();
        self.sent = self.sent.saturating_sub(self.replay.len() as u64);
        self.replay = VecDeque::new();
    }

    fn next(&mut self, history: &History, most: usize, now: Instant) -> Vec<u8> {
        let from_replay = self.replay.len().min(most);
        let mut bytes: Vec<u8> = self.replay.drain(..from_replay).collect();
        if self.replay.is_empty() {
            self.replay = VecDeque::new();
            let live = history.from(self.sent, most - from_replay);
            self.sent += live.len() as u64;
            bytes.extend(live);
        }
        if self.unconfirmed == 0 {
            self.drew_at = now;
        }
        self.unconfirmed += bytes.len();
        self.sent_at = Some(now);
        bytes
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::history::HELD;

    fn page() -> Page {
        Arc::new(|_| true)
    }

    /// Everything the page is given until it has to wait, each message confirmed when `confirms`.
    fn given(flow: &mut Flow, now: &mut Instant, confirms: bool) -> Vec<Vec<u8>> {
        let mut messages = Vec::new();
        loop {
            *now += GATHERED;
            let Some(Message { bytes, .. }) = flow.turn(*now).message else {
                return messages;
            };
            if confirms {
                flow.confirm(bytes.len(), *now);
            }
            messages.push(bytes);
        }
    }

    #[test]
    fn a_page_is_never_sent_more_than_it_may_leave_unconfirmed() {
        let (mut flow, mut now) = (Flow::default(), Instant::now());
        flow.drew(&vec![b'x'; 900 * 1024]);
        flow.show_on(page(), now);
        let sent = given(&mut flow, &mut now, false).concat();
        assert_eq!(sent.len(), MOST_UNCONFIRMED);
        flow.confirm(1000, now);
        assert_eq!(given(&mut flow, &mut now, false).concat().len(), 1000);
    }

    #[test]
    fn while_the_page_draws_the_program_waits_and_nothing_is_dropped() {
        let (mut flow, mut now) = (Flow::default(), Instant::now());
        flow.show_on(page(), now);
        let mut drawn = Vec::new();
        let mut written = Vec::new();
        for line in 0..400_000_u32 {
            let line = format!("{line}\r\n");
            written.extend_from_slice(line.as_bytes());
            flow.drew(line.as_bytes());
            let turn = flow.turn(now);
            let is_full = !turn.reads;
            if let Some(Message { bytes, .. }) = turn.message {
                flow.confirm(bytes.len(), now);
                drawn.extend(bytes);
            }
            if is_full {
                drawn.extend(given(&mut flow, &mut now, true).concat());
            }
        }
        drawn.extend(given(&mut flow, &mut now, true).concat());
        assert!(written.len() > 2 * HELD);
        assert_eq!(drawn.strip_prefix(b"\x1bc"), Some(written.as_slice()));
    }

    #[test]
    fn a_page_that_stops_drawing_holds_the_program_for_two_seconds_and_no_longer() {
        let (mut flow, mut now) = (Flow::default(), Instant::now());
        flow.show_on(page(), now);
        flow.drew(&vec![b'x'; HELD]);
        given(&mut flow, &mut now, false);
        let held = flow.turn(now);
        assert!(!held.reads);
        let patience = held.next_look.unwrap();
        assert!(patience <= STOPPED_AFTER);
        now += patience;
        assert!(flow.turn(now).reads);
        for _ in 0..40 {
            flow.drew(&vec![b'y'; 64 * 1024]);
            let turn = flow.turn(now);
            assert!(turn.reads && turn.message.is_none() && turn.next_look.is_none());
        }
        flow.confirm(MOST_UNCONFIRMED, now);
        let caught_up = given(&mut flow, &mut now, true).concat();
        let from_nothing = caught_up
            .strip_prefix(b"\x1bc")
            .expect("the gap is not drawn over");
        assert_eq!(from_nothing, vec![b'y'; HELD]);
    }

    #[test]
    fn a_letter_goes_at_once_and_what_follows_it_is_gathered() {
        let (mut flow, mut now) = (Flow::default(), Instant::now());
        flow.show_on(page(), now);
        given(&mut flow, &mut now, true);
        now += Duration::from_secs(1);
        flow.drew(b"a");
        assert_eq!(flow.turn(now).message.unwrap().bytes, b"a");
        flow.drew(b"b");
        let turn = flow.turn(now);
        assert!(turn.message.is_none());
        assert_eq!(turn.next_look, Some(GATHERED));
        flow.drew(b"c");
        assert_eq!(flow.turn(now + GATHERED).message.unwrap().bytes, b"bc");
    }

    #[test]
    fn each_page_is_told_the_end_once_and_after_everything_else() {
        let (mut flow, mut now) = (Flow::default(), Instant::now());
        flow.show_on(page(), now);
        flow.drew(b"last words");
        flow.has_closed();
        flow.has_ended();
        let all: Vec<Vec<u8>> = given(&mut flow, &mut now, true);
        assert_eq!(all, [b"\x1bclast words".to_vec(), Vec::new()]);
        assert!(given(&mut flow, &mut now, true).is_empty());
        flow.show_on(page(), now);
        assert_eq!(given(&mut flow, &mut now, true), all);
    }

    #[test]
    fn a_page_leaves_by_its_own_number_and_cuts_no_page_that_came_after() {
        let (mut flow, now) = (Flow::default(), Instant::now());
        let before = flow.show_on(page(), now);
        let after = flow.show_on(page(), now);
        flow.leave(before);
        flow.drew(b"on");
        assert_eq!(flow.turn(now).message.unwrap().attach, after);
        flow.leave(after);
        flow.drew(&vec![b'x'; MOST_WAITING * 2]);
        let turn = flow.turn(now);
        assert!(turn.message.is_none() && turn.reads, "nobody is there");
    }

    /// Leaves after `confirmed` bytes of all that was sent, and returns what the next page gets.
    fn after_a_page_that_drew(confirmed: usize) -> Vec<u8> {
        let (mut flow, mut now) = (Flow::default(), Instant::now());
        flow.drew(b"1\x1b[6n2");
        let first = flow.show_on(page(), now);
        given(&mut flow, &mut now, false);
        flow.drew(b"3\x1b[c4");
        given(&mut flow, &mut now, false);
        flow.confirm(confirmed, now);
        flow.leave(first);
        flow.drew(b"5");
        flow.show_on(page(), now);
        given(&mut flow, &mut now, true).concat()
    }

    #[test]
    fn what_a_page_left_undrawn_comes_whole_and_once_to_the_next() {
        // The reset counts as two bytes drawn, a position question as four and an identity one as three.
        let asked_both = b"\x1bc1\x1b[6n23\x1b[c45";
        for confirmed in [0, 2, 3] {
            assert_eq!(after_a_page_that_drew(confirmed), asked_both, "{confirmed}");
        }
        for confirmed in [7, 8, 9] {
            let asked_the_second = b"\x1bc123\x1b[c45";
            assert_eq!(
                after_a_page_that_drew(confirmed),
                asked_the_second,
                "{confirmed}"
            );
        }
        for confirmed in [12, 13, 1000] {
            assert_eq!(
                after_a_page_that_drew(confirmed),
                b"\x1bc12345",
                "{confirmed}"
            );
        }
        // Half of a question that the page did not get to the end of is asked whole.
        assert_eq!(after_a_page_that_drew(5), asked_both);
    }

    #[test]
    fn text_for_a_program_that_reads_none_has_a_limit() {
        let mut flow = Flow::default();
        let most = "x".repeat(MOST_INPUT);
        flow.type_in(&most).unwrap();
        assert!(matches!(flow.type_in("y"), Err(Refusal::InputFull)));
        flow.has_closed();
        assert!(matches!(flow.type_in("y"), Err(Refusal::Ended)));
    }
}
