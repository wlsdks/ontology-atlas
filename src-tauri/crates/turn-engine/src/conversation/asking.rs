//! A question on its way: to the judge, then perhaps to a person, and back to the agent.

use std::sync::Arc;

use super::Conversation;
use super::cards::{
    AllowedBy, Answered, AskBecause, AskId, AskState, Asked, CallDoes, Card, Closing, Judged,
    Ruling, Subject, ToldTool, allow_once, kind_of,
};
use super::effect::{Effect, LogNote};
use super::modes::LastingAllow;
use super::remark::{Refusal, Remark};
use super::turn::TurnId;
use super::view::Change;
use crate::limits::OPEN_QUESTIONS;
use crate::protocol::question::Question;
use agent_programs::AskedFor;
use agent_protocol::{Json, OptionId, OptionKind};
use turn_judge::Asking;

impl Conversation {
    pub(super) fn asked(&mut self, question: Arc<Question>) {
        let turn = self.turn.as_ref();
        let is_stopping = turn.is_some_and(super::turn::Turn::is_stopping);
        // One of another conversation of the program is judged by no turn of this one.
        let is_of_this = question.request.session_id == self.view().session;
        let turn = turn.filter(|_| is_of_this).map(|turn| turn.id);
        let is_one_too_many = self.asks.open_where(|_| true).len() >= OPEN_QUESTIONS;
        let id = self
            .asks
            .add(question.id.clone(), turn, Arc::clone(&question));
        if is_stopping {
            // The program went on past the stop, and `cancelled` alone does not stop a turn.
            return self.cancel_at_agent();
        }
        if is_one_too_many {
            self.log(LogNote::TooManyQuestions);
            return self.refuse_at_agent(id, Closing::Refused);
        }
        if self.has_no_program() {
            // It is being ended, and takes no answer any more.
            return self.close_ask(id, Closing::ProgramEnded);
        }
        self.effects.push_back(Effect::Judge(Asked {
            id,
            turn,
            mode: self.view().mode.clone(),
            question,
        }));
    }

    /// Whether the judge's answer to it is still waited for.
    pub(crate) fn is_judging(&self, id: AskId) -> bool {
        matches!(self.asks.state(id), Some(AskState::Judging(_)))
    }

    /// What an answer to it would find now; `None` while the judge's is waited for.
    pub(crate) fn found_closed(&self, id: AskId) -> Option<Answered> {
        match self.asks.state(id) {
            None => Some(Answered::NotAsked),
            Some(AskState::Judging(_)) => None,
            Some(AskState::Open { .. }) => Some(Answered::LeftToPerson),
            Some(AskState::Closed(how)) => Some(Answered::AlreadySo(*how)),
        }
    }

    /// The judge's answer to [`Effect::Judge`]. An allow that opens a card all the same says
    /// [`Answered::LeftToPerson`].
    pub fn judged(&mut self, id: AskId, judged: Judged) -> Answered {
        let Some(ask) = self.asks.get_mut(id) else {
            return Answered::NotAsked;
        };
        let turn = ask.turn;
        let question = match &ask.state {
            AskState::Judging(question) => Arc::clone(question),
            AskState::Open { .. } => return Answered::LeftToPerson,
            AskState::Closed(how) => return Answered::AlreadySo(*how),
        };
        let Judged {
            subject,
            does,
            ruling,
        } = judged;
        let is_answerable = question.request.options.iter().flatten().next().is_some();
        let ruling = match ruling {
            // Nobody could answer its card, so the program would wait for ever.
            Ruling::Allow(_) | Ruling::AskPerson(_) if !is_answerable => {
                Ruling::Refuse(Some(Refusal {
                    subject: subject.clone(),
                    because: None,
                }))
            }
            ruling => ruling,
        };
        let is_allow = matches!(ruling, Ruling::Allow(_));
        let because = match ruling {
            Ruling::Refuse(told) => {
                self.refuse_at_agent(id, Closing::Refused);
                self.write_steps();
                if let Some(refusal) = told {
                    self.add_remark(Remark::RefusedByRule { refusal });
                }
                self.tell_standing();
                return Answered::Taken;
            }
            Ruling::Allow(by) => {
                let is_off = by == AllowedBy::Setting && self.modes.asking == Asking::EveryWrite;
                if let Some(option) = allow_once(&question, by).filter(|_| !is_off) {
                    self.allow(id, &question, option.clone(), &subject, does);
                    if let Some(remark) = by.remark(&subject) {
                        self.add_remark(remark);
                    }
                    if by == AllowedBy::Setting {
                        let because = AskBecause::Permission;
                        let question = self.card(id, turn, &question, subject, does, because);
                        self.publish(Change::AppliedUnasked { question });
                    }
                    return Answered::Taken;
                }
                AskBecause::Permission
            }
            Ruling::AskPerson(because) => because,
        };
        let card = self.card(id, turn, &question, subject, does, because);
        if let Some(ask) = self.asks.get_mut(id) {
            ask.state = AskState::Open {
                question,
                card: Arc::clone(&card),
            };
        }
        self.publish(Change::CardOpened { card });
        self.tell_standing();
        if is_allow {
            Answered::LeftToPerson
        } else {
            Answered::Taken
        }
    }

    fn card(
        &self,
        id: AskId,
        turn: Option<TurnId>,
        question: &Question,
        subject: Subject,
        does: CallDoes,
        because: AskBecause,
    ) -> Arc<Card> {
        let stated = match &question.asking {
            AskedFor::Stated(stated) => Some(stated),
            AskedFor::Unreadable => None,
        };
        Arc::new(Card {
            id,
            turn,
            call: question.call().and_then(|call| call.tool_call_id.clone()),
            request: question.request.whole.clone(),
            arguments: stated.and_then(|stated| Json::written(&stated.arguments)),
            files: stated.map_or_default(|stated| stated.listed.clone()),
            allowing: self.allowing(question),
            told_tool: stated.and_then(|stated| ToldTool::of(stated.tool.as_ref()?)),
            subject,
            does,
            because,
        })
    }

    /// The person's answer to a card.
    pub fn answer(&mut self, id: AskId, option: Option<&OptionId>) -> Answered {
        let (question, card) = match self.asks.get_mut(id).map(|ask| &ask.state) {
            Some(AskState::Open { question, card }) => (Arc::clone(question), Arc::clone(card)),
            Some(AskState::Closed(how)) => return Answered::AlreadySo(*how),
            Some(AskState::Judging(_)) | None => return Answered::NotAsked,
        };
        let Some(option) = option else {
            self.refuse_at_agent(id, Closing::Refused);
            self.write_steps();
            self.tell_standing();
            return Answered::Taken;
        };
        match kind_of(&question, option) {
            Some(kind) if self.lets_go(kind) => {
                if *kind == OptionKind::AllowAlways {
                    self.modes.lasting_allow = LastingAllow::Given;
                }
                self.allow(id, &question, option.clone(), &card.subject, card.does);
            }
            None | Some(OptionKind::AllowAlways) => return Answered::NotOffered,
            Some(_) => {
                self.client.answer(&question.id, Some(option.clone()));
                self.write_steps();
                self.close_ask(id, Closing::Refused);
            }
        }
        self.tell_standing();
        Answered::Taken
    }

    /// Whether `option` would let the call of an open card go.
    pub(crate) fn would_allow(&self, id: AskId, option: &OptionId) -> bool {
        let Some(AskState::Open { question, .. }) = self.asks.state(id) else {
            return false;
        };
        kind_of(question, option).is_some_and(|kind| self.lets_go(kind))
    }

    /// Whether an answer of this kind lets a call go. A lasting one would answer the next question too, so
    /// there is none while every write asks.
    fn lets_go(&self, kind: &OptionKind) -> bool {
        match kind {
            OptionKind::AllowOnce => true,
            OptionKind::AllowAlways => self.modes.asking == Asking::ByTheRule,
            _ => false,
        }
    }

    fn allowing(&self, question: &Question) -> Vec<OptionId> {
        let options = question.request.options.iter().flatten();
        options
            .filter(|option| self.lets_go(&option.kind))
            .map(|option| option.option_id.clone())
            .collect()
    }

    fn allow(
        &mut self,
        id: AskId,
        question: &Question,
        option: OptionId,
        subject: &Subject,
        does: CallDoes,
    ) {
        self.client.answer(&question.id, Some(option));
        self.write_steps();
        let call = question.call().and_then(|call| call.tool_call_id.as_ref());
        self.allowed.note(call, subject, does);
        self.close_ask(id, Closing::Allowed);
    }

    pub(super) fn refuse_at_agent(&mut self, id: AskId, how: Closing) {
        if let Some(ask) = self.asks.get_mut(id) {
            self.client.answer(&ask.request, None);
        }
        self.close_ask(id, how);
    }

    /// Takes the card down, if there is one. A question nobody saw closes without a word.
    pub(super) fn close_ask(&mut self, id: AskId, how: Closing) {
        let Some(ask) = self.asks.get_mut(id) else {
            return;
        };
        let AskState::Open { card, .. } = std::mem::replace(&mut ask.state, AskState::Closed(how))
        else {
            return;
        };
        self.publish(Change::CardClosed { card: id, how });
        if how == Closing::TakenBack {
            self.add_remark(Remark::QuestionWithdrawn {
                subject: card.subject.clone(),
            });
        }
    }
}
