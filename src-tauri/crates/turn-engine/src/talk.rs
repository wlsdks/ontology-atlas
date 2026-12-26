//! SPIKE. The one owner of what a conversation shows, whatever runs its agent. It folds [`Said`] and
//! hands out [`Order`]s; it reads no pipe, no file and no clock.

pub mod from_protocol;
pub mod said;
pub mod terminal;

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::time::{Duration, Instant};

pub use said::*;

use crate::conversation::{CallPatch, CallRow, CallState, Remark};

/// A message that was not said back by then goes back to the box.
const SAID_BACK_BY: Duration = Duration::from_secs(3);
/// The last words of a turn are told a moment after its end.
const LAST_WORDS_BY: Duration = Duration::from_secs(2);
const STOP_BY: Duration = Duration::from_secs(5);
/// Past it a program that works is shown as not heard, never as working.
const HEARD_WITHIN: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, PartialEq)]
pub struct Line {
    pub of: ItemKey,
    pub body: Body,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Body {
    Person {
        text: String,
        to: Delivery,
    },
    Words {
        voice: Voice,
        text: String,
        is: Heard,
    },
    Call(Box<CallRow>),
    Remark(Remark),
    /// Something happened here, or may have, and was not heard.
    NotHeard,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Heard {
    Growing,
    Whole,
    /// A part of it never came.
    WithAHole,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Standing {
    NotOpen,
    Rests(Option<Ended>),
    Works,
    WaitsForPerson,
    WaitsElsewhere,
    /// It worked when it was last heard. What it does now is not known.
    NotHeard,
    Gone(GoneBy),
}

#[derive(Debug, Clone, PartialEq)]
pub enum Shown {
    Line { at: usize, line: Line },
    Joined { at: usize, text: String },
    Call { at: usize, now: Box<CallPatch> },
    Reads { at: usize, text: String, is: Heard },
    To { at: usize, to: Delivery },
    Gone { at: usize },
    Before { to: usize, lines: Vec<Line> },
    Card { ask: ItemKey, what: Wanted },
    CardOver { ask: ItemKey, how: AskEnd },
    Stands(Standing),
}

/// What a page draws: a fold of [`Shown`].
#[derive(Debug, Clone, PartialEq)]
pub struct Page {
    pub lines: Vec<Line>,
    pub cards: Vec<(ItemKey, Wanted)>,
    pub stands: Standing,
}

impl Default for Page {
    fn default() -> Self {
        Self {
            lines: Vec::new(),
            cards: Vec::new(),
            stands: Standing::NotOpen,
        }
    }
}

impl Page {
    pub fn take(&mut self, shown: &Shown) {
        match shown {
            Shown::Line { at, line } => self.lines.insert(*at, line.clone()),
            Shown::Joined { at, text } => {
                if let Some(Body::Words { text: said, .. }) = self.body(*at) {
                    said.push_str(text);
                }
            }
            Shown::Call { at, now } => {
                if let Some(Body::Call(call)) = self.body(*at) {
                    call.take(now);
                }
            }
            Shown::Reads { at, text, is: how } => {
                if let Some(Body::Words { text: said, is, .. }) = self.body(*at) {
                    said.clone_from(text);
                    *is = *how;
                }
            }
            Shown::To { at, to: now } => {
                if let Some(Body::Person { to, .. }) = self.body(*at) {
                    *to = *now;
                }
            }
            Shown::Gone { at } => drop(self.lines.remove(*at)),
            Shown::Before { to, lines } => drop(self.lines.splice(..*to, lines.iter().cloned())),
            Shown::Card { ask, what } => self.cards.push((ask.clone(), what.clone())),
            Shown::CardOver { ask, .. } => self.cards.retain(|(open, _)| open != ask),
            Shown::Stands(stands) => self.stands = *stands,
        }
    }

    fn body(&mut self, at: usize) -> Option<&mut Body> {
        self.lines.get_mut(at).map(|line| &mut line.body)
    }
}

/// What an answer found.
#[derive(Debug, PartialEq, Eq)]
pub enum Answered {
    Handed,
    /// Somebody was quicker, or it was never asked.
    NotWaiting,
    /// Its line could not be written, so nothing was allowed. The question goes on where it stands.
    NotNoted,
}

#[derive(Debug)]
struct Message {
    next: u32,
    last: Option<u32>,
    early: BTreeMap<u32, String>,
}

#[derive(Debug, Clone)]
struct OpenTurn {
    key: Turn,
    from: usize,
}

/// A turn whose end came before its last words. Another may be open beside it.
#[derive(Debug)]
struct Ending {
    turn: OpenTurn,
    /// Its lines end here, and a late one goes in here.
    to: usize,
    how: Ended,
    reads: String,
    runs_on: RunsOn,
    until: Instant,
}

/// The one owner of a conversation.
#[derive(Debug)]
pub struct Talk {
    can: Can,
    page: Page,
    at: HashMap<ItemKey, usize>,
    messages: HashMap<ItemKey, Message>,
    rights: Vec<RightToAnswer>,
    /// A question that is over stays over, whoever says it again.
    over: HashSet<ItemKey>,
    ended_turns: HashSet<ItemKey>,
    turn: Option<OpenTurn>,
    elsewhere: bool,
    ending: Option<Ending>,
    last_end: Option<Ended>,
    heard: Option<Instant>,
    is_unheard: bool,
    gone: Option<GoneBy>,
    is_open: bool,
    handed: VecDeque<(ItemKey, Instant)>,
    sent: u32,
    stop_by: Option<Instant>,
    shown: VecDeque<Shown>,
    orders: VecDeque<Order>,
    /// Each leave that was given, with the call it let go where one stood open for the same.
    allowed: Vec<(ItemKey, Option<ItemKey>)>,
    became: VecDeque<(ItemKey, CallState)>,
}

impl Talk {
    pub fn new(can: Can) -> Self {
        Self {
            can,
            page: Page::default(),
            at: HashMap::new(),
            messages: HashMap::new(),
            rights: Vec::new(),
            over: HashSet::new(),
            ended_turns: HashSet::new(),
            turn: None,
            elsewhere: false,
            ending: None,
            last_end: None,
            heard: None,
            is_unheard: false,
            gone: None,
            is_open: false,
            handed: VecDeque::new(),
            sent: 0,
            stop_by: None,
            shown: VecDeque::new(),
            orders: VecDeque::new(),
            allowed: Vec::new(),
            became: VecDeque::new(),
        }
    }

    /// What someone who attaches now is given; every [`Shown`] after it goes on from there.
    pub const fn page(&self) -> &Page {
        &self.page
    }

    pub fn next_shown(&mut self) -> Option<Shown> {
        self.shown.pop_front()
    }

    pub fn next_order(&mut self) -> Option<Order> {
        self.orders.pop_front()
    }

    /// What a leave came to, for the record beside its own line. No page has to be there.
    pub fn next_outcome(&mut self) -> Option<(ItemKey, CallState)> {
        self.became.pop_front()
    }

    // ---- what the person does

    /// `None` where it is not taken: blank, gone, or this runner takes no second one.
    pub fn send(&mut self, text: &str, now: Instant) -> Option<ItemKey> {
        let is_busy = self.turn.is_some() && self.can.second_message == SecondMessage::IsRefused;
        if text.trim().is_empty() || self.gone.is_some() || !self.is_open || is_busy {
            return None;
        }
        self.sent += 1;
        let of = ItemKey::new(format!("sent-{}", self.sent));
        self.person(of.clone(), text.to_string(), Delivery::Handed);
        self.handed.push_back((of.clone(), now + SAID_BACK_BY));
        self.orders.push_back(Order::Send {
            of: of.clone(),
            text: text.to_string(),
        });
        self.stand();
        Some(of)
    }

    pub fn answer(&mut self, ask: &ItemKey, answer: Answer, book: &mut dyn NoteBook) -> Answered {
        let Some(at) = self.rights.iter().position(|right| right.ask() == ask) else {
            return Answered::NotWaiting;
        };
        // First on the disk, then in the agent's hands: between the two a crash leaves "allowed, outcome
        // unknown", and never a write nobody knows of.
        let Ok(noted) = noted(book, ask, &answer) else {
            return Answered::NotNoted;
        };
        let right = self.rights.remove(at);
        if !matches!(answer, Answer::Refuse { .. }) {
            let call = self.open_call_for(ask);
            self.allowed.push((ask.clone(), call));
        }
        self.card_over(ask, AskEnd::Answered);
        self.orders.push_back(Order::Answer {
            right,
            answer,
            noted,
        });
        self.stand();
        Answered::Handed
    }

    pub fn stop(&mut self, now: Instant) {
        if self.turn.is_some() && self.stop_by.is_none() {
            self.stop_by = Some(now + STOP_BY);
            self.orders.push_back(Order::Stop);
        }
    }

    /// A hook names no call, so it is the open one of the same tool and input, where there is just one.
    fn open_call_for(&self, ask: &ItemKey) -> Option<ItemKey> {
        let (_, Wanted::Leave { tool, input }) =
            self.page.cards.iter().find(|(open, _)| open == ask)?
        else {
            return None;
        };
        let from = self.turn.as_ref()?.from;
        let mut same = self.page.lines.get(from..)?.iter().filter(|line| {
            matches!(&line.body, Body::Call(call) if is_open(&call.state) && call.title == *tool && call.input == *input)
        });
        let first = same.next()?;
        same.next().is_none().then(|| first.of.clone())
    }

    fn call_became(&mut self, call: &ItemKey, state: &CallState) {
        if is_open(state) {
            return;
        }
        if let Some(at) = self
            .allowed
            .iter()
            .position(|(_, of)| of.as_ref() == Some(call))
        {
            let (ask, _) = self.allowed.remove(at);
            self.became.push_back((ask, state.clone()));
        }
    }

    // ---- what the runner says

    pub fn hear(&mut self, said: Said, now: Instant) {
        // A program that is gone works no more and asks nothing. What is still told of before stands.
        if self.gone.is_some()
            && matches!(said, Said::Works(_) | Said::Asks(_) | Said::AsksElsewhere)
        {
            return;
        }
        self.heard = Some(now);
        self.is_unheard = false;
        match said {
            Said::Open => {
                self.is_open = true;
                self.gone = None;
            }
            Said::Works(turn) => self.work(turn),
            Said::Rests {
                turn,
                how,
                last,
                runs_on,
            } => self.rests(turn, how, last, runs_on, now),
            Said::Words {
                of,
                turn,
                voice,
                part,
                text,
            } => {
                self.work_of(turn.as_ref());
                self.words(of, turn.as_ref(), voice, part, text);
            }
            Said::Call { of, now: patch } => self.call(of, patch),
            Said::Person { of, text, to } => self.said_back(of, text, to),
            Said::Remark { of, says } => self.remark(of, says),
            Said::Removed { of } => self.remove(&of),
            Said::Before(kept) => self.before(kept),
            Said::Asks(ask) => self.asks(ask),
            Said::AskOver { ask, how } => {
                if let Some(at) = self.rights.iter().position(|right| *right.ask() == ask) {
                    self.rights.remove(at);
                }
                self.card_over(&ask, how);
            }
            Said::AsksElsewhere => self.elsewhere = true,
            Said::Missed => {
                self.is_unheard = true;
                let is_told = self
                    .page
                    .lines
                    .last()
                    .is_some_and(|line| line.body == Body::NotHeard);
                if !is_told {
                    let of = ItemKey::new(format!("not-heard-{}", self.page.lines.len()));
                    self.add(of, Body::NotHeard);
                }
            }
            Said::Gone { by } => self.program_gone(by),
        }
        self.stand();
    }

    pub fn next_deadline(&self) -> Option<Instant> {
        let handed = self.handed.front().map(|(_, by)| *by);
        let ending = self.ending.as_ref().map(|ending| ending.until);
        let heard = self.heard.filter(|_| self.is_busy() && !self.is_unheard);
        let quiet = heard.map(|heard| heard + HEARD_WITHIN);
        [handed, ending, quiet, self.stop_by]
            .into_iter()
            .flatten()
            .min()
    }

    pub fn pass_time(&mut self, now: Instant) {
        while let Some((of, _)) = self.handed.pop_front_if(|(_, by)| *by <= now) {
            self.to(&of, Delivery::NotConfirmed);
        }
        if self
            .ending
            .as_ref()
            .is_some_and(|ending| ending.until <= now)
        {
            self.settle_without_last_words();
        }
        if self.is_busy() && self.heard.is_some_and(|heard| heard + HEARD_WITHIN <= now) {
            self.is_unheard = true;
        }
        if self.stop_by.take_if(|by| *by <= now).is_some()
            && self.can.unanswered_stop == UnansweredStop::EndsTheProgram
        {
            self.orders.push_back(Order::EndProgram);
        }
        self.stand();
    }

    /// The computer slept. A clock that stood still would call an hour of it a moment.
    pub fn woke(&mut self) {
        self.is_unheard = self.is_busy();
        self.stand();
    }

    // ---- the fold

    const fn is_busy(&self) -> bool {
        self.turn.is_some() || self.ending.is_some()
    }

    fn show(&mut self, shown: Shown) {
        self.page.take(&shown);
        self.shown.push_back(shown);
    }

    fn stand(&mut self) {
        let stands = match (self.gone, self.is_open) {
            (Some(by), _) => Standing::Gone(by),
            (None, false) => Standing::NotOpen,
            _ if !self.rights.is_empty() => Standing::WaitsForPerson,
            _ if self.elsewhere => Standing::WaitsElsewhere,
            _ if self.is_unheard => Standing::NotHeard,
            _ if self.is_busy() => Standing::Works,
            _ => Standing::Rests(self.last_end),
        };
        if stands != self.page.stands {
            self.show(Shown::Stands(stands));
        }
    }

    fn work_of(&mut self, turn: Option<&ItemKey>) {
        if turn.is_some() {
            self.work(turn.cloned());
        }
    }

    /// The turn whose end was told works no more, whatever of it is still on its way.
    fn work(&mut self, turn: Turn) {
        let is_over = turn
            .as_ref()
            .is_some_and(|turn| self.ended_turns.contains(turn))
            || self
                .ending
                .as_ref()
                .is_some_and(|ending| ending.turn.key == turn);
        if is_over {
            return;
        }
        self.elsewhere = false;
        if let Some(open) = self.turn.take_if(|open| open.key != turn) {
            let to = self.page.lines.len();
            self.end(open, to, Ended::NotTold, &LastWords::AllSaid, RunsOn::MayBe);
        }
        let from = self.page.lines.len();
        self.turn.get_or_insert(OpenTurn { key: turn, from });
    }

    fn rests(&mut self, turn: Turn, how: Ended, last: LastWords, runs_on: RunsOn, now: Instant) {
        let Some(open) = self.turn.take_if(|open| open.key == turn) else {
            return;
        };
        self.settle_without_last_words();
        let to = self.page.lines.len();
        match last {
            LastWords::Read(reads) if !self.has_said(&open, to, &reads) => {
                self.ending = Some(Ending {
                    turn: open,
                    to,
                    how,
                    reads,
                    runs_on,
                    until: now + LAST_WORDS_BY,
                });
            }
            last => self.end(open, to, how, &last, runs_on),
        }
    }

    fn has_said(&self, turn: &OpenTurn, to: usize, reads: &str) -> bool {
        let lines = self.page.lines.get(turn.from..to).unwrap_or_default();
        let last = lines.iter().rev().find_map(|line| match &line.body {
            Body::Words {
                voice: Voice::Agent,
                text,
                ..
            } => Some(text),
            _ => None,
        });
        reads.trim().is_empty() || last.is_some_and(|text| text.trim() == reads.trim())
    }

    /// The end told how they read, so nothing is lost with a line that was.
    fn settle_without_last_words(&mut self) {
        let Some(ending) = self.ending.take() else {
            return;
        };
        let lines = self
            .page
            .lines
            .get(ending.turn.from..ending.to)
            .unwrap_or_default();
        let grown = lines.iter().rposition(|line| {
            matches!(&line.body, Body::Words { voice: Voice::Agent, is, .. } if *is != Heard::Whole)
        });
        let mut to = ending.to;
        if let Some(at) = grown.map(|at| at + ending.turn.from) {
            let of = self.page.lines.get(at).map(|line| line.of.clone());
            if let Some(message) = of.and_then(|of| self.messages.get_mut(&of)) {
                // Whatever of it still comes is in these words already.
                message.next = u32::MAX;
                message.early.clear();
            }
            self.show(Shown::Reads {
                at,
                text: ending.reads,
                is: Heard::Whole,
            });
        } else {
            let of = ItemKey::new(format!("last-words-{:?}", ending.turn.key));
            self.insert(
                to,
                of,
                Body::Words {
                    voice: Voice::Agent,
                    text: ending.reads,
                    is: Heard::Whole,
                },
            );
            to += 1;
        }
        self.end(
            ending.turn,
            to,
            ending.how,
            &LastWords::AllSaid,
            ending.runs_on,
        );
    }

    fn end(&mut self, turn: OpenTurn, to: usize, how: Ended, last: &LastWords, runs_on: RunsOn) {
        self.elsewhere = false;
        self.stop_by = None;
        self.last_end = Some(how);
        self.ended_turns.extend(turn.key);
        let last_line = (turn.from..to).rev().find(|at| {
            matches!(
                self.page.lines.get(*at).map(|line| &line.body),
                Some(Body::Words { .. })
            )
        });
        for at in turn.from..to {
            let Some(line) = self.page.lines.get(at) else {
                break;
            };
            match &line.body {
                // How it ended was not told, so what it did is unknown.
                Body::Call(call) if is_open(&call.state) && runs_on == RunsOn::Nothing => {
                    let of = line.of.clone();
                    self.show(Shown::Call {
                        at,
                        now: interrupted(),
                    });
                    self.call_became(&of, &CallState::Interrupted);
                }
                Body::Words {
                    is: Heard::Growing,
                    text,
                    ..
                } => {
                    let message = self.messages.get(&line.of);
                    let is_read = matches!(last, LastWords::Read(_)) && Some(at) == last_line;
                    let is_vouched = *last == LastWords::AllSaid && how != Ended::NotTold;
                    let has_hole = message.is_some_and(|message| {
                        !message.early.is_empty()
                            || (message.last.is_none() && !is_read && !is_vouched)
                    });
                    let is = if has_hole {
                        Heard::WithAHole
                    } else {
                        Heard::Whole
                    };
                    let text = text.clone();
                    self.show(Shown::Reads { at, text, is });
                }
                _ => {}
            }
        }
        if self.turn.is_none() {
            self.close_all(AskEnd::Ended);
            for (ask, _) in std::mem::take(&mut self.allowed) {
                self.became.push_back((ask, CallState::Interrupted));
            }
        }
    }

    fn close_all(&mut self, how: AskEnd) {
        for right in std::mem::take(&mut self.rights) {
            self.card_over(right.ask(), how);
        }
    }

    fn program_gone(&mut self, by: GoneBy) {
        self.settle_without_last_words();
        if let Some(open) = self.turn.take() {
            let how = if by == GoneBy::Asked {
                Ended::Stopped
            } else {
                Ended::NotTold
            };
            self.end(
                open,
                self.page.lines.len(),
                how,
                &LastWords::AllSaid,
                RunsOn::Nothing,
            );
        }
        // What it had left running ended with it.
        for at in 0..self.page.lines.len() {
            let line = self.page.lines.get(at);
            if let Some(Line {
                of,
                body: Body::Call(call),
            }) = line
                && is_open(&call.state)
            {
                let of = of.clone();
                self.show(Shown::Call {
                    at,
                    now: interrupted(),
                });
                self.call_became(&of, &CallState::Interrupted);
            }
        }
        for (of, _) in std::mem::take(&mut self.handed) {
            self.to(&of, Delivery::NotConfirmed);
        }
        self.close_all(AskEnd::Ended);
        self.gone = Some(by);
    }

    fn add(&mut self, of: ItemKey, body: Body) {
        self.insert(self.page.lines.len(), of, body);
    }

    /// O(1) at the end, and O(what came after) for a late line of the turn before.
    fn insert(&mut self, at: usize, of: ItemKey, body: Body) {
        let is_late = at < self.page.lines.len();
        self.at.insert(of.clone(), at);
        self.show(Shown::Line {
            at,
            line: Line { of, body },
        });
        if is_late {
            for (at, line) in self.page.lines.iter().enumerate().skip(at + 1) {
                self.at.insert(line.of.clone(), at);
            }
            if let Some(turn) = &mut self.turn {
                turn.from += 1;
            }
        }
    }

    fn words(
        &mut self,
        of: ItemKey,
        turn: Option<&ItemKey>,
        voice: Voice,
        part: Part,
        text: String,
    ) {
        let known = self.at.get(&of).copied();
        let Part::Nth {
            at: number,
            is_last,
        } = part
        else {
            match known {
                Some(at) => self.show(Shown::Reads {
                    at,
                    text,
                    is: Heard::Whole,
                }),
                None => self.add(
                    of,
                    Body::Words {
                        voice,
                        text,
                        is: Heard::Whole,
                    },
                ),
            }
            return self.settle_ending();
        };
        let message = self.messages.entry(of.clone()).or_insert(Message {
            next: 0,
            last: None,
            early: BTreeMap::new(),
        });
        if is_last {
            message.last = Some(number);
        }
        if number < message.next {
            return;
        }
        message.early.insert(number, text);
        let mut new = String::new();
        while let Some(text) = message.early.remove(&message.next) {
            message.next += 1;
            // Nearly always the one part that just came, which then moves and is not copied.
            if new.is_empty() {
                new = text
            } else {
                new.push_str(&text)
            }
        }
        let is_whole = message.last.is_some_and(|last| message.next > last);
        let at = if let Some(at) = known {
            if !new.is_empty() {
                self.show(Shown::Joined { at, text: new });
            }
            at
        } else {
            let end = self.page.lines.len();
            let late = self
                .ending
                .as_mut()
                .filter(|ending| ending.turn.key.as_ref() == turn);
            let at = late.map_or(end, |ending| {
                ending.to += 1;
                ending.to - 1
            });
            self.insert(
                at,
                of,
                Body::Words {
                    voice,
                    text: new,
                    is: Heard::Growing,
                },
            );
            at
        };
        if is_whole
            && let Some(Body::Words { text, .. }) = self.page.lines.get(at).map(|line| &line.body)
        {
            let text = text.clone();
            self.show(Shown::Reads {
                at,
                text,
                is: Heard::Whole,
            });
        }
        self.settle_ending();
    }

    fn settle_ending(&mut self) {
        let came = |ending: &Ending| self.has_said(&ending.turn, ending.to, &ending.reads);
        if self.ending.as_ref().is_some_and(came)
            && let Some(ending) = self.ending.take()
        {
            let last = LastWords::Read(ending.reads);
            self.end(ending.turn, ending.to, ending.how, &last, ending.runs_on);
        }
    }

    fn call(&mut self, of: ItemKey, now: Box<CallPatch>) {
        let Some(at) = self.at.get(&of).copied() else {
            let mut row = CallRow::unknown();
            row.take(&now);
            return self.add(of, Body::Call(Box::new(row)));
        };
        let Some(Body::Call(shown)) = self.page.lines.get(at).map(|line| &line.body) else {
            return;
        };
        let begins_again = shown.state.is_over() && now.state.as_ref().is_some_and(is_open);
        if !begins_again && !now.says_nothing_new(shown) {
            let state = now.state.clone();
            self.show(Shown::Call { at, now });
            if let Some(state) = state {
                self.call_became(&of, &state);
            }
        }
    }

    fn person(&mut self, of: ItemKey, text: String, to: Delivery) {
        self.add(of, Body::Person { text, to });
    }

    fn said_back(&mut self, of: ItemKey, text: String, to: Delivery) {
        self.elsewhere = false;
        self.handed.retain(|(handed, _)| *handed != of);
        if self.at.contains_key(&of) {
            return self.to(&of, to);
        }
        self.person(of, text, to);
    }

    fn to(&mut self, of: &ItemKey, to: Delivery) {
        let Some(at) = self.at.get(of).copied() else {
            return;
        };
        let is_new = matches!(
            self.page.lines.get(at).map(|line| &line.body),
            // One that was taken is never less than that again.
            Some(Body::Person { to: before, .. }) if *before != to && *before != Delivery::Taken
        );
        if is_new {
            self.show(Shown::To { at, to });
        }
    }

    fn remark(&mut self, of: ItemKey, says: Remark) {
        match self.at.get(&of).copied() {
            None => self.add(of, Body::Remark(says)),
            Some(at) => {
                let same = self
                    .page
                    .lines
                    .get(at)
                    .is_some_and(|line| line.body == Body::Remark(says.clone()));
                if !same {
                    self.show(Shown::Gone { at });
                    self.show(Shown::Line {
                        at,
                        line: Line {
                            of,
                            body: Body::Remark(says),
                        },
                    });
                }
            }
        }
    }

    /// O(lines), for the rare word that is taken back.
    fn remove(&mut self, of: &ItemKey) {
        if let Some(at) = self.at.get(of).copied() {
            self.show(Shown::Gone { at });
            self.place_again();
        }
    }

    /// O(lines), once for each time a conversation is told again.
    fn before(&mut self, kept: Vec<Kept>) {
        let open = self
            .ending
            .as_ref()
            .map(|ending| &ending.turn)
            .or(self.turn.as_ref());
        let to = open.map_or(self.page.lines.len(), |turn| turn.from);
        let lines: Vec<Line> = kept.into_iter().map(line_of).collect();
        let same = self.page.lines.get(..to) == Some(lines.as_slice());
        if !same {
            let moved = |at: usize| at + lines.len() - to;
            if let Some(turn) = &mut self.turn {
                turn.from = moved(turn.from)
            }
            if let Some(ending) = &mut self.ending {
                ending.turn.from = moved(ending.turn.from);
                ending.to = moved(ending.to);
            }
            self.show(Shown::Before { to, lines });
            self.place_again();
        }
    }

    fn place_again(&mut self) {
        let lines = self.page.lines.iter().enumerate();
        self.at = lines.map(|(at, line)| (line.of.clone(), at)).collect();
    }

    fn asks(&mut self, Ask { right, what }: Ask) {
        let ask = right.ask().clone();
        if self.over.contains(&ask) || self.rights.iter().any(|open| *open.ask() == ask) {
            return;
        }
        self.rights.push(right);
        self.show(Shown::Card { ask, what });
    }

    fn card_over(&mut self, ask: &ItemKey, how: AskEnd) {
        self.over.insert(ask.clone());
        if self.page.cards.iter().any(|(open, _)| open == ask) {
            self.show(Shown::CardOver {
                ask: ask.clone(),
                how,
            });
        }
    }
}

const fn is_open(state: &CallState) -> bool {
    matches!(
        state,
        CallState::Pending | CallState::InProgress | CallState::Other { .. }
    )
}

fn interrupted() -> Box<CallPatch> {
    Box::new(CallPatch {
        state: Some(CallState::Interrupted),
        ..CallPatch::default()
    })
}

fn line_of(kept: Kept) -> Line {
    match kept {
        Kept::Person { of, text } => Line {
            of,
            body: Body::Person {
                text,
                to: Delivery::Taken,
            },
        },
        Kept::Words { of, voice, text } => Line {
            of,
            body: Body::Words {
                voice,
                text,
                is: Heard::Whole,
            },
        },
        Kept::Call { of, now } => {
            let mut row = CallRow::unknown();
            row.take(&now);
            Line {
                of,
                body: Body::Call(Box::new(row)),
            }
        }
        Kept::Remark { of, says } => Line {
            of,
            body: Body::Remark(says),
        },
    }
}
