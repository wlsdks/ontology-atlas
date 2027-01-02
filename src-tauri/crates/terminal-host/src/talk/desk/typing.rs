//! What Atlas itself types into the input line of the agent, and nothing else of Atlas does: a message in
//! a paste, the Return behind it, and the Escape that stops a turn.
//!
//! A Return at the wrong place chooses something, as in a menu or at the question whether to trust the
//! folder, and an Escape refuses what is asked. So the one is pressed only where the message is seen to
//! stand in the input line, whole and alone, and the other only where that line is seen. The last look and
//! the key are made while nothing more can be read of the program and nothing typed: only what the program
//! had not written by then can come between.

use std::sync::{Mutex, MutexGuard, PoisonError, Weak};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

use agent_talk::program::{Escape, Look, TalkProgram};
use agent_talk::{FirstQuestion, ItemKey, SaidAt, Sending, TurnLimit, WhyNotEntered};
use machine_calls::process_key::ProcessKey;

use super::{Come, Door, HookDoor, Listening, Stands, Told, Way, locked};
use crate::carrier::Carried;
use crate::flow::{Flow, Life};
use crate::pseudo_terminal::AtlasSide;
use crate::sending::{EnteredBy, Given, NotTyped, OwnMessage, Sent};
use crate::talk::drawn_line::reads_as;
use crate::talk::drawn_screen::{CAUGHT_UP_WITHIN, Clock, Drawn, READ_WITHIN, most_rows};
use crate::{Agent, Size};
use held_terminals::control_sequences::{is_a_move, is_of_the_person};

/// A message that is not seen in the input line by then is not entered.
const SEEN_WITHIN: Duration = Duration::from_secs(2);
/// It stands there for so long before Return, so a question that comes up just then is drawn first.
/// Longer in the tests, whose stand-in draws late on a busy computer.
pub(crate) const STANDS_FOR: Duration = Duration::from_millis(if cfg!(test) { 200 } else { 50 });
const LOOK_GAP: Duration = Duration::from_millis(10);
/// What a key of the person's did is drawn by then.
const DRAWN_WITHIN: Duration = Duration::from_millis(500);
/// The words of Atlas that were left in the line are looked for so long after a key, as one that entered
/// them is told by the agent first.
const TOLD_WITHIN: Duration = Duration::from_millis(1500);
/// The words that Atlas entered are drawn away by then. A program that is busy with them does so late.
const ENTERED_GOES_WITHIN: Duration = Duration::from_secs(2);
/// A second Escape waits so long for the first: two at once open another menu.
const STOPS_WITHIN: Duration = Duration::from_secs(3);
/// The menu of a question that was answered from here is drawn away by then. A panel ends the agent of a turn
/// that still runs five seconds after its Stop, so it is less.
const ANSWERED_GOES_WITHIN: Duration = Duration::from_secs(3);

/// In a terminal of fewer rows a program may cut off what its input line is known by.
const USUAL_ROWS: u16 = 24;
/// A line that is missing for so long is cut off. For less it may be a drawing that is half done, and a new
/// size would have all of it drawn again for nothing.
const MISSING_FOR: Duration = Duration::from_millis(50);

const PASTE: (&str, &str) = ("\x1b[200~", "\x1b[201~");
const RETURN: &str = "\r";
const ESCAPE: &str = "\x1b";
/// It opens a line for more words beside an answer.
const TAB: &str = "\t";

/// Whether the input line is seen to hold nothing.
pub(crate) type LineWatch = Box<dyn Fn() -> bool + Send>;

/// Whether a turn of this run was heard of.
#[derive(Default, PartialEq, Eq)]
enum Turns {
    #[default]
    NoneYet,
    Heard,
}

/// What whoever types from Atlas has to know of one terminal.
#[derive(Default)]
pub(super) struct Typing {
    /// How many keys the person pressed in the terminal, and when the last.
    keys: u64,
    last_key: Option<Instant>,
    stands: Stands,
    turns: Turns,
    /// The turn that runs.
    running: Option<ItemKey>,
    /// A question may stand on the terminal that waits for nobody here.
    may_ask: bool,
    /// The report of a question is on its way, or one that may be.
    ask_comes: bool,
    given: Given,
    is_sending: bool,
    /// When Atlas entered the last message, and how many keys the person had pressed by then.
    entered: Option<(Instant, u64)>,
    stopped_at: Option<Instant>,
    /// When Atlas answered the last question. A key of the person's may open a menu of its own.
    answered_at: Option<Instant>,
}

impl Typing {
    pub(super) fn is_answered_from_here(&mut self) {
        self.answered_at = Some(Instant::now());
    }

    /// Whether what stands in the line may be the message Atlas entered, not yet drawn away.
    fn may_show_what_was_entered(&self) -> bool {
        self.entered
            .is_some_and(|(at, keys)| keys == self.keys && at.elapsed() < ENTERED_GOES_WITHIN)
    }

    pub(super) fn is_heard_no_more(&mut self) {
        self.stands = Stands::NotHeard;
        self.running = None;
    }
}

/// One terminal, for whoever types into it and looks at what became of that.
pub(crate) struct Hand<'a> {
    pub(crate) program: Option<&'static dyn TalkProgram>,
    pub(crate) carried: &'a Carried,
    pub(crate) terminal: &'a Weak<AtlasSide>,
    pub(crate) size: &'a Mutex<Size>,
}

impl Hand<'_> {
    /// Whether the agent tells nothing before it works on a message, so its silence is no sign of a thing.
    fn may_be_silent(&self) -> bool {
        self.program
            .is_some_and(|program| !program.is_heard_before_a_message())
    }

    fn size(&self) -> Size {
        *self.size.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Tells the program a new size, if `new` makes one of the last it was told.
    pub(crate) fn tells_size(&self, new: impl FnOnce(Size) -> Option<Size>) {
        let mut told = self.size.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(size) = new(*told) {
            *told = size;
            // Under the lock, so that the program has the last of two that come at once.
            self.carried.change(|flow| flow.resize(size));
        }
    }

    /// Reads while nobody waits for it.
    pub(crate) fn drawn(&self) -> Drawn {
        self.drawn_by(Instant::now)
    }

    pub(in crate::talk) fn drawn_by(&self, clock: Clock) -> Drawn {
        let size = self.size();
        let mut drawn = Drawn::by(clock, self.program, self.carried.flow().history(), size);
        drawn.read(READ_WITHIN);
        drawn
    }

    fn read_on(&self, drawn: &mut Drawn) {
        let size = self.size();
        drawn.take(self.carried.flow().history(), size);
        drawn.read(READ_WITHIN);
    }

    /// Types at once, if all that the program drew was read, `is_right` finds it right there, and nothing
    /// typed before is on its way.
    fn type_where(
        &self,
        drawn: &mut Drawn,
        typed: Typed<'_>,
        is_right: impl FnOnce(&Drawn) -> Result<(), NotTyped>,
    ) -> Result<(), NotTyped> {
        let terminal = self.terminal.upgrade().ok_or(NotTyped::Gone)?;
        let size = self.size();
        self.carried.change(|flow| {
            // Their shell comes where the agent was, and would run it.
            if !is_there(flow) || terminal.has_left() {
                return Err(NotTyped::Gone);
            }
            drawn.take(flow.history(), size);
            drawn.read(CAUGHT_UP_WITHIN);
            is_right(drawn)?;
            if !flow.input().is_empty() || terminal.has_more_to_read() {
                return Err(NotTyped::LineNotFound);
            }
            match typed {
                Typed::Key(key) => {
                    let is_typed = terminal.press(flow, key);
                    is_typed.then_some(()).ok_or(NotTyped::LineNotFound)
                }
                Typed::Paste(text) => {
                    let pasted = format!("{}{text}{}", PASTE.0, PASTE.1);
                    flow.type_in(&pasted).map_err(|_| NotTyped::Gone)
                }
            }
        })
    }
}

/// The terminal while the program may draw for more rows than the page has, so that its input line and all of a
/// long message are seen. It has the size of the page again once this is dropped.
struct Taller<'a> {
    hand: &'a Hand<'a>,
    grown: Option<Grown>,
    missing_since: Option<Instant>,
}

#[derive(Clone, Copy)]
struct Grown {
    page: Size,
    told: Size,
    by: u16,
}

impl<'a> Taller<'a> {
    const fn not_yet(hand: &'a Hand<'a>) -> Self {
        Self {
            hand,
            grown: None,
            missing_since: None,
        }
    }

    /// To the usual rows at least.
    fn grows_by(&mut self, rows: u16) {
        self.hand.tells_size(|now| {
            // The page may have told another size since, which is then the one to go back to.
            let grown = self.grown.filter(|grown| grown.told == now);
            if grown.is_some_and(|grown| grown.by == rows) {
                // It was drawn before the terminal grew.
                return None;
            }
            let all = now.rows.saturating_add(rows).max(USUAL_ROWS);
            let told = Size {
                rows: all.min(most_rows(now.cols)),
                ..now
            };
            (told != now).then(|| {
                let page = grown.map_or(now, |grown| grown.page);
                self.grown = Some(Grown {
                    page,
                    told,
                    by: rows,
                });
                told
            })
        });
    }

    /// Whether the page's terminal is too low to tell from one look that no input line is there.
    fn is_low(&self) -> bool {
        self.grown.is_some() || self.hand.size().rows < USUAL_ROWS
    }

    /// To the usual rows, once it is certain that `drawn` shows no input line.
    fn grows_where_missing(&mut self, drawn: &Drawn) {
        if !drawn.lacks_the_line() {
            self.missing_since = None;
        } else if self
            .missing_since
            .get_or_insert_with(Instant::now)
            .elapsed()
            >= MISSING_FOR
        {
            self.grows_by(0);
        }
    }
}

impl Drop for Taller<'_> {
    fn drop(&mut self) {
        if let Some(Grown { page, told, .. }) = self.grown {
            self.hand.tells_size(|now| (now == told).then_some(page));
        }
    }
}

#[derive(Clone, Copy)]
enum Typed<'a> {
    /// Of one byte, which goes or does not.
    Key(&'static str),
    Paste(&'a str),
}

/// A message is being typed for as long as it is held, whatever ends that.
struct IsSending<'a>(&'a Mutex<Door>);

impl Drop for IsSending<'_> {
    fn drop(&mut self) {
        locked(self.0).typing.is_sending = false;
    }
}

fn is_there(flow: &Flow) -> bool {
    flow.life() == Life::Running && matches!(flow.agent(), Some(Agent::Running))
}

impl Door {
    /// Why nothing may be typed into it now, whatever is drawn.
    fn holds_back(&self, hand: &Hand<'_>) -> Option<NotTyped> {
        let typing = &self.typing;
        let is_stopping = typing
            .stopped_at
            .is_some_and(|at| at.elapsed() < STOPS_WITHIN);
        if self.end.is_some() || !is_there(&hand.carried.flow()) || typing.stands == Stands::Gone {
            Some(NotTyped::Gone)
        } else if typing.stands == Stands::NotHeard && !hand.may_be_silent() {
            Some(NotTyped::NotHeard)
        } else if self.may_be_asked() {
            Some(NotTyped::Asks)
        } else if typing.is_sending || is_stopping {
            Some(NotTyped::Busy)
        } else if typing
            .last_key
            .is_some_and(|at| at.elapsed() < DRAWN_WITHIN)
        {
            Some(NotTyped::JustTyped)
        } else {
            None
        }
    }

    fn may_be_asked(&self) -> bool {
        !self.waiting.is_empty() || self.typing.ask_comes
    }

    /// Why a message that stands in the input line is not entered now.
    fn keeps_from_entering(&self, hand: &Hand<'_>, keys: u64) -> Option<WhyNotEntered> {
        if self.end.is_some() || !is_there(&hand.carried.flow()) {
            Some(WhyNotEntered::Gone)
        } else if self.typing.keys != keys {
            Some(WhyNotEntered::PersonTyped)
        } else if !self.waiting.is_empty() {
            Some(WhyNotEntered::Asks)
        } else {
            None
        }
    }
}

const fn empty_line(look: &Look) -> Result<(), NotTyped> {
    match look {
        Look::EmptyLine => Ok(()),
        Look::Words(_) | Look::PartOfWords { .. } => Err(NotTyped::HalfTyped),
        Look::Menu => Err(NotTyped::MenuStands),
        Look::NotFound => Err(NotTyped::LineNotFound),
    }
}

const fn why_not_there(look: &Look) -> WhyNotEntered {
    match look {
        Look::EmptyLine | Look::Words(_) | Look::PartOfWords { .. } => WhyNotEntered::NotThere,
        Look::Menu => WhyNotEntered::MenuStands,
        Look::NotFound => WhyNotEntered::LineNotFound,
    }
}

impl HookDoor {
    /// `types` hands `text` of the page's terminal to the program: in the same order as what Atlas types
    /// itself, and never between its last look and its Return. A key that may answer a question about a call waits a
    /// moment for what stands to be looked at, and what is typed after it waits with it.
    pub(crate) fn passes<T>(&self, text: &str, types: impl FnOnce() -> T) -> T {
        let _in_turn = self.passing.lock().unwrap_or_else(PoisonError::into_inner);
        let is_of_the_person = is_of_the_person(text);
        if is_of_the_person {
            self.leave_to_the_terminal();
        }
        let mut door = locked(&self.door);
        if is_of_the_person || is_a_move(text) {
            door.typing.keys += 1;
            door.typing.last_key = Some(Instant::now());
            door.typing.answered_at = None;
            door.news.has_typed = true;
            self.shared.wake();
        }
        let may_answer = is_of_the_person && text != ESCAPE && text != TAB;
        if let Some(keeper) = door.keeper.clone().filter(|_| may_answer) {
            // Whoever hears the hooks goes through the same door.
            drop(door);
            keeper.may_be_answered(text.contains(RETURN));
            door = locked(&self.door);
            door.typing.last_key = Some(Instant::now());
        }
        types()
    }

    /// Types `message` into the input line and enters it where Atlas is to, or says why not. Waits up to [`SEEN_WITHIN`] for
    /// the program to draw it. `watch` looks at the line later, where the words were left in it.
    pub(crate) fn send(
        &self,
        message: &OwnMessage,
        hand: &Hand<'_>,
        watch: LineWatch,
    ) -> Result<Sent, NotTyped> {
        if locked(&self.door).typing.given.holds(message.id) {
            return Ok(Sent::Known);
        }
        if message.entered_by == EnteredBy::ThePerson {
            return self.type_and_enter(message, hand, watch);
        }
        if self.needs_new_start(message, hand)? {
            return Ok(Sent::NeedsNewStart);
        }
        if !self.gives(message) {
            return Ok(self.nothing_holds(message));
        }
        let sent = self.type_and_enter(message, hand, watch);
        if let Err(_) | Ok(Sent::NotEntered(_)) = &sent {
            let mut door = locked(&self.door);
            if sent.is_err() {
                door.limits.take_back(message.id);
            } else {
                door.limits.is_left_standing(message.id);
            }
            let _ = door.mark_limits(&self.folder);
        }
        sent
    }

    /// Whether only another start of the program holds its limit. Whatever that start would cut off or take
    /// away, as a turn, a question or words in the input line, is said first.
    fn needs_new_start(&self, message: &OwnMessage, hand: &Hand<'_>) -> Result<bool, NotTyped> {
        {
            let door = locked(&self.door);
            if !self.is_judged || door.limits.can_hold(message.limit) {
                return Ok(false);
            }
            if let Some(why) = door.holds_back(hand) {
                return Err(why);
            }
            if door.typing.running.is_some() {
                return Err(NotTyped::OtherLimitInTurn);
            }
        }
        empty_line(&hand.drawn().look()).map(|()| true)
    }

    /// Before a letter of it is typed, its limit holds. Says no where nothing would hold it.
    fn gives(&self, message: &OwnMessage) -> bool {
        if !self.is_judged {
            return message.limit == TurnLimit::Follows;
        }
        let mut door = locked(&self.door);
        if !door.limits.can_hold(message.limit) {
            return false;
        }
        door.limits.give(message);
        let holds = door.mark_limits(&self.folder).is_ok();
        if !holds {
            door.limits.take_back(message.id);
        }
        holds
    }

    fn nothing_holds(&self, message: &OwnMessage) -> Sent {
        let why = WhyNotEntered::NothingHolds;
        self.is_sent_later(message);
        self.is_not_sent(message, why);
        Sent::NotEntered(why)
    }

    /// The person sees it from now on, and it goes in once the agent can take it.
    pub(crate) fn is_sent_later(&self, message: &OwnMessage) {
        let text = message.text.clone();
        self.tell(&mut locked(&self.door), message, Sending::Types { text });
    }

    /// It stood in the call of the program, which ran it as that began.
    pub(crate) fn ran_with_its_call(&self, message: &OwnMessage) {
        self.tell(&mut locked(&self.door), message, Sending::CommandEntered);
    }

    /// Nothing of it was typed.
    pub(crate) fn is_not_sent(&self, message: &OwnMessage, why: WhyNotEntered) {
        let mut door = locked(&self.door);
        door.typing.given.add(message.id);
        self.tell(&mut door, message, Sending::NotEntered { why });
    }

    pub(crate) fn runs_as(&self, agent: ProcessKey) {
        let judge = locked(&self.door).turns.judge();
        if let Some(judge) = judge {
            judge.runs_as(agent);
        }
    }

    pub(crate) fn is_heard_within(&self) -> Duration {
        self.program.is_heard_within()
    }

    pub(crate) fn is_heard_before_a_message(&self) -> bool {
        self.program.is_heard_before_a_message()
    }

    /// Whether a report of the agent was told by now.
    pub(crate) fn is_heard(&self) -> bool {
        locked(&self.door).typing.stands != Stands::NotHeard
    }

    /// Whether a turn of this run was heard of.
    pub(crate) fn has_worked(&self) -> bool {
        locked(&self.door).typing.turns == Turns::Heard
    }

    pub(crate) fn has_ended(&self) -> bool {
        locked(&self.door).end.is_some()
    }

    /// Its input line stands there, and no hook told a thing.
    pub(crate) fn tells_nothing(&self) {
        self.tells_of_the_start(Told::Nothing);
    }

    /// Its input line stands there, and its program tells nothing before it works on a message.
    pub(crate) fn stands_at_its_line(&self) {
        self.tells_of_the_start(Told::AtItsLine);
    }

    pub(crate) fn asks_first(&self, asks: Option<FirstQuestion>) {
        self.tells_of_the_start(Told::AsksFirst(asks));
    }

    fn tells_of_the_start(&self, told: Told) {
        let now = SaidAt::from(SystemTime::now());
        locked(&self.door).news.told.push((now, told));
        self.shared.wake();
    }

    fn type_and_enter(
        &self,
        message: &OwnMessage,
        hand: &Hand<'_>,
        watch: LineWatch,
    ) -> Result<Sent, NotTyped> {
        let mut drawn = hand.drawn();
        let mut taller = Taller::not_yet(hand);
        let typed = message.typed();
        let mut listed = 0;
        let is_free = |drawn: &Drawn| {
            empty_line(&drawn.look())?;
            listed = drawn.listed().unwrap_or_default();
            let takes_it = drawn.takes_pastes();
            takes_it.then_some(()).ok_or(NotTyped::LineNotFound)
        };
        let may_type = |door: &Door| {
            if door.typing.given.holds(message.id) {
                return Err(NotTyped::Busy);
            }
            door.holds_back(hand).map_or(Ok(()), Err)
        };
        let paste = Typed::Paste(&typed);
        let keys = {
            let door = match self.type_once_read(&mut taller, &mut drawn, paste, may_type, is_free)
            {
                Err(_) if locked(&self.door).typing.given.holds(message.id) => {
                    return Ok(Sent::Known);
                }
                door => door,
            };
            let mut door = door?;
            door.typing.given.add(message.id);
            if message.entered_by == EnteredBy::ThePerson {
                door.typing.last_key = Some(Instant::now());
                door.news.line_watch = Some(watch);
                let text = message.text.clone();
                self.tell(&mut door, message, Sending::Types { text });
                let why = WhyNotEntered::LeftToThePerson;
                self.tell(&mut door, message, Sending::NotEntered { why });
                return Ok(Sent::TypedOnly);
            }
            if message.is_for_the_shell() {
                door.typing.last_key = Some(Instant::now());
                return Ok(Sent::TypedOnly);
            }
            door.typing.is_sending = true;
            let text = message.text.clone();
            self.tell(&mut door, message, Sending::Types { text });
            door.typing.keys
        };
        let sending = IsSending(&self.door);
        let sent = self.enter(message, &mut taller, &mut drawn, keys, listed);
        drop(sending);
        let mut door = locked(&self.door);
        Ok(match sent {
            Ok(()) if message.is_a_command() => Sent::CommandEntered,
            Ok(()) => Sent::Entered,
            Err(why) => {
                door.news.line_watch = Some(watch);
                self.tell(&mut door, message, Sending::NotEntered { why });
                Sent::NotEntered(why)
            }
        })
    }

    /// A program may go on drawing, as beside a turn that runs, so what is not found is looked for again for
    /// a while. So is a line in a low terminal, where the sign of one that is cut off looks like that of a menu,
    /// and one that still shows the message before.
    fn type_once_read(
        &self,
        taller: &mut Taller<'_>,
        drawn: &mut Drawn,
        typed: Typed<'_>,
        may_type: impl Fn(&Door) -> Result<(), NotTyped>,
        mut is_right: impl FnMut(&Drawn) -> Result<(), NotTyped>,
    ) -> Result<MutexGuard<'_, Door>, NotTyped> {
        let hand = taller.hand;
        let mut until = Instant::now() + DRAWN_WITHIN;
        loop {
            let door = locked(&self.door);
            may_type(&door)?;
            let typed = hand.type_where(drawn, typed, &mut is_right);
            let is_unseen = match typed {
                Err(NotTyped::HalfTyped) if door.typing.may_show_what_was_entered() => {
                    until = Instant::now() + DRAWN_WITHIN;
                    true
                }
                Err(NotTyped::LineNotFound) => true,
                Err(NotTyped::MenuStands) => taller.is_low(),
                _ => false,
            };
            if !is_unseen || Instant::now() >= until {
                return typed.map(|()| door);
            }
            taller.grows_where_missing(drawn);
            drop(door);
            thread::sleep(LOOK_GAP);
            hand.read_on(drawn);
        }
    }

    /// `listed`: how many rows below the line looked like a list before the message was typed.
    fn enter(
        &self,
        message: &OwnMessage,
        taller: &mut Taller<'_>,
        drawn: &mut Drawn,
        keys: u64,
        listed: usize,
    ) -> Result<(), WhyNotEntered> {
        let hand = taller.hand;
        let until = Instant::now() + SEEN_WITHIN;
        let mut stands_since = None;
        loop {
            thread::sleep(LOOK_GAP);
            hand.read_on(drawn);
            let mut door = locked(&self.door);
            door.keeps_from_entering(hand, keys).map_or(Ok(()), Err)?;
            let may_be_asked = door.may_be_asked();
            let entered = hand.type_where(drawn, Typed::Key(RETURN), |drawn| {
                let stands = matches!(drawn.look(), Look::Words(words) if reads_as(self.program, &words, &message.as_drawn()))
                    && drawn.listed().is_some_and(|now| now <= listed);
                if !stands {
                    stands_since = None;
                    return Err(NotTyped::LineNotFound);
                }
                let since: Instant = *stands_since.get_or_insert_with(Instant::now);
                if may_be_asked || since.elapsed() < STANDS_FOR {
                    return Err(NotTyped::Asks);
                }
                Ok(())
            });
            if entered.is_ok() {
                door.touch();
                door.typing.entered = Some((Instant::now(), keys));
                let became = if message.is_a_command() {
                    Sending::CommandEntered
                } else {
                    Sending::Entered
                };
                self.tell(&mut door, message, became);
                return Ok(());
            }
            if let Look::PartOfWords { lacks_rows } = drawn.look() {
                taller.grows_by(lacks_rows);
            }
            taller.grows_where_missing(drawn);
            if Instant::now() >= until {
                let is_listed = drawn.listed().is_some_and(|now| now > listed);
                return Err(match drawn.look() {
                    look if look.is_the_line() && is_listed => WhyNotEntered::MenuStands,
                    look => why_not_there(&look),
                });
            }
        }
    }

    fn tell(&self, door: &mut Door, message: &OwnMessage, became: Sending) {
        let of = ItemKey::new(message.id.to_string());
        door.news.sending.push((of, became));
        self.shared.wake();
    }

    /// Waits while the menu of a question that was answered from here still stands, and is over at once with any
    /// other. Whether the turn still runs after that.
    fn outlasts_an_answer(&self, hand: &Hand<'_>, drawn: &mut Drawn) -> bool {
        while matches!(drawn.look(), Look::Menu) {
            {
                let door = locked(&self.door);
                let goes_yet = door
                    .typing
                    .answered_at
                    .is_some_and(|at| at.elapsed() < ANSWERED_GOES_WITHIN);
                if !goes_yet || door.may_be_asked() {
                    return true;
                }
                if door.typing.stands == Stands::Rests {
                    return false;
                }
            }
            thread::sleep(LOOK_GAP);
            hand.read_on(drawn);
        }
        true
    }

    /// Has the running turn end. A question or a menu would take the Escape, so it is pressed only where the
    /// input line is seen. The person's own Escape in the terminal always works. Whoever judges hears that the
    /// turn is over before all that, and also where nothing can be pressed.
    pub(crate) fn stop(&self, hand: &Hand<'_>) -> Result<(), NotTyped> {
        locked(&self.door).turns.is_over();
        let pressed_in = locked(&self.door).typing.running.clone();
        let mut drawn = hand.drawn();
        let mut taller = Taller::not_yet(hand);
        if pressed_in.is_some() && !self.outlasts_an_answer(hand, &mut drawn) {
            return Ok(());
        }
        let may_stop = |door: &Door| match door.holds_back(hand) {
            None | Some(NotTyped::JustTyped)
                if door.typing.stands == Stands::Works && door.typing.running != pressed_in =>
            {
                Err(NotTyped::Busy)
            }
            // An Escape ends the turn whatever was typed.
            None | Some(NotTyped::JustTyped) if door.typing.stands == Stands::Works => Ok(()),
            None | Some(NotTyped::JustTyped) => Err(NotTyped::NotWorking),
            Some(why) => Err(why),
        };
        let is_seen = |drawn: &Drawn| match drawn.look() {
            Look::Menu => Err(NotTyped::MenuStands),
            look if look.is_the_line() && drawn.escape() == Escape::StopsTheTurn => Ok(()),
            _ => Err(NotTyped::LineNotFound),
        };
        let escape = Typed::Key(ESCAPE);
        let door = match self.type_once_read(&mut taller, &mut drawn, escape, may_stop, is_seen) {
            Err(NotTyped::LineNotFound) if locked(&self.door).typing.may_ask => {
                return Err(NotTyped::Asks);
            }
            door => door,
        };
        let mut door = door?;
        door.touch();
        door.typing.stopped_at = Some(Instant::now());
        door.news.is_stopped = true;
        self.shared.wake();
        Ok(())
    }
}

impl Listening {
    pub(super) fn hear_what_was_typed(
        &mut self,
        now: SaidAt,
        sending: Vec<(ItemKey, Sending)>,
        is_stopped: bool,
    ) {
        for (of, became) in sending {
            self.runner.sending(now, of, became);
        }
        if is_stopped {
            self.runner.stop_asked(now);
        }
    }

    /// A look costs as much as all that is held of the terminal's output, so one is made only after a key
    /// of the person's, and only while words of Atlas are left in the line.
    pub(super) fn watch_the_line(
        &mut self,
        now: SaidAt,
        watch: Option<LineWatch>,
        has_typed: bool,
    ) {
        if watch.is_some() {
            self.line_watch = watch;
        }
        if !self.runner.leaves_words_standing() {
            (self.line_watch, self.looks_at_line) = (None, None);
            return;
        }
        let clock = Instant::now();
        if has_typed {
            self.looks_at_line = Some(clock + TOLD_WITHIN);
        } else if self.looks_at_line.take_if(|at| *at <= clock).is_some()
            && self.line_watch.as_ref().is_some_and(|is_clear| is_clear())
        {
            self.runner.line_is_clear(now);
            let mut door = locked(&self.door);
            door.limits.line_is_clear();
            let _ = door.mark_limits(&self.folder);
        }
    }

    pub(super) fn tell_how_it_stands(&self) {
        let is_ask = |way: Option<Way>| way.is_none_or(|way| way == Way::Asks);
        let mut coming = self.coming.iter();
        let ask_comes = coming.any(|one| is_ask(one.head.map(|head| head.way)))
            || self
                .held
                .iter()
                .any(|held| matches!(held.what, Come::Ask(..)));
        let (stands, may_ask) = (self.runner.stands(), self.runner.may_ask());
        let typing = &mut locked(&self.door).typing;
        if stands != Stands::Works {
            typing.stopped_at = None;
        }
        (typing.stands, typing.may_ask, typing.ask_comes) = (stands, may_ask, ask_comes);
        if stands == Stands::Works {
            typing.turns = Turns::Heard;
        }
        if typing.running.as_ref() != self.runner.running() {
            typing.running = self.runner.running().cloned();
        }
    }
}

#[cfg(test)]
#[cfg(unix)]
mod tests {
    use std::fs;
    use std::path::Path;
    use std::sync::Arc;

    use super::*;
    use crate::agent_marks::AgentMarks;
    use crate::pseudo_terminal::{Start, start};
    use crate::talk::desk::limits::Limits;
    use crate::talk::desk::turns_told::TurnsTold;

    #[test]
    fn a_fault_while_a_message_is_typed_locks_no_later_one_out() {
        let door = Mutex::new(Door::with(Limits::default(), TurnsTold::to(None, None)));
        locked(&door).typing.is_sending = true;
        let ended = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _sending = IsSending(&door);
            panic!("planted")
        }));
        assert!(ended.is_err());
        assert!(!locked(&door).typing.is_sending);
    }

    #[test]
    fn no_return_goes_out_while_something_is_drawn_that_nobody_read() {
        let folder = tempfile::tempdir().unwrap();
        let line = "stty raw -echo; echo menu; : > drawn; head -c 1 > pressed";
        let mut started = start(Start {
            program: Path::new("/bin/bash"),
            called: "bash".into(),
            arguments: ["-c", line].map(AsRef::as_ref).into(),
            environment: vec![("PATH", "/usr/bin:/bin".into())],
            folder: folder.path(),
            size: Size { cols: 80, rows: 24 },
        })
        .unwrap();
        let limit = Instant::now() + Duration::from_secs(20);
        while !folder.path().join("drawn").exists() {
            assert!(Instant::now() < limit, "nothing was drawn");
            thread::sleep(Duration::from_millis(5));
        }
        let (carried, _listener) = Carried::new(Some(AgentMarks::new())).unwrap();
        carried.flow().agent_stands(Agent::Running);
        let side = Arc::new(started.atlas_side);
        let hand = Hand {
            program: None,
            carried: &carried,
            terminal: &Arc::downgrade(&side),
            size: &Mutex::new(Size { cols: 80, rows: 24 }),
        };
        let mut drawn = hand.drawn();
        let mut presses = |is_right: Result<(), NotTyped>| {
            hand.type_where(&mut drawn, Typed::Key(RETURN), |_| is_right)
        };
        let unread = Err(NotTyped::LineNotFound);
        assert_eq!(presses(Ok(())), unread);
        std::io::Read::read(&mut &side.file, &mut [0; 64]).unwrap();
        assert_eq!(
            presses(Err(NotTyped::MenuStands)),
            Err(NotTyped::MenuStands)
        );
        carried.flow().type_in("typed before").unwrap();
        assert_eq!(presses(Ok(())), unread);
        let pasted = hand.type_where(&mut hand.drawn(), Typed::Paste("b"), |_| Ok(()));
        assert_eq!(pasted, unread);
        carried.flow().forget_input();
        assert_eq!(presses(Ok(())), Ok(()));
        started.program.wait().unwrap();
        assert_eq!(fs::read(folder.path().join("pressed")).unwrap(), b"\r");
    }
}
