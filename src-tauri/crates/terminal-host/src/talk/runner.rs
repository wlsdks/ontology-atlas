//! From the reports of one run to the words of its conversation. Claude Code names a turn only beside its
//! words, never at its start or end, so the time a report was made at says which turn it is of. Every
//! report can be lost, and one can be heard after a later one.

mod asks;
mod judged;
mod own_words;
mod sessions;
mod stands;

use std::collections::VecDeque;
use std::hash::{BuildHasher as _, RandomState};
use std::sync::Arc;

use agent_talk::{
    Earlier, Ended, FailedBy, Heard, ItemKey, LastWords, Part, PartPlace, RunsOn, Said, SaidAt,
    StepDetail, StepState, WhyMissed, Written,
};

use super::report::{Named, Report, ToolCall, is_idle, left_running};
use super::steps::{OfRun, returned, step};
use crate::tool_words::wanted;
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

pub(super) struct Runner {
    run: OfRun,
    /// When it last named what it runs with.
    named_at: Option<SaidAt>,
    session: Session,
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
            session: Session::default(),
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

    /// A question of the agent's that nobody here can show. It stands in the terminal all the same.
    pub(super) fn ask_not_seen(&mut self, at: SaidAt) {
        self.missed(at, WhyMissed::Unreadable);
        self.say(at, Said::AsksElsewhere);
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
        if !matches!(report, Report::SessionEnd {}) {
            self.run.begins = None;
        }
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
            // Claude goes on without it, so its reason stands where that of a failure does.
            Report::PermissionDenied(mut tool) => {
                tool.error = tool.reason.take();
                self.tool(at, tool, StepState::Failed);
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
                let left_running = left_running(background_tasks.as_deref());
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
            tool.mcp_server.as_ref(),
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

    fn notice(&mut self, at: SaidAt, kind: Option<&str>) {
        match kind {
            Some("permission_prompt" | "agent_needs_input" | "elicitation_dialog")
                if self.asks.is_empty() =>
            {
                self.say(at, Said::AsksElsewhere);
            }
            // It waits for a message, so its turn ended and nothing told how.
            kind if is_idle(kind) && self.last_is_open() => {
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

#[cfg(test)]
mod tests;
