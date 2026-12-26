//! From the reports of one run to the words of its conversation. Claude Code names a turn only beside its
//! words, never at its start or end, so the time a report was made at says which turn it is of. Every
//! report can be lost, and one can be heard after a later one.

mod own_words;
mod stands;

use std::collections::VecDeque;
use std::hash::{BuildHasher as _, RandomState};
use std::sync::Arc;

use agent_talk::{
    AnsweredAt, Ask, AskEnd, Earlier, Ended, FailedBy, GivenArguments, Heard, HelperAgent, ItemKey,
    LastWords, Part, PartPlace, RightToAnswer, RunsOn, Said, SaidAt, StepDetail, StepState,
    WhyMissed, Written,
};

use serde_json::{Map, Value};

use super::report::{By, Named, Report, Request, ToolCall};
use super::request::AnswerForm;
use super::steps::{OfRun, brief, returned, step};
use crate::tool_words::wanted;
use own_words::OwnWords;
pub(super) use stands::Stands;

/// A report is late by a turn or two at most.
const TURNS_KNOWN: usize = 8;
/// Of the last words of a turn, whose last line may come after them.
const READ_AT_THE_END: usize = 64 * 1024;
/// A helper's may never end. The oldest is forgotten first, and its question then names no step.
const MOST_STEPS: usize = 256;
/// Those that wait in the terminal among them. The oldest is taken for over first.
const MOST_ASKS: usize = 64;
const MOST_QUEUED: usize = 256;
/// Of the arguments of one question, as whoever judges it gets them. A note is a tenth of it.
const JUDGED_BYTES: usize = 256 * 1024;
/// Of all questions that wait. One more is told without what it asks, and stands in the terminal.
pub(super) const ASKED_BYTES: usize = 6 * 1024 * 1024;

/// What the hook of a request was told to print, or that it prints nothing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Reply {
    LetGo,
    Refused,
    NotTaken,
}

/// Where a request can be answered, by the way it came.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Waits {
    ForUs,
    InTheTerminal,
}

struct OwnTurn {
    key: ItemKey,
    began: SaidAt,
    /// The latest report that is of it for certain.
    last_at: SaidAt,
    /// What stands for a message that was not heard, for one that comes late.
    unheard: Option<ItemKey>,
    /// Claude Code's own name of it.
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
    /// What it was given, by its hash under this run's own key.
    given: u64,
}

struct OpenAsk {
    id: ItemKey,
    agent: Option<String>,
    tool: String,
    step: Option<ItemKey>,
    waits: Waits,
    /// What is held of it, here and for whoever shows it.
    bytes: usize,
}

pub(super) struct Runner {
    run: OfRun,
    /// When it last named what it runs with.
    named_at: Option<SaidAt>,
    /// The words it was started with, until they were heard.
    first_message: Option<String>,
    own_words: Option<OwnWords>,
    stands: Stands,
    /// It asks for something that no question here is.
    may_ask: bool,
    turns: VecDeque<OwnTurn>,
    queued: Vec<Queued>,
    /// When a call of the conversation last ended: Claude then takes what is queued.
    step_ended: Option<SaidAt>,
    steps: Vec<OpenStep>,
    asks: Vec<OpenAsk>,
    /// Those that waited for us and are over, whose hooks wait still.
    withdrawn: Vec<ItemKey>,
    gone_at: Option<SaidAt>,
    hashes: RandomState,
    say: Vec<Heard>,
}

impl Runner {
    pub(super) fn new(run: OfRun, first_message: Option<String>) -> Self {
        Self {
            run,
            named_at: None,
            first_message,
            own_words: None,
            stands: Stands::NotHeard,
            may_ask: false,
            turns: VecDeque::new(),
            queued: Vec::new(),
            step_ended: None,
            steps: Vec::new(),
            asks: Vec::new(),
            withdrawn: Vec::new(),
            gone_at: None,
            hashes: RandomState::new(),
            say: Vec::new(),
        }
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
        turns.chain(queued).chain(steps).chain(asks).sum()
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

    /// What a report names beside what it tells. One that comes late names what was so before.
    pub(super) fn named(&mut self, at: SaidAt, Named { mode, model }: Named) {
        if (mode.is_some() || model.is_some()) && self.named_at <= Some(at) {
            self.named_at = Some(at);
            self.say(at, Said::RunsWith { mode, model });
        }
    }

    pub(super) fn hear(&mut self, at: SaidAt, report: Report) {
        self.hear_what_it_says(at, report);
        if self.gone_at < Some(at) {
            self.stand();
        }
    }

    fn hear_what_it_says(&mut self, at: SaidAt, report: Report) {
        match report {
            Report::SessionStart { source } => {
                let earlier = match source.as_deref() {
                    Some("resume" | "fork") => Earlier::NotHeard,
                    _ => Earlier::Nothing,
                };
                self.say(at, Said::Open(earlier));
            }
            Report::UserPromptSubmit { prompt } => self.prompt(at, prompt),
            Report::MessageDisplay {
                turn_id,
                message_id,
                index,
                r#final,
                delta,
            } => {
                let turn = self.turn_named(at, turn_id, &delta);
                let place = if r#final {
                    PartPlace::Last
                } else {
                    PartPlace::Within
                };
                if let Some(turn) = turn {
                    let part = Part {
                        number: index,
                        place,
                    };
                    let words = Said::Words {
                        of: ItemKey::new(message_id),
                        turn,
                        part,
                        text: delta,
                    };
                    self.say(at, words);
                }
            }
            Report::PreToolUse(tool) => self.tool(at, tool, StepState::Runs),
            Report::PostToolUse(tool) => self.tool(at, tool, StepState::Done),
            Report::PostToolUseFailure(tool) => {
                let state = match tool.is_interrupt {
                    Some(true) => StepState::Stopped,
                    _ => StepState::Failed,
                };
                self.tool(at, tool, state);
            }
            // Its hook came by the other way, as nobody can answer it here.
            Report::PermissionRequest(request) => {
                let id = key("ask", at);
                self.ask(at, id, request, Waits::InTheTerminal);
            }
            Report::Notification { notification_type } => {
                self.notice(at, notification_type.as_deref());
            }
            Report::Stop {
                last_assistant_message,
                background_tasks,
            } => {
                // The list is there and empty when nothing goes on.
                let left_running = match background_tasks {
                    Some(tasks) if tasks.is_empty() => RunsOn::Nothing,
                    _ => RunsOn::MayBe,
                };
                self.stop(at, Ended::Whole, last_assistant_message, left_running);
            }
            Report::StopFailure { error } => {
                let by = error.as_deref().map_or(FailedBy::Unknown, failed_by);
                self.stop(at, Ended::Failed { by }, None, RunsOn::MayBe);
            }
            Report::Interrupt {} => self.interrupt(at),
            Report::SessionEnd {} => self.gone(at),
        }
    }

    /// None for a form nobody here can answer. The person is asked all the same, in the terminal.
    pub(super) fn ask(
        &mut self,
        at: SaidAt,
        id: ItemKey,
        request: Request,
        waits: Waits,
    ) -> Option<AnswerForm> {
        let Request {
            tool_name: tool,
            tool_input: input,
            cwd,
            by,
        } = request;
        if by.agent_id.is_none() {
            self.works(at);
            self.stand();
        }
        let Some(what) = wanted(&tool, &input, &self.run.folder) else {
            self.say(at, Said::AsksElsewhere);
            return None;
        };
        let agent = by.agent_id.as_deref();
        let of = self.step_asked_for(&tool, self.hashes.hash_one(&input), agent);
        // Its step may have ended while this was on its way.
        let may_be_over = of.is_none() && agent.is_none() && self.step_ended > Some(at);
        let waits = if may_be_over {
            Waits::InTheTerminal
        } else {
            waits
        };
        let what = Arc::new(what);
        let arguments = arguments(&input);
        let brief = brief(&what, || step(&tool, &input, &self.run, None));
        let form = AnswerForm::of(input, Arc::clone(&what));
        let copies = if form.input.is_empty() { 1 } else { 2 };
        let bytes = copies * what.bytes() + brief.bytes() + arguments.json.len();
        if self.asks.iter().map(|open| open.bytes).sum::<usize>() + bytes > ASKED_BYTES {
            self.say(at, Said::AsksElsewhere);
            return None;
        }
        let ask = Ask {
            answered: match waits {
                Waits::ForUs => AnsweredAt::Here(RightToAnswer::of(id.clone())),
                Waits::InTheTerminal => AnsweredAt::Elsewhere(id.clone()),
            },
            step: of.clone(),
            helper: helper(&by),
            elsewhere: cwd.filter(|folder| !self.run.folder.holds(folder)),
            is_atlas: self.run.is_atlas(&tool),
            tool: tool.clone(),
            arguments: Arc::new(arguments),
            brief,
            what,
        };
        if self.asks.len() == MOST_ASKS {
            let oldest = self.asks.first().map(|open| open.id.clone());
            self.asks_over(at, |open| Some(&open.id) == oldest.as_ref());
        }
        self.asks.push(OpenAsk {
            id,
            agent: by.agent_id,
            tool,
            step: of,
            waits,
            bytes,
        });
        self.say(at, Said::Asks(ask));
        (waits == Waits::ForUs).then_some(form)
    }

    /// The hook of `ask` ended.
    pub(super) fn answered(&mut self, at: SaidAt, ask: &ItemKey, reply: Reply) {
        let Some(place) = self.asks.iter().position(|open| open.id == *ask) else {
            return;
        };
        let open = self.asks.remove(place);
        let how = match reply {
            Reply::LetGo | Reply::Refused => AskEnd::Answered,
            Reply::NotTaken => AskEnd::Unknown,
        };
        self.ask_over(at, open.id, how);
        if let Some(id) = open.step.filter(|_| reply == Reply::Refused) {
            self.step_over(at, &id, StepState::Refused);
        }
    }

    /// The person went on in the terminal, where these questions still stand.
    pub(super) fn left_to_the_terminal(&mut self, at: SaidAt, asks: &[ItemKey]) {
        self.asks_over(at, |open| asks.contains(&open.id));
        if !asks.is_empty() {
            self.say(at, Said::AsksElsewhere);
        }
    }

    /// Claude Code took its hook back, as it was answered there.
    pub(super) fn taken_back(&mut self, at: SaidAt, ask: &ItemKey) {
        self.asks_over(at, |open| open.id == *ask);
    }

    pub(super) fn gone(&mut self, at: SaidAt) {
        self.gone_at = Some(at);
        self.queued.clear();
        self.steps.clear();
        self.withdraw(|_| true);
        if let Some(turn) = self.turns.back_mut().filter(|turn| turn.over.is_none()) {
            turn.over = Some(Over { at, reads: None });
        }
        self.say(at, Said::Gone);
        self.stands = Stands::Gone;
    }

    fn ask_over(&mut self, at: SaidAt, ask: ItemKey, how: AskEnd) {
        self.say(at, Said::AskOver { ask, how });
    }

    /// What was asked and is over, of which whoever hears of its turn needs no word.
    fn withdraw(&mut self, is_over: impl Fn(&OpenAsk) -> bool) -> Vec<OpenAsk> {
        let over: Vec<OpenAsk> = self.asks.extract_if(.., |open| is_over(open)).collect();
        let waited = over.iter().filter(|open| open.waits == Waits::ForUs);
        self.withdrawn.extend(waited.map(|open| open.id.clone()));
        over
    }

    fn asks_over(&mut self, at: SaidAt, is_over: impl Fn(&OpenAsk) -> bool) {
        for open in self.withdraw(is_over) {
            self.ask_over(at, open.id, AskEnd::Elsewhere);
        }
    }

    fn step_asked_for(&self, tool: &str, given: u64, agent: Option<&str>) -> Option<ItemKey> {
        let mut same = self.steps.iter().filter(|step| {
            step.tool == tool && step.given == given && step.agent.as_deref() == agent
        });
        let one = same.next()?;
        same.next().is_none().then(|| one.id.clone())
    }

    fn step_over(&mut self, at: SaidAt, id: &ItemKey, state: StepState) {
        if let Some(place) = self.steps.iter().position(|step| step.id == *id) {
            let OpenStep { id: of, turn, .. } = self.steps.remove(place);
            self.say(
                at,
                Said::Step {
                    of,
                    turn,
                    what: None,
                    state,
                    detail: StepDetail::default(),
                },
            );
        }
    }

    fn turn_at(&mut self, at: SaidAt) -> Option<&mut OwnTurn> {
        self.turns.iter_mut().rfind(|turn| turn.began <= at)
    }

    fn last_is_open(&self) -> bool {
        self.turns.back().is_some_and(|turn| turn.over.is_none())
    }

    fn begin(&mut self, began: SaidAt, unheard: Option<ItemKey>) -> ItemKey {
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
        // One that a helper was refused in the terminal is told by nothing else.
        self.asks_over(began, |open| open.waits == Waits::InTheTerminal);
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
    }

    fn person(&mut self, at: SaidAt, of: ItemKey, turn: Option<ItemKey>, text: String) {
        let is_first = |first: &mut String| first.trim() == text.trim();
        let own = self.own_words.take_if(|own| own.reads(&text));
        let written = if own.is_some() {
            Written::Here
        } else if self.first_message.take_if(is_first).is_some() {
            Written::AtTheStart
        } else {
            Written::Elsewhere
        };
        self.line_is_clear(at);
        let line = of.clone();
        let person = Said::Person {
            of,
            turn,
            text: Some(text),
            written,
        };
        self.say(at, person);
        if let Some(own) = own {
            self.said_back(at, own, line);
        }
    }

    fn prompt(&mut self, at: SaidAt, text: String) {
        // A turn that began without a message, right after this one was typed.
        let mut turns = self.turns.iter_mut();
        let after = turns.find(|turn| turn.began >= at);
        let missed = after.and_then(|turn| Some((turn.unheard.take()?, turn.key.clone())));
        if let Some((of, turn)) = missed {
            return self.person(at, of, Some(turn), text);
        }
        let of = key("prompt", at);
        let step_ended = self.step_ended;
        let is_late = self.turns.back().is_some_and(|last| last.began > at);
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
        let id = ItemKey::new(tool.tool_use_id);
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
        self.asks_answered_there(at, &id, &tool.tool_name, tool.by.agent_id.as_deref(), state);
        let what = step(
            &tool.tool_name,
            &tool.tool_input,
            &self.run,
            helper(&tool.by),
        );
        let given = wanted(&tool.tool_name, &tool.tool_input, &self.run.folder);
        let detail = StepDetail {
            given: given.map(Arc::new),
            returned: tool.error.or_else(|| tool.tool_response.map(returned)),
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
                tool: tool.tool_name,
                given: self.hashes.hash_one(&tool.tool_input),
            });
        } else if tool.by.agent_id.is_none() {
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

    /// Nothing tells that a question was answered in the terminal but what its agent does next: that its
    /// step ended, or for a helper, whose turn has no end of its own, any step at all.
    fn asks_answered_there(
        &mut self,
        at: SaidAt,
        step: &ItemKey,
        tool: &str,
        agent: Option<&str>,
        state: StepState,
    ) {
        self.asks_over(at, |open| {
            let is_of_it = match (&open.step, open.waits) {
                (Some(asked), _) => asked == step,
                (None, Waits::InTheTerminal) => true,
                (None, Waits::ForUs) => open.tool == tool,
            };
            let has_gone_on = match open.waits {
                Waits::ForUs => is_of_it && state != StepState::Runs,
                Waits::InTheTerminal => is_of_it || open.agent.is_some(),
            };
            open.agent.as_deref() == agent && has_gone_on
        });
    }

    fn notice(&mut self, at: SaidAt, kind: Option<&str>) {
        match kind {
            Some("permission_prompt" | "agent_needs_input" | "elicitation_dialog")
                if self.asks.is_empty() =>
            {
                self.say(at, Said::AsksElsewhere);
            }
            // It waits for a message, so its turn ended and nothing told how.
            Some("idle_prompt") if self.last_is_open() => {
                self.rests(at, Ended::NotTold, None, RunsOn::MayBe);
            }
            _ => {}
        }
    }

    fn stop(&mut self, at: SaidAt, how: Ended, reads: Option<String>, left_running: RunsOn) {
        let is_known = self.turn_at(at).is_some_and(|turn| match &turn.over {
            None => true,
            Some(over) => at <= over.at,
        });
        if is_known || self.begin_unasked(at).is_some() {
            self.rests(at, how, reads, left_running);
        }
    }

    fn interrupt(&mut self, at: SaidAt) {
        let open = self.steps.iter().filter(|step| step.agent.is_none());
        let stopped: Vec<ItemKey> = open.map(|step| step.id.clone()).collect();
        for id in stopped {
            self.step_over(at, &id, StepState::Stopped);
        }
        self.rests(at, Ended::Stopped, None, RunsOn::Nothing);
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

fn arguments(input: &Map<String, Value>) -> GivenArguments {
    let mut json = serde_json::to_string(input).unwrap_or_default();
    let is_cut = json.is_empty() || json.len() > JUDGED_BYTES;
    json.truncate(json.floor_char_boundary(JUDGED_BYTES));
    GivenArguments { json, is_cut }
}

fn key(of: &str, at: SaidAt) -> ItemKey {
    ItemKey::new(format!("{of}-{}", at.as_epoch_micros()))
}

fn failed_by(error: &str) -> FailedBy {
    match error {
        "rate_limit" => FailedBy::RateLimit,
        "authentication_failed" => FailedBy::SignIn,
        "oauth_org_not_allowed" => FailedBy::NotAllowed,
        "account_on_hold" => FailedBy::AccountOnHold,
        "billing_error" => FailedBy::Billing,
        "invalid_request" => FailedBy::Request,
        "model_not_found" => FailedBy::NoSuchModel,
        "server_error" => FailedBy::Server,
        "max_output_tokens" => FailedBy::TooLong,
        "cloud_credential_error" => FailedBy::CloudSignIn,
        _ => FailedBy::Unknown,
    }
}

fn helper(by: &By) -> Option<HelperAgent> {
    Some(HelperAgent {
        id: ItemKey::new(by.agent_id.clone()?),
        name: by.agent_type.clone(),
    })
}

#[cfg(test)]
mod tests;
