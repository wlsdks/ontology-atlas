//! The questions that wait, and the one answer each of them takes.

use agent_talk::{
    AnsweredAt, Answers, Ask, AskEnd, Brief, HelperAgent, ItemKey, Leave, Order, RightToAnswer,
    SaidAt,
};

use super::Talk;
use super::view::{AnswerGiven, Answerable, LineBody, OpenAsk};

/// Why nothing was sent.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotAnswered {
    /// It was answered already, here or where the agent asks, or was never asked.
    NotWaiting,
    /// It is no answer to what is asked, which still waits.
    DoesNotFit,
}

/// What the fold knows of a question beside what is shown.
pub(super) struct Asked {
    pub(super) id: ItemKey,
    pub(super) at: SaidAt,
    pub(super) turn: Option<ItemKey>,
    /// Taken by the answer.
    right: Option<RightToAnswer>,
    given: Option<AnswerGiven>,
    step: Option<ItemKey>,
    helper: Option<HelperAgent>,
    brief: Brief,
}

impl Asked {
    pub(super) fn of(ask: Ask, at: SaidAt, turn: Option<ItemKey>) -> (Self, OpenAsk) {
        let id = ask.answered.ask().clone();
        let (answerable, right) = match ask.answered {
            AnsweredAt::Here(right) => (Answerable::Here, Some(right)),
            AnsweredAt::Elsewhere(_) => (Answerable::Elsewhere, None),
        };
        let shown = OpenAsk {
            id: id.clone(),
            asked_at: at.moment(),
            answerable,
            step: ask.step.clone(),
            helper: ask.helper.clone(),
            elsewhere: ask.elsewhere,
            tool: ask.tool,
            is_atlas: ask.is_atlas,
            what: ask.what,
            offers: ask.offers,
        };
        let asked = Self {
            id,
            at,
            turn,
            right,
            given: None,
            step: ask.step,
            helper: ask.helper,
            brief: ask.brief,
        };
        (asked, shown)
    }

    /// What it holds beside what is shown.
    pub(super) fn bytes(&self) -> usize {
        self.brief.bytes()
    }

    pub(super) const fn waits_here(&self) -> bool {
        self.right.is_some()
    }

    pub(super) const fn waits_elsewhere(&self) -> bool {
        self.right.is_none() && self.given.is_none()
    }

    pub(super) fn over(self, how: AskEnd) -> LineBody {
        let answer = match how {
            AskEnd::Answered => self.given.unwrap_or(AnswerGiven::Unknown),
            AskEnd::Elsewhere => AnswerGiven::Elsewhere,
            AskEnd::Unknown => AnswerGiven::Unknown,
        };
        LineBody::Answer {
            step: self.step,
            helper: self.helper,
            asked: self.brief,
            answer,
        }
    }
}

impl Talk {
    /// Whether an answer to `ask` would be taken now.
    pub fn waits_here(&self, ask: &str) -> bool {
        let mut asked = self.asked.iter();
        asked.any(|asked| asked.id.as_str() == ask && asked.waits_here())
    }

    /// `noted` is the proof that the line of this leave is on the disk.
    pub fn let_go<Noted>(
        &mut self,
        ask: &str,
        leave: Leave,
        noted: Noted,
    ) -> Result<Order<Noted>, NotAnswered> {
        let mut shown = self.view().asks.iter();
        let shown = shown.find(|shown| shown.id.as_str() == ask);
        let shown = shown.ok_or(NotAnswered::NotWaiting)?;
        if !shown.what.fits(&leave, shown.offers.len()) {
            return Err(NotAnswered::DoesNotFit);
        }
        let given = match &leave {
            Leave::Once => AnswerGiven::Allowed,
            Leave::AsOffered { offer } => {
                let offer = shown.offers.get(usize::from(*offer)).cloned();
                AnswerGiven::AllowedAsOffered {
                    offer: offer.ok_or(NotAnswered::DoesNotFit)?,
                }
            }
            Leave::Choice { picked } => AnswerGiven::Chose {
                picked: picked.clone(),
            },
        };
        let right = self.take_right(ask, given)?;
        Ok(Order::LetGo {
            right,
            leave,
            noted,
        })
    }

    pub fn refuse<Noted>(
        &mut self,
        ask: &str,
        reason: String,
    ) -> Result<Order<Noted>, NotAnswered> {
        let given = AnswerGiven::Refused {
            reason: reason.clone(),
        };
        let right = self.take_right(ask, given)?;
        Ok(Order::Refuse { right, reason })
    }

    fn take_right(&mut self, ask: &str, given: AnswerGiven) -> Result<RightToAnswer, NotAnswered> {
        let mut asked = self.asked.iter_mut();
        let asked = asked.find(|asked| asked.id.as_str() == ask);
        let asked = asked.ok_or(NotAnswered::NotWaiting)?;
        let right = asked.right.take().ok_or(NotAnswered::NotWaiting)?;
        asked.given = Some(given);
        self.stand();
        Ok(right)
    }

    /// Nothing waits for the person past the end of what asked.
    pub(super) fn close_asks(&mut self, whose: Whose) {
        let how = match self.can.answers {
            Answers::HereOrElsewhere => AskEnd::Elsewhere,
            Answers::HereOnly => AskEnd::Unknown,
        };
        let asked = self.asked.iter();
        let over = asked.filter(|asked| whose == Whose::Everyones || asked.helper.is_none());
        let over: Vec<ItemKey> = over.map(|asked| asked.id.clone()).collect();
        for ask in over {
            self.ask_over(&ask, how);
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Whose {
    /// A helper goes on after the turn that began it.
    TheAgents,
    Everyones,
}
