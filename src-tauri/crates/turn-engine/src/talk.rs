//! The one fold of a conversation, whatever runs its agent: what a runner says goes in, and the lines, the
//! questions and the turns come out. It names no wire and no program, reads no clock and holds no file.

mod answers;
mod details;
mod message;
mod rows;
mod sending;
mod turns;
mod view;

#[cfg(test)]
mod tests;

use std::collections::VecDeque;
use std::time::Instant;

use agent_talk::report_request::request_in;
use agent_talk::{
    Ask, AskEnd, Can, Earlier, Ended, FirstQuestion, Heard, ItemKey, Offer, Part, RunsOn, Said,
    SaidAt, Step, StepDetail, StepState, TurnUndo, WhyHeldBack, WhyMissed, WriteNote, Written,
};

use atlas_contract::Moment;

pub use answers::NotAnswered;
pub use details::{KeptDetail, KeptOutput, OutputShows};
pub use view::{
    AnswerGiven, Answerable, EarlierLines, Hears, HowHeard, LineBody, OpenAsk, Returned, RunsWith,
    SentMessage, SentState, StopState, TalkChange, TalkLine, TalkStanding, TalkTurn, TalkView,
};

use crate::limits::{LET_GO_BEYOND, REMEMBERED_AS_OVER, TALK_BYTES};
use answers::{Asked, Whose};
use details::Details;
use message::Message;
use rows::Rows;
use sending::Waited;
use turns::{Ending, OverTurn};

pub struct Talk {
    can: Can,
    rows: Rows,
    details: Details,
    /// Those that are not whole.
    messages: Vec<Message>,
    turn: Option<ItemKey>,
    /// A turn whose end came before its last words. Another may be open beside it.
    ending: Option<Ending>,
    turns_over: VecDeque<OverTurn>,
    asked: Vec<Asked>,
    /// A question that is over stays over, whoever says it again.
    asks_over: VecDeque<ItemKey>,
    asks_elsewhere: bool,
    is_gone: bool,
    /// Whether something of an earlier turn may go on, as far as an end told it.
    left_running: Option<RunsOn>,
    heard_at: Option<SaidAt>,
    waited: Waited,
}

impl Talk {
    pub fn new(can: Can) -> Self {
        Self {
            can,
            rows: Rows::new(),
            details: Details::default(),
            messages: Vec::new(),
            turn: None,
            ending: None,
            turns_over: VecDeque::new(),
            asked: Vec::new(),
            asks_over: VecDeque::new(),
            asks_elsewhere: false,
            is_gone: false,
            left_running: None,
            heard_at: None,
            waited: Waited::default(),
        }
    }

    /// The conversation as another agent goes on with it, once the one before has gone.
    #[must_use]
    pub fn going_on(&self) -> Self {
        let mut next = Self {
            rows: self.rows.going_on(),
            details: self.details.clone(),
            turns_over: self.turns_over.clone(),
            asks_over: self.asks_over.clone(),
            heard_at: self.heard_at,
            ..Self::new(self.can)
        };
        next.stand();
        // A reader begins with the view.
        next.changes();
        next
    }

    pub const fn view(&self) -> &TalkView {
        self.rows.view()
    }

    /// Every change since they were last taken, in order. Of how it stood in between only the last is told:
    /// what an agent before left behind is heard together with the one that goes on, and is not its end.
    pub fn changes(&mut self) -> Vec<TalkChange> {
        self.rows.changes()
    }

    /// Whether the agent waits for a message and for nothing else, and has nothing left that goes on. What is
    /// not known for certain counts as no.
    pub fn is_at_rest(&self) -> bool {
        let is_over = matches!(
            self.view().stands,
            TalkStanding::Answered | TalkStanding::Stopped | TalkStanding::Failed
        );
        is_over && self.left_running == Some(RunsOn::Nothing) && self.waited.until().is_none()
    }

    /// Whether something goes on that its agent left running, as far as the agent said. `None` until it did.
    pub const fn left_running(&self) -> Option<RunsOn> {
        self.left_running
    }

    /// When it wants to be told the time, where nothing is heard before.
    pub fn waits_until(&self) -> Option<Instant> {
        let ending = self.ending.as_ref().map(|ending| ending.until);
        ending.into_iter().chain(self.waited.until()).min()
    }

    pub fn pass_time(&mut self, now: Instant) {
        self.pass_time_of_waited(now);
        if self
            .ending
            .as_ref()
            .is_some_and(|ending| ending.until <= now)
        {
            self.settle_without_last_words();
            self.stand();
        }
    }

    pub fn hear(&mut self, Heard { at, said }: Heard, now: Instant) {
        let is_unreadable = matches!(
            said,
            Said::Missed {
                why: WhyMissed::Unreadable,
                ..
            }
        );
        let begins = matches!(said, Said::Open(_));
        match said {
            Said::Open(earlier) => self.open(earlier),
            Said::Works { turn } => self.work(turn, at),
            Said::WaitsSince { turn, since } => self.waits_since(&turn, since),
            Said::Rests {
                turn,
                how,
                last,
                left_running,
            } => {
                // That a stop left nothing says nothing of what an earlier turn left behind.
                let is_known = self.left_running.is_some() && left_running == RunsOn::Nothing;
                if how != Ended::Stopped || !is_known {
                    self.left_running = Some(left_running);
                }
                self.rest(turn, at, how, last, left_running, now);
            }
            Said::Person {
                of,
                turn,
                text,
                written,
            } => self.person(of, turn, at, text, written),
            Said::Words {
                of,
                turn,
                part,
                text,
            } => self.words(&of, &turn, at, part, text),
            Said::Step {
                of,
                turn,
                what,
                state,
                detail,
            } => self.step(of, &turn, at, what, state, detail),
            Said::Asks(ask) => self.asks(ask, at),
            Said::AskOver { ask, how } => self.ask_over(&ask, how),
            Said::HeldBack { step, why } => self.held_back(&step, why),
            Said::Noted { step, notes } => self.noted(&step, notes),
            Said::Undo { turn, undo } => self.undo_of(&turn, undo),
            Said::TellsNothing => return self.stands_unheard(Hears::Nothing),
            Said::AtItsLine => return self.stands_unheard(Hears::AtItsLine),
            Said::AsksFirst(asks) => return self.asks_first(asks),
            // Of the program behind it, and nothing of the conversation.
            Said::GoesOnAs { .. } => return,
            Said::AsksElsewhere => self.asks_elsewhere = self.asked.is_empty(),
            Said::RunsWith { mode, model } => self.runs_with(mode, model),
            Said::NotBegun { why } => self.rows.show(TalkChange::NotBegun { why }),
            Said::Sending { of, became } => return self.sending(&of, became, now),
            Said::StopAsked => return self.stop_asked(now),
            Said::Missed { of, .. } => self.missed(of, at),
            Said::Gone => self.gone(at),
            Said::HeardNoMore => return self.heard_no_more(at),
        }
        self.settle_stop();
        self.keep_within_the_limit();
        self.heard(at, is_unreadable, begins);
        self.stand();
    }

    fn held_bytes(&self) -> usize {
        let early = self.messages.iter().map(Message::bytes).sum::<usize>();
        let asked = self.view().asks.iter();
        let asked = asked.map(|ask| {
            let offers = ask.offers.iter().map(Offer::bytes);
            ask.what.bytes() + offers.sum::<usize>()
        });
        let briefs = self.asked.iter().map(Asked::bytes);
        self.rows.bytes()
            + self.details.bytes()
            + early
            + self.sent_bytes()
            + asked.chain(briefs).sum::<usize>()
    }

    /// The oldest lines go, and with a line what is early of its message.
    fn keep_within_the_limit(&mut self) {
        while self.held_bytes() > TALK_BYTES && !self.rows.places().is_empty() {
            let over = self.held_bytes() - TALK_BYTES;
            self.rows.let_go_oldest(over + LET_GO_BEYOND);
            let rows = &self.rows;
            self.messages
                .retain(|message| rows.find(&message.id).is_some());
        }
    }

    fn heard(&mut self, at: SaidAt, is_unreadable: bool, begins: bool) {
        self.heard_at = self.heard_at.max(Some(at));
        let hears = match self.view().hears {
            _ if is_unreadable => Hears::Unreadable,
            Hears::Unreadable if !begins => Hears::Unreadable,
            _ => Hears::Yes,
        };
        let last_heard_at = self.heard_at.and_then(SaidAt::moment);
        let second = |at: Option<Moment>| at.map(|at| at.epoch_ms() / 1_000);
        // Reports come by the hundred, and a page needs the time to the second.
        let is_later = second(last_heard_at) != second(self.view().last_heard_at);
        if hears != self.view().hears || is_later {
            self.rows.show(TalkChange::Heard {
                hears,
                last_heard_at,
            });
        }
        self.asks_first(None);
    }

    fn runs_with(&mut self, mode: Option<String>, model: Option<String>) {
        let before = &self.view().runs_with;
        let runs_with = RunsWith {
            mode: mode.or_else(|| before.mode.clone()),
            model: model.or_else(|| before.model.clone()),
        };
        if runs_with != *before {
            self.rows.show(TalkChange::RunsWith { runs_with });
        }
    }

    fn open(&mut self, earlier: Earlier) {
        self.is_gone = false;
        let holds_nothing = self.view().lines.is_empty() && !self.view().has_unheard_past;
        if earlier == Earlier::NotHeard && holds_nothing {
            self.rows.show(TalkChange::HasUnheardPast);
        }
    }

    fn person(
        &mut self,
        of: ItemKey,
        turn: Option<ItemKey>,
        at: SaidAt,
        text: Option<String>,
        written: Written,
    ) {
        let place = self.rows.find(&of);
        let line = place.and_then(|place| self.rows.line(place));
        let body = match line.map(|line| (&line.body, &line.turn)) {
            None | Some((LineBody::Gap { .. }, _)) => text.map(|text| LineBody::Person {
                added: request_in(&text).map(str::to_owned),
                text,
                written,
            }),
            Some((before @ LineBody::Person { .. }, None)) => {
                turn.is_some().then(|| before.clone())
            }
            Some(_) => None,
        };
        let Some(body) = body else {
            return;
        };
        match place {
            Some(place) => self.rows.became(place, turn, body),
            None => self.rows.add(at, of, turn, body),
        }
    }

    fn words(&mut self, of: &ItemKey, turn: &ItemKey, at: SaidAt, part: Part, text: String) {
        let known = self.rows.find(of);
        if known.is_none() {
            if self.was_read_at_the_end(turn, &text) {
                return;
            }
            // Said after the end of its turn, it was still said by that turn.
            let at = self.over(turn).map_or(at, |over| at.min(over.at));
            let body = LineBody::Words {
                text: String::new(),
                shown: None,
                told: None,
                heard: HowHeard::Growing,
            };
            self.rows.add(at, of.clone(), Some(turn.clone()), body);
            if self.rows.find(of).is_none() {
                return;
            }
            self.messages.push(Message::new(of.clone()));
        }
        let place = known.or_else(|| self.rows.find(of));
        let message = self.messages.iter_mut().find(|message| message.id == *of);
        let (Some(place), Some(message)) = (place, message) else {
            return;
        };
        let more = message.hear(part, text);
        let (is_whole, behind) = (message.is_whole(), message.behind());
        if !more.is_empty() {
            self.rows.show(TalkChange::Grew {
                id: of.clone(),
                text: more,
            });
        }
        if is_whole {
            self.heard_so(place, HowHeard::Whole);
        } else if self.over(turn).is_some() && !self.is_ending(turn) {
            self.heard_so(place, HowHeard::NotWhole { behind });
        }
        self.settle_with_last_words();
    }

    /// Nothing of a message that is whole is waited for any more.
    fn heard_so(&mut self, place: usize, heard: HowHeard) {
        let Some(line) = self.rows.line(place) else {
            return;
        };
        let LineBody::Words {
            text,
            heard: before,
            ..
        } = &line.body
        else {
            return;
        };
        if *before == heard {
            return;
        }
        let (turn, text) = (line.turn.clone(), text.clone());
        if heard == HowHeard::Whole {
            let id = &line.id;
            self.messages.retain(|message| message.id != *id);
        }
        let body = LineBody::Words {
            text,
            shown: None,
            told: None,
            heard,
        };
        self.rows.became(place, turn, body);
    }

    fn step(
        &mut self,
        of: ItemKey,
        turn: &ItemKey,
        at: SaidAt,
        what: Option<Step>,
        state: StepState,
        detail: StepDetail,
    ) {
        let known = self.rows.find(&of);
        let begins = state == StepState::Runs;
        let started_now = begins.then(|| at.moment()).flatten();
        let ended_now = is_told(state).then(|| at.moment()).flatten();
        let line = known.and_then(|place| self.rows.line(place));
        let (is_better_known, state, started_at, ended_at) = match line.map(|line| &line.body) {
            Some(LineBody::Step {
                state: before,
                started_at,
                ended_at,
                ..
            }) => {
                // A refusal can lose to the answer in the agent's own place.
                let ran_after_all = *before == StepState::Refused && has_run(state);
                // Codex's hook says of every command that it is done. Its own file, often later, says which failed.
                let failed_after_all = *before == StepState::Done && state == StepState::Failed;
                let is_end_news = !begins
                    && *before != state
                    && (ran_after_all || failed_after_all || !is_told(*before));
                let is_start_news = begins && started_at.is_none();
                let (state, ended_at) = if is_end_news {
                    (state, ended_now)
                } else {
                    (*before, *ended_at)
                };
                let started_at = started_at.or(started_now);
                (is_end_news || is_start_news, state, started_at, ended_at)
            }
            _ => (false, state, started_now, ended_now),
        };
        let added = what.filter(|_| known.is_none());
        if !is_better_known && added.is_none() {
            return;
        }
        if has_run(state) {
            self.refusal_lost(&of, state);
        }
        let let_go = self.details.keep(&of, detail);
        let returned = self.details.returned(&of);
        if let Some(step) = added {
            let body = LineBody::Step {
                step,
                state,
                started_at,
                ended_at,
                returned,
                held_back: None,
                notes: Vec::new(),
            };
            self.rows.add(at, of, Some(turn.clone()), body);
        } else {
            if has_run(state) {
                self.was_not_held_back(&of);
            }
            self.rows.show(TalkChange::StepBecame {
                id: of,
                state,
                started_at,
                ended_at,
                returned,
            });
        }
        for id in let_go {
            self.output_let_go(id);
        }
        self.count_changes(turn);
    }

    /// The step a person refused ran all the same.
    fn refusal_lost(&mut self, step: &ItemKey, state: StepState) {
        let answer = if state == StepState::Done {
            AnswerGiven::Elsewhere
        } else {
            AnswerGiven::Unknown
        };
        let refused = self.rows.places().rev().find_map(|place| {
            let line = self.rows.line(place)?;
            match &line.body {
                LineBody::Answer {
                    step: of,
                    helper,
                    asked,
                    answer: AnswerGiven::Refused { .. },
                } if of.as_ref() == Some(step) => {
                    let body = LineBody::Answer {
                        step: of.clone(),
                        helper: helper.clone(),
                        asked: asked.clone(),
                        answer: answer.clone(),
                    };
                    Some((place, line.turn.clone(), body))
                }
                _ => None,
            }
        });
        if let Some((place, turn, body)) = refused {
            self.rows.became(place, turn, body);
        }
    }

    fn output_let_go(&mut self, id: ItemKey) {
        let line = self.rows.find(&id).and_then(|place| self.rows.line(place));
        if let Some(LineBody::Step {
            state,
            started_at,
            ended_at,
            ..
        }) = line.map(|line| &line.body)
        {
            let (state, started_at, ended_at) = (*state, *started_at, *ended_at);
            self.rows.show(TalkChange::StepBecame {
                id,
                state,
                started_at,
                ended_at,
                returned: Returned::LetGo,
            });
        }
    }

    /// All that the step was given and gave back, as far as it is kept.
    pub fn detail(&self, step: &str) -> Option<&KeptDetail> {
        self.details.of(step)
    }

    fn missed(&mut self, of: ItemKey, at: SaidAt) {
        if self.rows.find(&of).is_none() {
            let since_at = self.heard_at.and_then(SaidAt::moment);
            self.rows.add(at, of, None, LineBody::Gap { since_at });
        }
    }

    fn gone(&mut self, at: SaidAt) {
        self.is_gone = true;
        self.wait_no_more();
        self.settle_without_last_words();
        if let Some(turn) = self.turn.take() {
            self.end(&turn, at, Ended::NotTold, None, RunsOn::Nothing);
        }
        // What it had left running ended with it.
        for place in self.rows.places() {
            self.end_of_step_not_told(place);
        }
        self.close_asks(Whose::Everyones);
    }

    fn heard_no_more(&mut self, at: SaidAt) {
        let had_left = self.is_gone;
        self.gone(at);
        self.is_gone = had_left;
        self.settle_stop();
        let last_heard_at = self.view().last_heard_at;
        self.rows.show(TalkChange::Heard {
            hears: Hears::NoMore,
            last_heard_at,
        });
        self.stand();
    }

    fn end_of_step_not_told(&mut self, place: usize) {
        let Some(line) = self.rows.line(place) else {
            return;
        };
        if let LineBody::Step {
            state: StepState::Runs,
            started_at,
            returned,
            ..
        } = &line.body
        {
            let (id, started_at, returned) = (line.id.clone(), *started_at, *returned);
            self.rows.show(TalkChange::StepBecame {
                id,
                state: StepState::NotTold,
                started_at,
                ended_at: None,
                returned,
            });
        }
    }

    fn asks(&mut self, ask: Ask, at: SaidAt) {
        let id = ask.answered.ask();
        let is_known = self.asked.iter().any(|asked| asked.id == *id);
        if self.is_gone || is_known || self.asks_over.contains(id) {
            return;
        }
        self.asks_elsewhere = false;
        let (asked, shown) = Asked::of(ask, at, self.turn.clone());
        self.asked.push(asked);
        self.rows.show(TalkChange::Asked { ask: shown });
    }

    fn ask_over(&mut self, ask: &ItemKey, how: AskEnd) {
        remember(&mut self.asks_over, ask.clone());
        let Some(place) = self.asked.iter().position(|asked| asked.id == *ask) else {
            return;
        };
        let asked = self.asked.remove(place);
        self.rows.show(TalkChange::AskOver { id: ask.clone() });
        let (at, turn) = (asked.at, asked.turn.clone());
        self.rows.add(at, ask.clone(), turn, asked.over(how));
    }

    fn held_back(&mut self, step: &ItemKey, why: WhyHeldBack) {
        self.judged(step, |held_back, _| *held_back = Some(why));
    }

    /// It ended, so it ran.
    fn was_not_held_back(&mut self, step: &ItemKey) {
        let line = self.rows.find(step).and_then(|place| self.rows.line(place));
        let is_said = line.is_some_and(
            |line| matches!(&line.body, LineBody::Step { held_back, .. } if held_back.is_some()),
        );
        if is_said {
            self.judged(step, |held_back, _| *held_back = None);
        }
    }

    fn noted(&mut self, step: &ItemKey, found: Vec<WriteNote>) {
        self.judged(step, |_, notes| *notes = found);
    }

    fn judged(
        &mut self,
        step: &ItemKey,
        now: impl FnOnce(&mut Option<WhyHeldBack>, &mut Vec<WriteNote>),
    ) {
        let line = self.rows.find(step).and_then(|place| self.rows.line(place));
        let Some(LineBody::Step {
            held_back, notes, ..
        }) = line.map(|line| &line.body)
        else {
            return;
        };
        let (mut held_back, mut notes) = (held_back.clone(), notes.clone());
        now(&mut held_back, &mut notes);
        let id = step.clone();
        self.rows.show(TalkChange::StepJudged {
            id,
            held_back,
            notes,
        });
    }

    fn undo_of(&mut self, turn: &ItemKey, undo: TurnUndo) {
        let mut turns = self.view().turns.iter();
        if let Some(turn) = turns.find(|one| one.id == *turn) {
            let turn = TalkTurn {
                undo: Some(undo),
                ..turn.clone()
            };
            self.rows.show(TalkChange::Turned { turn });
        }
    }

    /// Whatever is heard later says that it began, or left.
    fn asks_first(&mut self, asks: Option<FirstQuestion>) {
        let asks = asks.filter(|_| self.view().hears == Hears::NotYet);
        if asks != self.view().asks_first {
            self.rows.show(TalkChange::AsksFirst { asks });
        }
    }

    fn stands_unheard(&mut self, hears: Hears) {
        self.asks_first(None);
        if self.view().hears == Hears::NotYet {
            self.rows.show(TalkChange::Heard {
                hears,
                last_heard_at: None,
            });
        }
    }

    fn stand(&mut self) {
        let waits_here = self.asked.iter().any(Asked::waits_here);
        let waits_elsewhere = self.asks_elsewhere || self.asked.iter().any(Asked::waits_elsewhere);
        let is_busy = self.turn.is_some() || self.ending.is_some();
        let stands = match self.view().turns.last() {
            _ if self.is_gone => TalkStanding::Ended,
            _ if self.view().hears == Hears::NoMore => TalkStanding::Unknown,
            _ if waits_here => TalkStanding::Asks,
            _ if waits_elsewhere => TalkStanding::AsksElsewhere,
            _ if is_busy => TalkStanding::Works,
            None => TalkStanding::NoTurn,
            Some(turn) => turns::standing_after(turn),
        };
        if stands != self.view().stands {
            self.rows.show(TalkChange::Stands { stands });
        }
    }
}

/// Whether the agent, or the person, told how it ended.
const fn is_told(state: StepState) -> bool {
    !matches!(state, StepState::Runs | StepState::NotTold)
}

const fn has_run(state: StepState) -> bool {
    matches!(state, StepState::Done | StepState::Failed)
}

fn remember<T>(kept: &mut VecDeque<T>, one: T) {
    if kept.len() == REMEMBERED_AS_OVER {
        kept.pop_front();
    }
    kept.push_back(one);
}
