//! A question on its way: to the judge, then perhaps to a person, and back to the agent.

use std::sync::Arc;

use super::Conversation;
use super::cards::{
    AllowedBy, Answered, AskBecause, AskId, AskState, Asked, CallDoes, Card, Closing, Judged,
    Ruling, Subject, allow_once, kind_of,
};
use super::effect::Effect;
use super::modes::Asking;
use super::remark::{Refusal, Remark};
use super::view::Change;
use crate::protocol::question::Question;
use crate::protocol::wire::{OptionId, OptionKind};

impl Conversation {
    pub(super) fn asked(&mut self, question: Arc<Question>) {
        let turn = self.turn.as_ref();
        let is_stopping = turn.is_some_and(super::turn::Turn::is_stopping);
        let turn = turn.map(|turn| turn.id);
        let id = self
            .asks
            .add(question.id.clone(), turn, Arc::clone(&question));
        if is_stopping {
            // The program went on past the stop, and `cancelled` alone does not stop a turn.
            return self.cancel_at_agent();
        }
        self.effects.push_back(Effect::Judge(Asked {
            id,
            turn,
            mode: self.view().mode.clone(),
            question,
        }));
    }

    /// The judge's answer to [`Effect::Judge`].
    pub fn judged(&mut self, id: AskId, judged: Judged) -> Answered {
        let Some(ask) = self.asks.get_mut(id) else {
            return Answered::NotAsked;
        };
        let turn = ask.turn;
        let question = match &ask.state {
            AskState::Judging(question) => Arc::clone(question),
            AskState::Open(_) => return Answered::LeftToPerson,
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
        let because = match ruling {
            Ruling::Refuse(told) => {
                self.refuse_at_agent(id, Closing::Refused);
                self.write_steps();
                if let Some(refusal) = told {
                    self.add_remark(Remark::RefusedByRule(refusal));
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
                    return Answered::Taken;
                }
                AskBecause::Permission
            }
            Ruling::AskPerson(because) => because,
        };
        let card = Arc::new(Card {
            id,
            turn,
            question,
            subject,
            does,
            because,
        });
        if let Some(ask) = self.asks.get_mut(id) {
            ask.state = AskState::Open(Arc::clone(&card));
        }
        self.publish(Change::CardOpened(card));
        self.tell_standing();
        Answered::Taken
    }

    /// The person's answer to a card.
    pub fn answer(&mut self, id: AskId, option: &OptionId) -> Answered {
        let card = match self.asks.get_mut(id).map(|ask| &ask.state) {
            Some(AskState::Open(card)) => Arc::clone(card),
            Some(AskState::Closed(how)) => return Answered::AlreadySo(*how),
            Some(AskState::Judging(_)) | None => return Answered::NotAsked,
        };
        let question = &card.question;
        match kind_of(question, option) {
            None => return Answered::NotOffered,
            Some(OptionKind::AllowOnce | OptionKind::AllowAlways) => {
                self.allow(id, question, option.clone(), &card.subject, card.does);
            }
            Some(_) => {
                self.client.answer(&question.id, Some(option.clone()));
                self.write_steps();
                self.close_ask(id, Closing::Refused);
            }
        }
        self.tell_standing();
        Answered::Taken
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
        let AskState::Open(card) = std::mem::replace(&mut ask.state, AskState::Closed(how)) else {
            return;
        };
        self.publish(Change::CardClosed { card: id, how });
        if how == Closing::TakenBack {
            self.add_remark(Remark::QuestionWithdrawn(card.subject.clone()));
        }
    }
}
