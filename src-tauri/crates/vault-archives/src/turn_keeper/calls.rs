//! The calls of a turn that did not end yet, and the questions they wait for: from when on each ran for
//! certain. A question does not say which call it is of.

use std::collections::{BTreeMap, BTreeSet};

use agent_undo::{BeforeIt, CallSpan, CallWrites, Until};

/// The calls that a question of Claude Code's can be of.
pub enum AskedOf {
    OneOf(Vec<String>),
    NotKnown,
}

struct Began {
    at_ms: i64,
    writes: CallWrites,
    before_it: BeforeIt,
    is_said_to_be: SaidToBe,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum SaidToBe {
    Running,
    /// Only its end can prove that it ran all the same.
    Refused,
}

struct Question {
    of: BTreeSet<String>,
    may_be_of: MayBeOf,
    answer: Answer,
    /// A call that ended ran from this answer on, so it is no other's.
    is_used: bool,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum MayBeOf {
    TheseAlone,
    /// One that nothing told of as well.
    AnyCall,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Answer {
    NotYet,
    LetGo { at_ms: i64, before_it: BeforeIt },
    Refused,
}

pub(super) struct Calls {
    not_ended: BTreeMap<String, Began>,
    questions: BTreeMap<String, Question>,
}

impl Question {
    fn is_of_alone(&self, call: &str) -> bool {
        self.may_be_of == MayBeOf::TheseAlone && self.of.len() == 1 && self.of.contains(call)
    }
}

impl Calls {
    pub(super) const fn new() -> Self {
        Self {
            not_ended: BTreeMap::new(),
            questions: BTreeMap::new(),
        }
    }

    pub(super) fn keep_only(&mut self, calls: &[String]) {
        self.not_ended.retain(|call, _| calls.contains(call));
        self.questions
            .retain(|_, question| question.of.iter().any(|call| calls.contains(call)));
    }

    pub(super) fn began(
        &mut self,
        call: &str,
        at_ms: i64,
        writes: CallWrites,
        before_it: BeforeIt,
    ) {
        let is_said_to_be = SaidToBe::Running;
        let began = Began {
            at_ms,
            writes,
            before_it,
            is_said_to_be,
        };
        self.not_ended.insert(call.to_owned(), began);
    }

    /// One that was let go by a question of its own is asked about no second time.
    pub(super) fn is_asked(&mut self, question: &str, of: AskedOf) {
        let (mut of, may_be_of): (BTreeSet<String>, _) = match of {
            AskedOf::OneOf(calls) => (calls.into_iter().collect(), MayBeOf::TheseAlone),
            AskedOf::NotKnown => {
                let every = self.not_ended.keys().cloned().collect();
                (every, MayBeOf::AnyCall)
            }
        };
        of.retain(|call| !self.is_let_go_alone(call));
        if of.iter().any(|call| self.not_ended.contains_key(call)) {
            let asked = Question {
                of,
                may_be_of,
                answer: Answer::NotYet,
                is_used: false,
            };
            self.questions.insert(question.to_owned(), asked);
        }
    }

    fn is_let_go_alone(&self, call: &str) -> bool {
        self.questions.values().any(|question| {
            question.is_of_alone(call) && matches!(question.answer, Answer::LetGo { .. })
        })
    }

    pub(super) fn waits(&self, question: &str) -> bool {
        let question = self.questions.get(question);
        question.is_some_and(|question| question.answer == Answer::NotYet)
    }

    pub(super) fn is_let_go(&mut self, question: &str, at_ms: i64, before_it: BeforeIt) {
        self.is_answered(question, Answer::LetGo { at_ms, before_it });
    }

    pub(super) fn is_refused(&mut self, question: &str) {
        self.is_answered(question, Answer::Refused);
    }

    fn is_answered(&mut self, question: &str, answer: Answer) {
        if self.waits(question)
            && let Some(question) = self.questions.get_mut(question)
        {
            question.answer = answer;
        }
    }

    pub(super) fn never_ran(&mut self, call: &str) {
        if let Some(began) = self.not_ended.get_mut(call) {
            began.is_said_to_be = SaidToBe::Refused;
        }
    }

    /// That it ended proves that it ran, whatever was said of it.
    pub(super) fn ended(&mut self, call: &str, at_ms: i64) -> Option<CallSpan> {
        let began = self.not_ended.remove(call)?;
        let span = self.span(call, &began, Until::EndedAt(at_ms));
        self.use_an_answer(call);
        Some(span)
    }

    pub(super) fn open_spans(&self) -> impl Iterator<Item = CallSpan> {
        let calls = self.not_ended.iter();
        calls.map(|(call, began)| self.span(call, began, Until::NotEnded))
    }

    pub(super) fn none_may_run(&self) -> bool {
        self.not_ended
            .keys()
            .all(|call| self.has_not_run_so_far(call))
    }

    pub(super) fn forget_what_never_ran(&mut self) {
        let never_ran: Vec<String> = self
            .not_ended
            .keys()
            .filter(|call| self.has_not_run_so_far(call))
            .cloned()
            .collect();
        for call in never_ran {
            self.not_ended.remove(&call);
        }
    }

    /// Refused as far as anybody said, or it waits for the person still.
    fn has_not_run_so_far(&self, call: &str) -> bool {
        let is_said = self
            .not_ended
            .get(call)
            .is_some_and(|began| began.is_said_to_be == SaidToBe::Refused);
        is_said
            || self.questions_of(call).any(|question| {
                let is_its_own = question.may_be_of == MayBeOf::TheseAlone
                    && self.is_the_last_of(question, call);
                is_its_own
                    && match question.answer {
                        Answer::Refused => true,
                        Answer::NotYet => question.is_of_alone(call),
                        Answer::LetGo { .. } => false,
                    }
            })
    }

    fn questions_of(&self, call: &str) -> impl Iterator<Item = &Question> {
        let questions = self.questions.values();
        questions.filter(move |question| !question.is_used && question.of.contains(call))
    }

    /// Every other call the question could be of ended.
    fn is_the_last_of(&self, question: &Question, call: &str) -> bool {
        let mut others = question.of.iter().filter(|other| *other != call);
        others.all(|other| !self.not_ended.contains_key(other))
    }

    /// Whichever answer let it go, it ran from the last one on.
    fn span(&self, call: &str, began: &Began, until: Until) -> CallSpan {
        let mut span = CallSpan {
            from_ms: began.at_ms,
            surely_from_ms: began.at_ms,
            until,
            writes: began.writes.clone(),
            before_it: began.before_it,
        };
        for question in self.questions_of(call) {
            match question.answer {
                Answer::LetGo { at_ms, before_it } => {
                    if at_ms >= span.surely_from_ms {
                        span.surely_from_ms = at_ms;
                        span.before_it = before_it;
                    }
                    if question.is_of_alone(call) {
                        span.from_ms = span.from_ms.max(at_ms);
                    }
                }
                // It was answered where nobody heard when.
                Answer::NotYet if self.is_the_last_of(question, call) => {
                    span.surely_from_ms = i64::MAX;
                }
                Answer::NotYet | Answer::Refused => {}
            }
        }
        span
    }

    /// Where each of several calls was asked about, the answers are as many as they are: this one had the
    /// last, and those that are left ran from an earlier one on.
    fn use_an_answer(&mut self, call: &str) {
        let let_go = self
            .questions
            .iter()
            .filter(|(_, question)| !question.is_used && question.of.contains(call))
            .filter_map(|(id, question)| match question.answer {
                Answer::LetGo { at_ms, .. } => Some((at_ms, id.clone())),
                Answer::NotYet | Answer::Refused => None,
            });
        let Some((_, last)) = let_go.max() else {
            return;
        };
        let asked_of_the_same = |of: &BTreeSet<String>| {
            let questions = self.questions.values();
            questions.filter(|question| question.of == *of).count()
        };
        let each_was_asked = self
            .questions
            .get(&last)
            .is_some_and(|question| asked_of_the_same(&question.of) >= question.of.len());
        if each_was_asked && let Some(question) = self.questions.get_mut(&last) {
            question.is_used = true;
        }
    }
}
