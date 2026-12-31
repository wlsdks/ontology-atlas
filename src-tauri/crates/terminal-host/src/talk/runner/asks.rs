//! What the agent asks leave for: which step it is of, where it can be answered, and how it is over.

use std::hash::BuildHasher as _;
use std::sync::Arc;

use agent_talk::program::{By, Request};
use agent_talk::{
    AnsweredAt, Ask, AskEnd, HelperAgent, ItemKey, Offer, RightToAnswer, Said, SaidAt, StepState,
};

use super::{OpenStep, Runner};
use crate::judging::CallLetGo;
use crate::talk::answer_form::AnswerForm;
use crate::talk::steps::{Offers, brief};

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
            tool,
            input,
            of_call,
            folder,
            is_of_the_run,
            offers,
            by,
        } = request;
        if by.agent_id.is_none() {
            self.works(at);
            self.stand();
        }
        let Some(what) = self.run.wanted(&tool, &input) else {
            self.say(at, Said::AsksElsewhere);
            return None;
        };
        let agent = by.agent_id.as_deref();
        let of = self.step_asked_for(
            &tool,
            self.hashes.hash_one(of_call.as_ref().unwrap_or(&input)),
            agent,
        );
        // Its step may have ended while this was on its way.
        let may_be_over = of.is_none() && agent.is_none() && self.step_ended > Some(at);
        let waits = if may_be_over {
            Waits::InTheTerminal
        } else {
            waits
        };
        let what = Arc::new(what);
        let offers = match self.run.offers {
            Offers::ArePassedOn => offers,
            Offers::AreLeftOut => Vec::new(),
        };
        let (shown, as_written): (Vec<Offer>, Vec<_>) = offers
            .into_iter()
            .map(|one| (one.shown, one.as_written))
            .unzip();
        let brief = brief(&what, || self.run.step(&tool, &input, is_of_the_run, None));
        let call = of.as_ref().filter(|_| is_of_the_run).map(|id| CallLetGo {
            id: id.as_str().to_owned(),
            tool: tool.clone(),
            input: of_call.unwrap_or_else(|| input.clone()),
        });
        let form = AnswerForm {
            call,
            asked: of.as_ref().map(|id| id.as_str().to_owned()),
            ..AnswerForm::of(input, Arc::clone(&what), as_written)
        };
        let copies = 1 + usize::from(!form.input.is_empty()) + usize::from(form.call.is_some());
        let offers = 2 * shown.iter().map(Offer::bytes).sum::<usize>();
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
            elsewhere: folder.filter(|folder| !self.run.folder.holds(folder)),
            is_atlas: self.run.is_atlas(&tool, is_of_the_run),
            tool: tool.clone(),
            brief,
            what,
            offers: shown,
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

    /// The program took its hook back, as it was answered there.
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

    /// The call that `request` is of, by the program's own name for it, where no other was given the same.
    pub(in crate::talk) fn call_asked_for(&self, request: &Request) -> Option<String> {
        let given = request.of_call.as_ref().unwrap_or(&request.input);
        let given = self.hashes.hash_one(given);
        let step = self.step_asked_for(&request.tool, given, request.by.agent_id.as_deref())?;
        Some(step.as_str().to_owned())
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
