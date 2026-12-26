//! What the agent asks leave for: which step it is of, where it can be answered, and how it is over.

use std::hash::BuildHasher as _;
use std::sync::Arc;

use agent_talk::{
    AnsweredAt, Ask, AskEnd, HelperAgent, ItemKey, Offer, RightToAnswer, Said, SaidAt, StepState,
};
use serde_json::Value;

use super::{OpenStep, Runner};
use crate::judging::AskedOf;
use crate::talk::offers::Offered;
use crate::talk::report::{By, Request};
use crate::talk::request::AnswerForm;
use crate::talk::steps::{Offers, brief, step};
use crate::tool_words::wanted;

/// Those that wait in the terminal among them. The oldest is taken for over first.
const MOST_ASKS: usize = 64;
/// Of all questions that wait. One more is told without what it asks, and stands in the terminal.
pub(in crate::talk) const ASKED_BYTES: usize = 6 * 1024 * 1024;

/// What the hook of a request was told to print, or that it prints nothing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::talk) enum Reply {
    LetGo,
    Refused,
    NotTaken,
}

/// Where a request can be answered, by the way it came.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::talk) enum Waits {
    ForUs,
    InTheTerminal,
}

pub(super) struct OpenAsk {
    pub(super) id: ItemKey,
    pub(super) agent: Option<String>,
    pub(super) tool: String,
    pub(super) step: Option<ItemKey>,
    pub(super) waits: Waits,
    /// What is held of it, here and for whoever shows it.
    pub(super) bytes: usize,
}

impl Runner {
    /// None for a form nobody here can answer. The person is asked all the same, in the terminal.
    pub(in crate::talk) fn ask(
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
            mcp_server,
            permission_suggestions,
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
        let offered = match (self.run.offers, permission_suggestions) {
            (Offers::ArePassedOn, Some(Value::Array(suggested))) => Offered::read(suggested),
            _ => Offered::nothing(),
        };
        let brief = brief(&what, || {
            step(&tool, &input, mcp_server.as_ref(), &self.run, None)
        });
        let form = AnswerForm::of(input, Arc::clone(&what), offered.as_written);
        let copies = if form.input.is_empty() { 1 } else { 2 };
        let offers = 2 * offered.shown.iter().map(Offer::bytes).sum::<usize>();
        let bytes = copies * what.bytes() + brief.bytes() + offers;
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
            is_atlas: self.run.is_atlas(&tool, mcp_server.as_ref()),
            tool: tool.clone(),
            brief,
            what,
            offers: offered.shown,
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
    pub(in crate::talk) fn answered(&mut self, at: SaidAt, ask: &ItemKey, reply: Reply) {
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
    pub(in crate::talk) fn left_to_the_terminal(&mut self, at: SaidAt, asks: &[ItemKey]) {
        self.asks_over(at, |open| asks.contains(&open.id));
        if !asks.is_empty() {
            self.say(at, Said::AsksElsewhere);
        }
    }

    /// Claude Code took its hook back, as it was answered there.
    pub(in crate::talk) fn taken_back(&mut self, at: SaidAt, ask: &ItemKey) {
        self.asks_over(at, |open| open.id == *ask);
    }

    fn ask_over(&mut self, at: SaidAt, ask: ItemKey, how: AskEnd) {
        self.say(at, Said::AskOver { ask, how });
    }

    /// What was asked and is over, of which whoever hears of its turn needs no word.
    pub(super) fn withdraw(&mut self, is_over: impl Fn(&OpenAsk) -> bool) -> Vec<OpenAsk> {
        let over: Vec<OpenAsk> = self.asks.extract_if(.., |open| is_over(open)).collect();
        let waited = over.iter().filter(|open| open.waits == Waits::ForUs);
        self.withdrawn.extend(waited.map(|open| open.id.clone()));
        over
    }

    pub(super) fn asks_over(&mut self, at: SaidAt, is_over: impl Fn(&OpenAsk) -> bool) {
        for open in self.withdraw(is_over) {
            self.ask_over(at, open.id, AskEnd::Elsewhere);
        }
    }

    /// More than one where the same is given twice. Another hook of the person's may have given it something
    /// else since, and then it is of any call of the tool.
    pub(in crate::talk) fn calls_asked_for(&self, request: &Request) -> AskedOf {
        let given = self.hashes.hash_one(&request.tool_input);
        let (tool, agent) = (&request.tool_name, request.by.agent_id.as_deref());
        let named = |step: &OpenStep| step.id.as_str().to_owned();
        let same: Vec<String> = self.steps_given(tool, given, agent).map(named).collect();
        if !same.is_empty() {
            return AskedOf::OneOf(same);
        }
        let of_the_tool = self.steps.iter();
        let of_the_tool =
            of_the_tool.filter(|step| step.tool == *tool && step.agent.as_deref() == agent);
        let of_the_tool: Vec<String> = of_the_tool.map(named).collect();
        if of_the_tool.is_empty() {
            AskedOf::NotKnown
        } else {
            AskedOf::OneOf(of_the_tool)
        }
    }

    fn steps_given(
        &self,
        tool: &str,
        given: u64,
        agent: Option<&str>,
    ) -> impl Iterator<Item = &OpenStep> {
        self.steps.iter().filter(move |step| {
            step.tool == tool && step.given == given && step.agent.as_deref() == agent
        })
    }

    fn step_asked_for(&self, tool: &str, given: u64, agent: Option<&str>) -> Option<ItemKey> {
        let mut same = self.steps_given(tool, given, agent);
        let one = same.next()?;
        same.next().is_none().then(|| one.id.clone())
    }

    /// Nothing tells that a question was answered in the terminal but what its agent does next: that its
    /// step ended, or for a helper, whose turn has no end of its own, any step at all.
    pub(super) fn asks_answered_there(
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
}

pub(super) fn helper(by: &By) -> Option<HelperAgent> {
    Some(HelperAgent {
        id: ItemKey::new(by.agent_id.clone()?),
        name: by.agent_type.clone(),
    })
}
