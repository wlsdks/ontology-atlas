//! From the reports of one run to the words of its conversation. Claude Code names a turn only beside its
//! words, never at its start or end, so the time a report was made at says which turn it is of. Every
//! report can be lost, and one can be heard after a later one.

use std::collections::VecDeque;
use std::sync::Arc;

use agent_talk::{
    AnsweredAt, Ask, AskEnd, Earlier, Ended, FailedBy, Heard, HelperAgent, ItemKey, LastWords,
    Part, PartPlace, RightToAnswer, RunsOn, Said, SaidAt, StepDetail, StepState, WhyMissed,
    Written,
};
use serde_json::{Map, Value};

use super::report::{By, Report, Request, ToolCall};
use super::request::AnswerForm;
use super::steps::{brief, returned, step};
use crate::tool_words::{WorkFolder, wanted};

/// A report is late by a turn or two at most.
const TURNS_KNOWN: usize = 8;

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
    text: String,
}

/// A call that has not ended, to find which one a request is for: the request does not say.
struct OpenStep {
    id: ItemKey,
    turn: ItemKey,
    agent: Option<String>,
    tool: String,
    input: Map<String, Value>,
}

struct OpenAsk {
    id: ItemKey,
    agent: Option<String>,
    step: Option<ItemKey>,
    waits: Waits,
}

pub(super) struct Runner {
    folder: WorkFolder,
    /// The words it was started with, until they were heard.
    first_message: Option<String>,
    turns: VecDeque<OwnTurn>,
    queued: Vec<Queued>,
    /// When a call of the conversation last ended: Claude then takes what is queued.
    step_ended: Option<SaidAt>,
    steps: Vec<OpenStep>,
    asks: Vec<OpenAsk>,
    gone_at: Option<SaidAt>,
    say: Vec<Heard>,
}

impl Runner {
    pub(super) const fn new(folder: WorkFolder, first_message: Option<String>) -> Self {
        Self {
            folder,
            first_message,
            turns: VecDeque::new(),
            queued: Vec::new(),
            step_ended: None,
            steps: Vec::new(),
            asks: Vec::new(),
            gone_at: None,
            say: Vec::new(),
        }
    }

    /// All that is to be said since it was last taken.
    pub(super) fn said(&mut self) -> Vec<Heard> {
        std::mem::take(&mut self.say)
    }

    fn say(&mut self, at: SaidAt, said: Said) {
        self.say.push(Heard { at, said });
    }

    pub(super) fn missed(&mut self, at: SaidAt, why: WhyMissed) {
        let of = key("missed", at);
        self.say(at, Said::Missed { of, why });
    }

    pub(super) fn hear(&mut self, at: SaidAt, report: Report) {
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
        }
        let Some(what) = wanted(&tool, &input, &self.folder) else {
            self.say(at, Said::AsksElsewhere);
            return None;
        };
        let of = self.step_asked_for(&tool, &input, by.agent_id.as_deref());
        let what = Arc::new(what);
        let ask = Ask {
            answered: match waits {
                Waits::ForUs => AnsweredAt::Here(RightToAnswer::of(id.clone())),
                Waits::InTheTerminal => AnsweredAt::Elsewhere(id.clone()),
            },
            step: of.clone(),
            helper: helper(&by),
            elsewhere: cwd.filter(|folder| !self.folder.holds(folder)),
            brief: brief(&what, || step(&tool, &input, &self.folder, None)),
            what: Arc::clone(&what),
        };
        self.asks.push(OpenAsk {
            id,
            agent: by.agent_id,
            step: of,
            waits,
        });
        self.say(at, Said::Asks(ask));
        (waits == Waits::ForUs).then_some(AnswerForm { input, what })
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
        self.asks.clear();
        if let Some(turn) = self.turns.back_mut().filter(|turn| turn.over.is_none()) {
            turn.over = Some(Over { at, reads: None });
        }
        self.say(at, Said::Gone);
    }

    fn ask_over(&mut self, at: SaidAt, ask: ItemKey, how: AskEnd) {
        self.say(at, Said::AskOver { ask, how });
    }

    fn asks_over(&mut self, at: SaidAt, is_over: impl Fn(&OpenAsk) -> bool) {
        let over: Vec<OpenAsk> = self.asks.extract_if(.., |open| is_over(open)).collect();
        for open in over {
            self.ask_over(at, open.id, AskEnd::Elsewhere);
        }
    }

    fn step_asked_for(
        &self,
        tool: &str,
        input: &Map<String, Value>,
        agent: Option<&str>,
    ) -> Option<ItemKey> {
        let mut same = self.steps.iter().filter(|step| {
            step.tool == tool && step.input == *input && step.agent.as_deref() == agent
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
        turn
    }

    fn person(&mut self, at: SaidAt, of: ItemKey, turn: Option<ItemKey>, text: String) {
        let is_first = |first: &mut String| first.trim() == text.trim();
        let written = if self.first_message.take_if(is_first).is_some() {
            Written::AtTheStart
        } else {
            Written::Elsewhere
        };
        let person = Said::Person {
            of,
            turn,
            text,
            written,
        };
        self.say(at, person);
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
                self.person(at, of.clone(), None, text.clone());
                self.queued.push(Queued { key: of, at, text });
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
        for Queued { key, at, text } in taken {
            self.person(at, key, Some(turn.clone()), text);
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
        self.asks_in_the_terminal_over(at, &id, tool.by.agent_id.as_deref());
        let what = step(
            &tool.tool_name,
            &tool.tool_input,
            &self.folder,
            helper(&tool.by),
        );
        let given = wanted(&tool.tool_name, &tool.tool_input, &self.folder);
        let detail = StepDetail {
            given: given.map(Arc::new),
            returned: tool.error.or_else(|| tool.tool_response.map(returned)),
        };
        self.steps.retain(|step| step.id != id);
        if state == StepState::Runs {
            self.steps.push(OpenStep {
                id: id.clone(),
                turn: turn.clone(),
                agent: tool.by.agent_id,
                tool: tool.tool_name,
                input: tool.tool_input,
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

    /// Nothing tells that such a question was answered but what its agent does next.
    fn asks_in_the_terminal_over(&mut self, at: SaidAt, step: &ItemKey, agent: Option<&str>) {
        self.asks_over(at, |open| {
            open.waits == Waits::InTheTerminal
                && open.agent.as_deref() == agent
                && open.step.as_ref().is_none_or(|asked| asked == step)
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
        turn.over = Some(Over {
            at,
            reads: reads.clone(),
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
        self.asks.retain(|open| open.agent.is_some());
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
