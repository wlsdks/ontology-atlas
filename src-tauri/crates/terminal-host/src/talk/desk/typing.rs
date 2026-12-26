//! What Atlas itself types into the input line of Claude Code, and nothing else of Atlas does: a message in
//! a paste, the Return behind it, and the Escape that stops a turn.
//!
//! A Return at the wrong place chooses something, as in a menu or at the question whether to trust the
//! folder. So it is pressed only where the message is seen to stand in the input line, whole and alone. The
//! last look and the Return are made while nothing more can be read of the program and nothing typed:
//! only what the program had not written by then can come between.

use std::io::Write as _;
use std::sync::{Mutex, PoisonError, Weak};
use std::thread;
use std::time::{Duration, Instant};

use agent_talk::{ItemKey, SaidAt, Sending, WhyNotEntered};
use rustix::event::{PollFd, PollFlags, Timespec, poll};

use super::{Come, Door, HookDoor, Listening, Stands, Way, locked};
use crate::carrier::Carried;
use crate::control_sequences::{is_a_move, is_of_the_person};
use crate::flow::{Flow, Life};
use crate::pseudo_terminal::AtlasSide;
use crate::sending::{Given, NotTyped, OwnMessage, Sent};
use crate::talk::drawn_line::{Drawn, Look, reads_as};
use crate::{Agent, Size};

/// A message that is not seen in the input line by then is not entered.
const SEEN_WITHIN: Duration = Duration::from_secs(2);
/// It stands there for so long before Return, so a question that comes up just then is drawn first.
const STANDS_FOR: Duration = Duration::from_millis(50);
const LOOK_GAP: Duration = Duration::from_millis(10);
/// What a key of the person's did is drawn by then.
const DRAWN_WITHIN: Duration = Duration::from_millis(500);
/// The words of Atlas that were left in the line are looked for so long after a key, as one that entered
/// them is told by the agent first.
const TOLD_WITHIN: Duration = Duration::from_millis(1500);
/// A second Escape waits so long for the first: two at once open another menu.
const STOPS_WITHIN: Duration = Duration::from_secs(3);

const PASTE: (&str, &str) = ("\x1b[200~", "\x1b[201~");
const ESCAPE: &str = "\x1b";

/// Whether the input line is seen to hold nothing.
pub(crate) type LineWatch = Box<dyn Fn() -> bool + Send>;

/// What whoever types from Atlas has to know of one terminal.
#[derive(Default)]
pub(super) struct Typing {
    /// How many keys the person pressed in the terminal, and when the last.
    keys: u64,
    last_key: Option<Instant>,
    stands: Stands,
    /// A question may stand on the terminal that waits for nobody here.
    may_ask: bool,
    /// The report of a question is on its way, or one that may be.
    ask_comes: bool,
    given: Given,
    is_sending: bool,
    stopped_at: Option<Instant>,
}

/// One terminal, for whoever types into it and looks at what became of that.
pub(crate) struct Hand<'a> {
    pub(crate) carried: &'a Carried,
    pub(crate) terminal: &'a Weak<AtlasSide>,
    pub(crate) size: &'a Mutex<Size>,
}

impl Hand<'_> {
    fn size(&self) -> Size {
        *self.size.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(crate) fn drawn(&self) -> Drawn {
        let size = self.size();
        Drawn::of(self.carried.flow().history(), size)
    }

    fn type_in(&self, text: &str) -> Result<(), NotTyped> {
        let typed = self.carried.change(|flow| flow.type_in(text));
        typed.map_err(|_| NotTyped::Gone)
    }

    /// Presses Return at once, if all that the program drew was read, `is_right` finds it right there, and
    /// nothing typed before is on its way.
    fn enter_where(&self, drawn: &mut Drawn, is_right: impl FnOnce(&Drawn) -> bool) -> Pressed {
        let Some(terminal) = self.terminal.upgrade() else {
            return Pressed::No;
        };
        let size = self.size();
        let flow = self.carried.flow();
        drawn.catch_up(flow.history(), size);
        if !is_right(drawn) || !flow.input().is_empty() || has_more_to_read(&terminal) {
            return Pressed::No;
        }
        match (&terminal.file).write(b"\r") {
            Ok(1) => Pressed::Yes,
            _ => Pressed::No,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Pressed {
    Yes,
    No,
}

fn has_more_to_read(side: &AtlasSide) -> bool {
    let mut looks = [PollFd::new(&side.file, PollFlags::IN)];
    // What cannot be told counts as more.
    poll(&mut looks, Some(&Timespec::default())) != Ok(0)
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
        } else if typing.stands == Stands::NotHeard {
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
        Look::Words(_) => Err(NotTyped::HalfTyped),
        Look::Menu => Err(NotTyped::MenuStands),
        Look::NotFound => Err(NotTyped::LineNotFound),
    }
}

const fn why_not_there(look: &Look) -> WhyNotEntered {
    match look {
        Look::EmptyLine | Look::Words(_) => WhyNotEntered::NotThere,
        Look::Menu => WhyNotEntered::MenuStands,
        Look::NotFound => WhyNotEntered::LineNotFound,
    }
}

impl HookDoor {
    /// `types` hands `text` of the page's terminal to the program: in the same order as what Atlas types
    /// itself, and never between its last look and its Return.
    pub(crate) fn passes<T>(&self, text: &str, types: impl FnOnce() -> T) -> T {
        let is_of_the_person = is_of_the_person(text);
        if is_of_the_person {
            self.leave_to_the_terminal();
        }
        let mut door = locked(&self.door);
        if is_of_the_person || is_a_move(text) {
            door.typing.keys += 1;
            door.typing.last_key = Some(Instant::now());
            door.news.has_typed = true;
            self.shared.wake();
        }
        types()
    }

    /// Types `message` into the input line and enters it, or says why not. Waits up to [`SEEN_WITHIN`] for
    /// the program to draw it. `watch` looks at the line later, where the words were left in it.
    pub(crate) fn send(
        &self,
        message: &OwnMessage,
        hand: &Hand<'_>,
        watch: LineWatch,
    ) -> Result<Sent, NotTyped> {
        let mut drawn = hand.drawn();
        let keys = {
            let mut door = locked(&self.door);
            if door.typing.given.holds(message.id) {
                return Ok(Sent::Known);
            }
            door.holds_back(hand).map_or(Ok(()), Err)?;
            let size = hand.size();
            drawn.catch_up(hand.carried.flow().history(), size);
            empty_line(&drawn.look())?;
            if !drawn.takes_pastes() {
                return Err(NotTyped::LineNotFound);
            }
            let text = message.text.replace('\n', "\r");
            hand.type_in(&format!("{}{text}{}", PASTE.0, PASTE.1))?;
            door.typing.given.add(message.id);
            if message.is_a_command() {
                door.typing.last_key = Some(Instant::now());
                return Ok(Sent::TypedOnly);
            }
            door.typing.is_sending = true;
            let text = message.text.clone();
            self.tell(&mut door, message, Sending::Types { text });
            door.typing.keys
        };
        let sent = self.enter(message, hand, &mut drawn, keys);
        let mut door = locked(&self.door);
        door.typing.is_sending = false;
        Ok(match sent {
            Ok(()) => Sent::Entered,
            Err(why) => {
                door.news.line_watch = Some(watch);
                self.tell(&mut door, message, Sending::NotEntered { why });
                Sent::NotEntered(why)
            }
        })
    }

    fn enter(
        &self,
        message: &OwnMessage,
        hand: &Hand<'_>,
        drawn: &mut Drawn,
        keys: u64,
    ) -> Result<(), WhyNotEntered> {
        let until = Instant::now() + SEEN_WITHIN;
        let mut stands_since = None;
        loop {
            thread::sleep(LOOK_GAP);
            let mut door = locked(&self.door);
            door.keeps_from_entering(hand, keys).map_or(Ok(()), Err)?;
            let may_be_asked = door.may_be_asked();
            let pressed = hand.enter_where(drawn, |drawn| {
                let stands =
                    matches!(drawn.look(), Look::Words(words) if reads_as(&words, &message.text));
                if !stands {
                    stands_since = None;
                    return false;
                }
                let since: Instant = *stands_since.get_or_insert_with(Instant::now);
                !may_be_asked && since.elapsed() >= STANDS_FOR
            });
            if pressed == Pressed::Yes {
                door.touch();
                self.tell(&mut door, message, Sending::Entered);
                return Ok(());
            }
            if Instant::now() >= until {
                return Err(why_not_there(&drawn.look()));
            }
        }
    }

    fn tell(&self, door: &mut Door, message: &OwnMessage, became: Sending) {
        let of = ItemKey::new(message.id.to_string());
        door.news.sending.push((of, became));
        self.shared.wake();
    }

    /// Has the running turn end. A question or a menu would take the Escape, so it is not pressed there.
    pub(crate) fn stop(&self, hand: &Hand<'_>) -> Result<(), NotTyped> {
        let mut drawn = hand.drawn();
        let mut door = locked(&self.door);
        match door.holds_back(hand) {
            // An Escape ends the turn whatever was typed.
            None | Some(NotTyped::JustTyped) => {}
            Some(why) => return Err(why),
        }
        if door.typing.stands != Stands::Works {
            return Err(NotTyped::NotWorking);
        }
        let size = hand.size();
        drawn.catch_up(hand.carried.flow().history(), size);
        match drawn.look() {
            Look::Menu => return Err(NotTyped::MenuStands),
            Look::NotFound if door.typing.may_ask => return Err(NotTyped::Asks),
            Look::NotFound | Look::EmptyLine | Look::Words(_) => {}
        }
        hand.type_in(ESCAPE)?;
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
    }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::Path;
    use std::sync::Arc;

    use super::*;
    use crate::pseudo_terminal::{Start, start};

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
        let (carried, _listener) = Carried::new(None).unwrap();
        let side = Arc::new(started.atlas_side);
        let hand = Hand {
            carried: &carried,
            terminal: &Arc::downgrade(&side),
            size: &Mutex::new(Size { cols: 80, rows: 24 }),
        };
        let mut drawn = hand.drawn();
        assert_eq!(hand.enter_where(&mut drawn, |_| true), Pressed::No);
        std::io::Read::read(&mut &side.file, &mut [0; 64]).unwrap();
        assert_eq!(hand.enter_where(&mut drawn, |_| false), Pressed::No);
        carried.flow().type_in("typed before").unwrap();
        assert_eq!(hand.enter_where(&mut drawn, |_| true), Pressed::No);
        carried.flow().forget_input();
        assert_eq!(hand.enter_where(&mut drawn, |_| true), Pressed::Yes);
        started.program.wait().unwrap();
        assert_eq!(fs::read(folder.path().join("pressed")).unwrap(), b"\r");
    }
}
