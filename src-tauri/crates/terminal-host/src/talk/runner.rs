//! From the reports of one run to the words of its conversation. A program may name a turn only beside its
//! words, and never at its start or end, so the time a report was made at says which turn it is of. Every
//! report can be lost, and one can be heard after a later one.

mod asks;
mod judged;
mod own_words;
mod sessions;
mod stands;

use std::collections::VecDeque;
use std::hash::{BuildHasher as _, RandomState};
use std::sync::Arc;

use agent_talk::program::{Named, Report, ToolCall};
use agent_talk::{
    Does, EndTells, Ended, Heard, ItemKey, LastWords, Part, RunsOn, Said, SaidAt, StepDetail,
    StepState, WhyMissed, Written,
};

use super::steps::OfRun;
#[cfg(test)]
pub(super) use asks::ASKED_BYTES;
use asks::{OpenAsk, helper};
pub(super) use asks::{Reply, Waits};
use own_words::OwnWords;
use sessions::Session;
pub(super) use stands::Stands;

/// A report is late by a turn or two at most.
const TURNS_KNOWN: usize = 8;
/// Of the last words of a turn, whose last line may come after them.
const READ_AT_THE_END: usize = 64 * 1024;
/// A helper's may never end. The oldest is forgotten first, and its question then names no step.
const MOST_STEPS: usize = 256;
const MOST_QUEUED: usize = 256;

/// A turn that began before this Atlas heard its agent, and has not ended.
pub struct TurnUnderWay {
    pub turn: ItemKey,
    pub began: SaidAt,
}

/// What an earlier Atlas heard of the agent, or its own file says.
#[derive(Default)]
pub enum HeardBefore {
    #[default]
    Nothing,
    Rests,
    Works(TurnUnderWay),
}

struct OwnTurn {
    key: ItemKey,
    began: SaidAt,
    /// The latest report that is of it for certain.
    last_at: SaidAt,
    /// What stands for a message that was not heard, for one that comes late.
    unheard: Option<ItemKey>,
    /// The program's own name of it.
    named: Option<String>,
    over: Option<Over>,
}

struct Over {
    at: SaidAt,
    reads: Option<String>,
}

/// A message that was typed while a turn ran.
struct Queued {
    key: ItemKey,
    at: SaidAt,
}

/// A call that has not ended, to find which one a request is for: the request does not say.
struct OpenStep {
    id: ItemKey,
    turn: ItemKey,
    agent: Option<String>,
    tool: String,
    is_a_command: bool,
    /// What it was given, by its hash under this run's own key.
    given: u64,
}

/// One that is over, by the first that said so.
struct EndedCall {
    id: ItemKey,
    how: HowItWent,
}

enum HowItWent {
    Told,
    /// The program's own file said it, which knows better than a hook.
    ToldByItsFile,
    /// The hook did not say it, and the file tells it of this turn later.
    OpenIn(ItemKey),
}

impl HowItWent {
    fn of(tells: EndTells, turn: &ItemKey) -> Self {
        match tells {
            EndTells::NotHowItWent => Self::OpenIn(turn.clone()),
            _ => Self::Told,
        }
    }
}

/// One whose turn is over.
struct LeftRunning {
    id: ItemKey,
    turn: ItemKey,
    is_stopped: bool,
}

pub(super) struct Runner {
    run: OfRun,
    /// When it last named what it runs with.
    named_at: Option<SaidAt>,
    session: Session,
    /// The words it was started with, until they were heard.
    first_message: Option<String>,
    /// When it was started with them. `None` once the person typed in the terminal before they were heard: they
    /// answered a question first, for as long as they took.
    handed_at: Option<SaidAt>,
    own_words: Option<OwnWords>,
    stands: Stands,
    /// It asks for something that no question here is.
    may_ask: bool,
    turns: VecDeque<OwnTurn>,
    queued: Vec<Queued>,
    /// When a call of the conversation last ended: the agent then takes what is queued.
    step_ended: Option<SaidAt>,
    steps: Vec<OpenStep>,
    /// Calls that no one said the end of before their turn's, as of a command in the background. Kept for a
    /// program that does not say itself what it left running.
    run_on: Vec<LeftRunning>,
    /// What the program itself said last of what it left running. A turn that fails says nothing of it.
    said_to_run_on: RunsOn,
    /// Calls that are over. The hook and the program's file both say it, and the later one may come after the turn.
    ended: VecDeque<EndedCall>,
    asks: Vec<OpenAsk>,
    /// Those that waited for us and are over, whose hooks wait still.
    withdrawn: Vec<ItemKey>,
    gone_at: Option<SaidAt>,
    hashes: RandomState,
    say: Vec<Heard>,
}

impl Runner {
    pub(super) fn new(run: OfRun, first_message: Option<String>, handed_at: SaidAt) -> Self {
        Self {
            run,
            named_at: None,
            session: Session::default(),
            first_message,
            handed_at: Some(handed_at),
            own_words: None,
            stands: Stands::NotHeard,
            may_ask: false,
            turns: VecDeque::new(),
            queued: Vec::new(),
            step_ended: None,
            steps: Vec::new(),
            run_on: Vec::new(),
            said_to_run_on: RunsOn::Nothing,
            ended: VecDeque::new(),
            asks: Vec::new(),
            withdrawn: Vec::new(),
            gone_at: None,
            hashes: RandomState::new(),
            say: Vec::new(),
        }
    }

    /// What comes next of the conversation is of the turn in it, which whoever listens knows already.
    pub(super) fn goes_on_from(&mut self, before: HeardBefore) {
        match before {
            HeardBefore::Nothing => return,
            HeardBefore::Rests => {}
            HeardBefore::Works(TurnUnderWay { turn, began }) => self.turns.push_back(OwnTurn {
                key: turn,
                began,
                last_at: began,
                unheard: None,
                named: None,
                over: None,
            }),
        }
        self.stand();
    }

    /// What it holds for as long as the run goes on, beside what it was told a moment ago.
    #[cfg(test)]
    fn held_bytes(&self) -> usize {
        let text = |text: &Option<String>| text.as_ref().map_or(0, String::len);
        let turns = self.turns.iter().map(|turn| {
            let reads = turn.over.as_ref().map_or(0, |over| text(&over.reads));
            size_of::<OwnTurn>() + turn.key.as_str().len() + text(&turn.named) + reads
        });
        let queued = self.queued.iter();
        let queued = queued.map(|one| size_of::<Queued>() + one.key.as_str().len());
        let steps = self.steps.iter().map(|step| {
            let names = step.id.as_str().len() + step.turn.as_str().len() + step.tool.len();
            size_of::<OpenStep>() + names + text(&step.agent)
        });
        let asks = self.asks.iter().map(|open| {
            size_of::<OpenAsk>() + open.id.as_str().len() + open.tool.len() + text(&open.agent)
        });
        let run_on = self.run_on.iter();
        let run_on = run_on.map(|left| {
            size_of::<LeftRunning>() + left.id.as_str().len() + left.turn.as_str().len()
        });
        let all = turns.chain(queued).chain(steps).chain(asks);
        let ended = self.ended.iter();
        let ended = ended.map(|call| {
            let turn = match &call.how {
                HowItWent::OpenIn(turn) => turn.as_str().len(),
                HowItWent::Told | HowItWent::ToldByItsFile => 0,
            };
            size_of::<EndedCall>() + call.id.as_str().len() + turn
        });
        all.chain(run_on).chain(ended).sum()
    }

    /// All that is to be said since it was last taken.
    pub(super) fn said(&mut self) -> Vec<Heard> {
        std::mem::take(&mut self.say)
    }

    /// Whose hooks are to end without an answer.
    pub(super) fn withdrawn(&mut self) -> Vec<ItemKey> {
        std::mem::take(&mut self.withdrawn)
    }

    fn say(&mut self, at: SaidAt, said: Said) {
        match said {
            Said::AsksElsewhere => self.may_ask = true,
            Said::Works { .. } | Said::Rests { .. } | Said::Gone => self.may_ask = false,
            _ => {}
        }
        self.say.push(Heard { at, said });
    }

    pub(super) fn missed(&mut self, at: SaidAt, why: WhyMissed) {
        let of = key("not-heard", at);
        self.say(at, Said::Missed { of, why });
    }

    /// A question of the agent's that nobody here can show. It stands in the terminal all the same.
    pub(super) fn ask_not_seen(&mut self, at: SaidAt) {
        self.missed(at, WhyMissed::Unreadable);
        self.say(at, Said::AsksElsewhere);
    }

    pub(super) fn typed_in_the_terminal(&mut self) {
        if self.first_message.is_some() {
            self.handed_at = None;
        }
    }

    /// What a report names beside what it tells. One that comes late names what was so before.
    pub(super) fn named(&mut self, at: SaidAt, named: Named) {
        let Named {
            mode,
            model,
            session,
        } = named;
        self.named_session(at, session);
        if (mode.is_some() || model.is_some()) && self.named_at <= Some(at) {
            self.named_at = Some(at);
            self.say(at, Said::RunsWith { mode, model });
        }
    }

    pub(super) fn hear(&mut self, at: SaidAt, report: Report) {
        // A program that refuses to begin may still say that it ends.
        if !matches!(report, Report::Ends) {
            self.run.begins = None;
        }
        self.hear_what_it_says(at, report);
        if self.gone_at < Some(at) {
            self.stand();
        }
    }

    fn hear_what_it_says(&mut self, at: SaidAt, report: Report) {
        match report {
            Report::Opened { earlier } => self.say(at, Said::Open(earlier)),
            Report::Prompt { text, turn } => self.prompt(at, text, turn),
            Report::Words {
                turn,
                message,
                number,
                place,
                text,
            } => {
                if let Some(turn) = self.turn_named(at, turn, &text) {
                    let words = Said::Words {
                        of: ItemKey::new(message),
                        turn,
                        part: Part { number, place },
                        text,
                    };
                    self.say(at, words);
                }
            }
            Report::CallBegins(tool) => self.tool(at, tool, StepState::Runs),
            Report::CallEnded(tool, state) => self.tool(at, tool, state),
            Report::CallRefused(tool) => self.tool(at, tool, StepState::Failed),
            // Its hook came by the other way, as nobody can answer it here.
            Report::Asks(request) => {
                let id = key("ask", at);
                self.ask(at, id, request, Waits::InTheTerminal);
            }
            Report::AsksInTheTerminal if self.asks.is_empty() => self.say(at, Said::AsksElsewhere),
            Report::WaitsForAMessage if self.last_is_open() => {
                self.rests(at, Ended::NotTold, None, RunsOn::MayBe);
            }
            Report::AsksInTheTerminal | Report::WaitsForAMessage | Report::Another => {}
            Report::Rests {
                how,
                last,
                left_running,
            } => self.stop(at, how, last, left_running),
            Report::CallOver {
                id,
                state,
                returned,
            } => self.call_over(at, &ItemKey::new(id), state, gave(returned)),
            Report::TurnOver { turn, how } => self.turn_over(at, turn.as_ref(), how),
            Report::Interrupted => self.interrupt(at, self.run.program.leaves_commands_at_a_stop()),
            Report::Ends => self.gone(at),
        }
    }

    pub(super) fn gone(&mut self, at: SaidAt) {
        self.gone_at = Some(at);
        self.queued.clear();
        self.steps.clear();
        self.end_of_those_left(at);
        self.withdraw(|_| true);
        if let Some(turn) = self.turns.back_mut().filter(|turn| turn.over.is_none()) {
            turn.over = Some(Over { at, reads: None });
        }
        self.say(at, Said::Gone);
        self.stands = Stands::Gone;
    }

    /// The program ended in the middle of its turn.
    pub(super) fn cut_off(&mut self, at: SaidAt) {
        if self.last_is_open() {
            self.queued.clear();
            self.interrupt(at, false);
        }
    }

    /// By the program's own file, which may say it before the hook does or long after.
    fn turn_over(&mut self, at: SaidAt, named: Option<&String>, how: Ended) {
        let is_it = |turn: &OwnTurn| {
            turn.over.is_none()
                && turn.began <= at
                && (turn.named.is_none() || named.is_none() || turn.named.as_ref() == named)
        };
        if !self.turns.back().is_some_and(is_it) {
            return;
        }
        if how == Ended::Stopped {
            self.interrupt(at, self.run.program.leaves_commands_at_a_stop());
        } else {
            self.stop(at, how, None, None);
        }
    }

    fn call_over(&mut self, at: SaidAt, id: &ItemKey, state: StepState, gave: StepDetail) {
        if let Some(place) = self.run_on.iter().position(|left| left.id == *id) {
            let left = self.run_on.remove(place);
            let state = state.after_a_stop(left.is_stopped);
            return self.say_the_end(at, left.id, left.turn, state, gave);
        }
        let open = self.steps.iter().find(|step| step.id == *id);
        let Some((tool, agent)) = open.map(|step| (step.tool.clone(), step.agent.clone())) else {
            return self.says_how_it_went(at, id, state, gave);
        };
        self.asks_answered_there(at, id, &tool, agent.as_deref(), state);
        if agent.is_none() {
            self.step_ended = self.step_ended.max(Some(at));
        }
        self.step_ends(at, id, state, gave);
        if let Some(call) = self.ended.back_mut().filter(|call| call.id == *id) {
            call.how = HowItWent::ToldByItsFile;
        }
    }

    /// Its hook said before that it is over, and not how.
    fn says_how_it_went(&mut self, at: SaidAt, id: &ItemKey, state: StepState, gave: StepDetail) {
        let call = self.ended.iter_mut().rfind(|call| call.id == *id);
        let Some(EndedCall { how, .. }) = call else {
            return;
        };
        let HowItWent::OpenIn(turn) = std::mem::replace(how, HowItWent::ToldByItsFile) else {
            return;
        };
        let end = Said::Step {
            of: id.clone(),
            turn,
            what: None,
            state,
            detail: gave,
        };
        self.say(at, end);
    }

    fn step_over(&mut self, at: SaidAt, id: &ItemKey, state: StepState) {
        self.step_ends(at, id, state, StepDetail::default());
    }

    fn step_ends(&mut self, at: SaidAt, id: &ItemKey, state: StepState, gave: StepDetail) {
        if let Some(place) = self.steps.iter().position(|step| step.id == *id) {
            let OpenStep { id: of, turn, .. } = self.steps.remove(place);
            self.say_the_end(at, of, turn, state, gave);
        }
    }

    fn say_the_end(
        &mut self,
        at: SaidAt,
        of: ItemKey,
        turn: ItemKey,
        state: StepState,
        detail: StepDetail,
    ) {
        self.is_over(of.clone(), HowItWent::of(detail.end_tells, &turn));
        let end = Said::Step {
            of,
            turn,
            what: None,
            state,
            detail,
        };
        self.say(at, end);
    }

    fn is_over(&mut self, id: ItemKey, how: HowItWent) {
        if self.ended.len() == MOST_STEPS {
            self.ended.pop_front();
        }
        self.ended.push_back(EndedCall { id, how });
    }

    /// Whether the end of a call says nothing of what runs now: its turn is over, and so nothing was missed.
    fn ends_after_its_turn(&self, tool: &ToolCall, id: &ItemKey) -> bool {
        let is_left = self.run_on.iter().any(|left| left.id == *id);
        tool.by.agent_id.is_none()
            && (is_left || (!self.last_is_open() && self.ended.iter().any(|call| call.id == *id)))
    }

    /// What goes on after its turn ends with the program.
    fn end_of_those_left(&mut self, at: SaidAt) {
        for left in std::mem::take(&mut self.run_on) {
            self.say_the_end(
                at,
                left.id,
                left.turn,
                StepState::Stopped,
                StepDetail::default(),
            );
        }
    }

    /// Whether a call goes on after its turn, and so may end later, or not before the program does.
    pub(super) fn has_left_running(&self) -> bool {
        !self.run_on.is_empty()
    }

    fn turn_at(&mut self, at: SaidAt) -> Option<&mut OwnTurn> {
        self.turns.iter_mut().rfind(|turn| turn.began <= at)
    }

    pub(super) fn last_is_open(&self) -> bool {
        self.turns.back().is_some_and(|turn| turn.over.is_none())
    }

    fn begin(&mut self, began: SaidAt, unheard: Option<ItemKey>) -> ItemKey {
        let turn = self.open_turn(began, unheard);
        // One that a helper was refused in the terminal is told by nothing else.
        self.asks_over(began, |open| open.waits == Waits::InTheTerminal);
        turn
    }

    fn open_turn(&mut self, began: SaidAt, unheard: Option<ItemKey>) -> ItemKey {
        if let Some(last) = self.turns.back_mut().filter(|turn| turn.over.is_none()) {
            last.over = Some(Over {
                at: began,
                reads: None,
            });
        }
        let turn = key("turn", began);
        self.turns.push_back(OwnTurn {
            key: turn.clone(),
            began,
            last_at: began,
            unheard,
            named: None,
            over: None,
        });
        if self.turns.len() > TURNS_KNOWN {
            self.turns.pop_front();
        }
        self.say(began, Said::Works { turn: turn.clone() });
        turn
    }

    /// What was typed before is of `turn` now.
    fn taken_into(&mut self, turn: &ItemKey, Queued { key, at }: Queued) {
        let person = Said::Person {
            of: key,
            turn: Some(turn.clone()),
            text: None,
            written: Written::Elsewhere,
        };
        self.say(at, person);
        let turn = turn.clone();
        self.say(at, Said::WaitsSince { turn, since: at });
    }

    fn person(&mut self, at: SaidAt, of: ItemKey, turn: Option<ItemKey>, text: String) {
        let is_first = |first: &mut String| first.trim() == text.trim();
        let own = self
            .own_words
            .take_if(|own| own.reads(self.run.program, &text));
        let written = if own.is_some() {
            Written::Here
        } else if self.first_message.take_if(is_first).is_some() {
            Written::AtTheStart
        } else {
            Written::Elsewhere
        };
        self.line_is_clear(at);
        let line = of.clone();
        let since = match written {
            Written::AtTheStart => self.handed_at,
            Written::Here | Written::Elsewhere => Some(at),
        };
        let waits = turn.clone().zip(since);
        let person = Said::Person {
            of,
            turn,
            text: Some(text),
            written,
        };
        self.say(at, person);
        if let Some((turn, since)) = waits {
            self.say(at, Said::WaitsSince { turn, since });
        }
        if let Some(own) = own {
            self.said_back(at, own, line);
        }
    }

    fn prompt(&mut self, at: SaidAt, text: String, named: Option<String>) {
        if self.run.program.is_its_own_prompt(&text) {
            return self.goes_on_by_itself(at, named);
        }
        let is_late = self.turns.back().is_some_and(|last| last.began > at);
        if let Some(named) = named.filter(|_| !is_late) {
            let turn = self.turn_by_its_name(at, named);
            return self.person(at, key("prompt", at), Some(turn), text);
        }
        // A turn that began without a message, right after this one was typed.
        let mut turns = self.turns.iter_mut();
        let after = turns.find(|turn| turn.began >= at);
        let missed = after.and_then(|turn| Some((turn.unheard.take()?, turn.key.clone())));
        if let Some((of, turn)) = missed {
            return self.person(at, of, Some(turn), text);
        }
        let of = key("prompt", at);
        let step_ended = self.step_ended;
        let turn = match self.turn_at(at) {
            Some(turn) if is_late => turn.key.clone(),
            Some(OwnTurn { over: None, .. }) => {
                self.person(at, of.clone(), None, text);
                if self.queued.len() == MOST_QUEUED {
                    self.queued.remove(0);
                }
                self.queued.push(Queued { key: of, at });
                return;
            }
            Some(OwnTurn {
                key,
                over: Some(over),
                ..
            }) if at < over.at => {
                if step_ended > Some(at) {
                    key.clone()
                } else {
                    let began = over.at;
                    self.begin(began, None)
                }
            }
            _ => self.begin(at, None),
        };
        self.person(at, of, Some(turn), text);
    }

    /// The program told itself something, such as the end of what ran in the background: a turn may begin
    /// with it, and nobody wrote a message.
    fn goes_on_by_itself(&mut self, at: SaidAt, named: Option<String>) {
        if let Some(begun) = self.turns.iter_mut().find(|turn| turn.began >= at) {
            begun.unheard = None;
            return;
        }
        let is_at_rest = |last: &OwnTurn| last.over.as_ref().is_some_and(|over| over.at <= at);
        if self.turns.back().is_none_or(is_at_rest) {
            if let Some(named) = named {
                self.turn_by_its_name(at, named);
                return;
            }
            self.open_turn(at, None);
            // One helper's end begins it, and another's question stands on.
            let is_own = |open: &OpenAsk| open.agent.is_none();
            self.asks_over(at, |open| {
                open.waits == Waits::InTheTerminal && is_own(open)
            });
        }
    }

    /// A message that is typed while a turn runs may be of that turn, and its name says so.
    fn turn_by_its_name(&mut self, at: SaidAt, named: String) -> ItemKey {
        let mut known = self.turns.iter().rev();
        if let Some(turn) = known.find(|turn| turn.named.as_ref() == Some(&named)) {
            return turn.key.clone();
        }
        let turn = self.begin(at, None);
        if let Some(begun) = self.turns.back_mut() {
            begun.named = Some(named);
        }
        turn
    }

    /// Those of the queue that `is_taken` picks are of `turn`.
    fn take_queued(&mut self, turn: &ItemKey, is_taken: impl Fn(&Queued) -> bool) {
        let taken: Vec<Queued> = self.queued.extract_if(.., |one| is_taken(one)).collect();
        for queued in taken {
            self.taken_into(turn, queued);
        }
    }

    /// The turn that something of the conversation at `at` is of, which begins where none ran.
    fn works(&mut self, at: SaidAt) -> Option<ItemKey> {
        let step_ended = self.step_ended;
        if let Some(turn) = self.turn_at(at) {
            let key = turn.key.clone();
            match &turn.over {
                None => {
                    self.say(at, Said::Works { turn: key.clone() });
                    let took = step_ended.filter(|ended| *ended <= at);
                    self.take_queued(&key, |queued| Some(queued.at) < took);
                    return Some(key);
                }
                Some(over) if at <= over.at => return Some(key),
                Some(_) => {}
            }
        }
        self.begin_unasked(at)
    }

    /// It went on by itself, or the message before it was not heard: nothing tells which.
    fn begin_unasked(&mut self, at: SaidAt) -> Option<ItemKey> {
        if self.gone_at.is_some_and(|gone| at <= gone) {
            return None;
        }
        if self.turns.back().is_some_and(|last| last.began > at) {
            return self.turn_at(at).map(|turn| turn.key.clone());
        }
        if let Some(first) = self.queued.first() {
            // Its end was not heard, and it can still come.
            let ran = self.turns.back().map_or(first.at, |last| last.last_at);
            let began = first.at.max(ran).min(at);
            let turn = self.begin(began, None);
            self.take_queued(&turn, |_| true);
            return Some(turn);
        }
        let of = key("prompt", at);
        let why = WhyMissed::Lost;
        self.say(
            at,
            Said::Missed {
                of: of.clone(),
                why,
            },
        );
        Some(self.begin(at, Some(of)))
    }

    fn turn_named(&mut self, at: SaidAt, named: String, words: &str) -> Option<ItemKey> {
        let mut known = self.turns.iter_mut().rev();
        if let Some(turn) = known.find(|turn| turn.named.as_ref() == Some(&named)) {
            turn.last_at = turn.last_at.max(at);
            let (key, is_open) = (turn.key.clone(), turn.over.is_none());
            if is_open {
                self.works(at);
            }
            return Some(key);
        }
        // The last line of a turn is often told after its end.
        let may_be = |turn: &OwnTurn| match &turn.over {
            None => true,
            Some(Over {
                reads: Some(reads), ..
            }) => reads.contains(words.trim()),
            Some(over) => at <= over.at,
        };
        let mut unnamed = self.turns.iter_mut().filter(|turn| turn.named.is_none());
        let found = unnamed.find(|turn| turn.began <= at && may_be(turn));
        let (key, is_open) = if let Some(turn) = found {
            turn.named = Some(named);
            turn.last_at = turn.last_at.max(at);
            (turn.key.clone(), turn.over.is_none())
        } else {
            let key = self.begin_unasked(at)?;
            let mut turns = self.turns.iter_mut();
            if let Some(turn) = turns.find(|turn| turn.key == key) {
                turn.named.get_or_insert(named);
            }
            (key, false)
        };
        if is_open {
            self.works(at);
        }
        Some(key)
    }

    fn tool(&mut self, at: SaidAt, tool: ToolCall, state: StepState) {
        let id = ItemKey::new(tool.id.clone());
        if state != StepState::Runs && self.ends_after_its_turn(&tool, &id) {
            let gave = StepDetail {
                end_tells: tool.end_tells,
                ..gave(tool.returned)
            };
            return self.call_over(at, &id, state, gave);
        }
        let open = self.steps.iter().find(|step| step.id == id);
        let began_in = open.map(|step| step.turn.clone());
        let turn = match (began_in, &tool.by.agent_id) {
            (Some(turn), None) => {
                self.works(at);
                Some(turn)
            }
            (Some(turn), Some(_)) => Some(turn),
            (None, None) => self.works(at),
            // An agent beside the conversation may go on after the turn that began it.
            (None, Some(_)) => {
                let turn = self.turn_at(at).map(|turn| turn.key.clone());
                turn.or_else(|| self.begin_unasked(at))
            }
        };
        let Some(turn) = turn else {
            return;
        };
        let is_told =
            |call: &EndedCall| call.id == id && matches!(call.how, HowItWent::ToldByItsFile);
        if state != StepState::Runs && self.ended.iter().any(is_told) {
            return;
        }
        self.asks_answered_there(at, &id, &tool.tool, tool.by.agent_id.as_deref(), state);
        let by = helper(&tool.by);
        let what = self
            .run
            .step(&tool.tool, &tool.input, tool.is_of_the_run, by);
        let given = self.run.wanted(&tool.tool, &tool.input);
        let detail = StepDetail {
            given: given.map(Arc::new),
            returned: tool.returned,
            end_tells: tool.end_tells,
            made_its_files: tool.made_its_files,
            folder: tool.folder,
        };
        self.steps.retain(|step| step.id != id);
        if state == StepState::Runs {
            if self.steps.len() == MOST_STEPS {
                self.steps.remove(0);
            }
            self.steps.push(OpenStep {
                id: id.clone(),
                turn: turn.clone(),
                agent: tool.by.agent_id,
                tool: tool.tool,
                is_a_command: what.does == Does::Run,
                given: self.hashes.hash_one(&tool.input),
            });
        } else if tool.by.agent_id.is_none() {
            self.is_over(id.clone(), HowItWent::of(detail.end_tells, &turn));
            self.step_ended = self.step_ended.max(Some(at));
        }
        let step = Said::Step {
            of: id,
            turn,
            what: Some(what),
            state,
            detail,
        };
        self.say(at, step);
    }

    fn stop(
        &mut self,
        at: SaidAt,
        how: Ended,
        reads: Option<String>,
        left_running: Option<RunsOn>,
    ) {
        let left_running = if let Some(said) = left_running {
            self.said_to_run_on = said;
            said
        } else {
            match self.left_running() {
                RunsOn::Nothing => self.said_to_run_on,
                RunsOn::MayBe => RunsOn::MayBe,
            }
        };
        let is_known = self.turn_at(at).is_some_and(|turn| match &turn.over {
            None => true,
            Some(over) => at <= over.at,
        });
        if is_known || self.begin_unasked(at).is_some() {
            self.rests(at, how, reads, left_running);
        }
    }

    fn left_running(&mut self) -> RunsOn {
        self.leave_running(false, |_| true)
    }

    /// Those of the conversation's own open calls that `goes_on` holds for.
    fn leave_running(&mut self, is_stopped: bool, goes_on: impl Fn(&OpenStep) -> bool) -> RunsOn {
        let open = self.steps.iter();
        let open = open.filter(|step| step.agent.is_none() && goes_on(step));
        self.run_on.extend(open.map(|step| LeftRunning {
            id: step.id.clone(),
            turn: step.turn.clone(),
            is_stopped,
        }));
        let too_many = self.run_on.len().saturating_sub(MOST_STEPS);
        self.run_on.drain(..too_many);
        if self.run_on.is_empty() {
            RunsOn::Nothing
        } else {
            RunsOn::MayBe
        }
    }

    fn interrupt(&mut self, at: SaidAt, leaves_commands: bool) {
        let goes_on = |step: &OpenStep| leaves_commands && step.is_a_command;
        let open = self.steps.iter();
        let open = open.filter(|step| step.agent.is_none() && !goes_on(step));
        let stopped: Vec<ItemKey> = open.map(|step| step.id.clone()).collect();
        for id in stopped {
            self.step_over(at, &id, StepState::Stopped);
        }
        let left_running = if leaves_commands {
            self.leave_running(true, goes_on)
        } else {
            RunsOn::Nothing
        };
        self.rests(at, Ended::Stopped, None, left_running);
    }

    fn rests(&mut self, at: SaidAt, how: Ended, reads: Option<String>, left_running: RunsOn) {
        let step_ended = self.step_ended;
        let Some(turn) = self.turn_at(at) else {
            return;
        };
        let key = turn.key.clone();
        let was_open = turn.over.is_none();
        let end_of = |reads: &String| {
            let from = reads.len().saturating_sub(READ_AT_THE_END);
            let end = reads.get(reads.ceil_char_boundary(from)..);
            end.unwrap_or_default().to_owned()
        };
        turn.over = Some(Over {
            at,
            reads: reads.as_ref().map(end_of),
        });
        let last = reads.map_or(LastWords::NotTold, LastWords::Read);
        self.say(
            at,
            Said::Rests {
                turn: key.clone(),
                how,
                last,
                left_running,
            },
        );
        // Nothing tells of a helper that was refused in the terminal, and none is left to wait.
        if left_running == RunsOn::Nothing {
            self.asks_over(at, |open| open.agent.is_some());
            self.steps.retain(|step| step.agent.is_none());
        }
        if !was_open {
            return;
        }
        self.withdraw(|open| open.agent.is_none());
        self.steps.retain(|step| step.agent.is_some());
        self.take_queued(&key, |queued| Some(queued.at) < step_ended);
        // What still waits goes out at once, and no report tells of it.
        if let Some(first) = self.queued.first() {
            let began = first.at.max(at);
            let turn = self.begin(began, None);
            self.take_queued(&turn, |_| true);
        }
    }
}

fn gave(returned: Option<String>) -> StepDetail {
    StepDetail {
        returned,
        ..StepDetail::default()
    }
}

fn key(of: &str, at: SaidAt) -> ItemKey {
    ItemKey::new(format!("{of}-{}", at.as_epoch_micros()))
}

#[cfg(test)]
mod tests;
