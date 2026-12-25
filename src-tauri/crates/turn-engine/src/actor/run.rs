use std::collections::VecDeque;
use std::sync::Arc;
use std::time::Instant;

use actor_kit::{Mailbox, Next};
use tokio::sync::{mpsc, oneshot};
use turn_judge::{
    Allowed, Asking, Because, JudgedAllow, Mandate, Narrowing, Request, Verdict, WithUndo,
};

use super::command::{Command, FromProgram, PersonAnswer, Pressing, Rest};
use super::host::{
    AllowTaken, HeldIn, Host, JudgedAnswer, Judging, Says, TurnTerms, UndoStep, UndoTaken,
    WhatTurnDid,
};
use super::open_turn::{OpenTurn, UndoTold, mandate_of};
use super::write_groups::WriteGroups;
use crate::conversation::{
    AllowedBy, Answered, AskBecause, AskId, Asked, CallDoes, Card, Change, Conversation, Effect,
    HolderRemark, Judged, OpenedBy, Published, Refusal, RefusedBecause, Ruling, Subject, TurnId,
};
use agent_protocol::{AtlasSaid, OptionKind};

/// The one folder a turn on the organization may change.
const ORGANIZATION: &str = "organization";
/// Said of a store that gave no answer.
const NO_UNDO_ANSWER: &str = "store-unavailable";

/// The careful answer.
const ASKS: Ruling = Ruling::AskPerson(AskBecause::Permission);

pub(super) struct Actor<H> {
    held_in: Arc<HeldIn>,
    conversation: Conversation,
    host: H,
    /// Weak: a conversation nobody else reaches ends.
    to_itself: mpsc::WeakSender<Command>,
    asking: Asking,
    /// Of the request being taken.
    terms: Option<Box<TurnTerms>>,
    turn: Option<OpenTurn>,
    /// Of the last turn, by which one that the program opens itself is judged.
    last_mandate: Option<Mandate>,
    groups: WriteGroups,
    /// Judged one after another, for one that is allowed counts for the next.
    questions: VecDeque<Asked>,
    judging: Option<(Asked, Judgement)>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Judgement {
    First,
    /// The turn was narrowed under the first one. Under a third it is the person's.
    Second,
}

impl<H: Host> Actor<H> {
    pub(super) fn new(
        held_in: HeldIn,
        conversation: Conversation,
        host: H,
        to_itself: mpsc::WeakSender<Command>,
        asking: Asking,
    ) -> Self {
        Self {
            held_in: Arc::new(held_in),
            conversation,
            host,
            to_itself,
            asking,
            terms: None,
            turn: None,
            last_mandate: None,
            groups: WriteGroups::default(),
            questions: VecDeque::new(),
            judging: None,
        }
    }

    pub(super) async fn run(mut self, mut mailbox: Mailbox<Pressing, Command, FromProgram>) {
        loop {
            let deadline = self.conversation.next_deadline();
            let (next, now) = mailbox.next(deadline).await;
            let pressing = *mailbox.cell();
            // Whatever came, no answer goes out under a setting or a turn the person took back.
            self.hear_pressing(pressing, now);
            match next {
                Next::Cell => {}
                Next::Command(command) => self.take(command, now),
                Next::Line(said) => self.hear(said, now),
                Next::Time => self.conversation.pass_time(now),
                Next::Closed => return,
            }
            self.do_what_follows();
        }
    }

    fn hear_pressing(&mut self, Pressing { asking, stop }: Pressing, now: Instant) {
        if asking != self.asking {
            self.asking = asking;
            if asking == Asking::EveryWrite
                && let Some(mandate) = self.mandate_mut()
            {
                mandate.narrow(Narrowing::AskEveryWrite);
            }
            self.conversation.ask(asking, now);
        }
        if stop.is_some() && stop == self.turn.as_ref().map(|turn| turn.id) {
            self.conversation.stop(now);
        }
        self.do_what_follows();
    }

    fn hear(&mut self, said: FromProgram, now: Instant) {
        match said {
            FromProgram::Said(line) => self.conversation.hear(line, now),
            FromProgram::IsFetched => self.conversation.is_fetching(now),
            FromProgram::Ended(how) => {
                self.questions.clear();
                self.conversation.program_ended(how);
            }
        }
    }

    /// An answer nobody waits for any more is no failure of the conversation.
    fn take(&mut self, command: Command, now: Instant) {
        match command {
            Command::Open(mut beginning, told) => {
                beginning.asking = self.asking;
                let _ = told.send(self.conversation.open(*beginning, now));
            }
            Command::Prompt(request, terms, told) => {
                self.terms = Some(terms);
                let _ = told.send(self.conversation.prompt(request));
            }
            Command::Answer(answer, told) => {
                let _ = told.send(self.answer(&answer));
            }
            Command::Allow(judged, told) => {
                let _ = told.send(self.allow(*judged));
            }
            Command::ChooseModel(model, told) => {
                let _ = told.send(self.conversation.choose_model(model, now));
            }
            Command::ChooseMode(mode, told) => {
                let _ = told.send(self.conversation.choose_mode(mode, now));
            }
            Command::Judged(ask, found) => {
                if let Some((asked, judgement)) = self.end_judging(ask) {
                    self.judged(asked, judgement, found.map(|found| *found));
                }
            }
            Command::NotAllowed(ask) => {
                if let Some((asked, _)) = self.end_judging(ask) {
                    self.rule(&asked, ASKS);
                }
            }
            Command::UndoTaken(turn, taken) => self.undo_taken(turn, taken, now),
            Command::NotWritten(call) => self.conversation.not_written(call, now),
        }
    }

    fn do_what_follows(&mut self) {
        while let Some(effect) = self.conversation.next_effect() {
            match effect {
                Effect::Write(said) => self.write(&said),
                Effect::Publish(published) => self.publish(published),
                Effect::Judge(asked) => self.questions.push_back(asked),
                Effect::TurnOpened { turn, by } => self.turn_opened(turn, by),
                Effect::TurnEnded { turn, outcome } => {
                    if let Some(ended) = self.turn.take() {
                        self.last_mandate = ended.mandate;
                        self.host.undo(UndoStep::End { turn });
                    }
                    self.host.turn_ended(turn, &outcome);
                }
                Effect::Stands(standing) => self.host.stands(standing),
                Effect::EndProgram(because) => self.host.end_program(because),
                Effect::Remember(remembered) => self.host.remember(remembered),
                Effect::RememberModel(model) => self.host.remember_model(model),
                Effect::Log(note) => self.host.log(note),
            }
        }
        self.judge_next();
    }

    /// A lost answer or stop has no answer of its own: the stop's deadline covers it.
    fn write(&mut self, said: &AtlasSaid) {
        let written = match said {
            AtlasSaid::Calls { id, .. } => {
                let call = *id;
                self.owes(move |written: Option<()>| match written {
                    Some(()) => None,
                    None => Some(Command::NotWritten(call)),
                })
            }
            AtlasSaid::Cancels(_) | AtlasSaid::Answers { .. } => oneshot::channel().0,
        };
        if let Ok(line) = said.line() {
            self.host.write(line, written);
        }
    }

    fn publish(&mut self, published: Published) {
        if self.turn.is_some()
            && let Change::Row(change) = &published.change
        {
            for step in self.groups.follow(change) {
                self.host.undo(step);
            }
        }
        self.host.publish(published);
    }

    fn turn_opened(&mut self, turn: TurnId, by: OpenedBy) {
        let mandate = match by {
            OpenedBy::Request => {
                let terms = self.terms.take();
                terms.map(|terms| mandate_of(&self.held_in.conversation, turn, *terms, self.asking))
            }
            OpenedBy::Program => {
                let kept = self.last_mandate.take();
                kept.map(|kept| Mandate::made_again(kept, self.asking))
            }
        };
        self.turn = Some(OpenTurn::new(turn, mandate));
        self.groups = WriteGroups::default();
        let taken = self.owes(move |taken| Some(Command::UndoTaken(turn, taken)));
        self.host.undo(UndoStep::Begin { turn, taken });
    }

    fn undo_taken(&mut self, turn: TurnId, taken: Option<UndoTaken>, now: Instant) {
        let Some(open) = self.turn.as_mut().filter(|open| open.id == turn) else {
            return;
        };
        let taken = taken.unwrap_or_else(|| UndoTaken::Unavailable {
            reason: NO_UNDO_ANSWER.to_string(),
        });
        open.undo_taken(&taken);
        if let UndoTaken::Unavailable { reason } = taken {
            open.undo_told = UndoTold::Yes;
            self.conversation
                .remark(HolderRemark::UndoUnavailable { reason });
        }
        self.conversation.turn_prepared(turn, now);
    }

    fn judge_next(&mut self) {
        if self.judging.is_some() || self.turn.as_ref().is_some_and(OpenTurn::takes_its_undo) {
            return;
        }
        if let Some(asked) = self.questions.pop_front() {
            self.judge(asked, Judgement::First);
        }
    }

    fn judge(&mut self, asked: Asked, judgement: Judgement) {
        let turn = self.turn_of(&asked);
        let judging = Judging {
            asked: asked.clone(),
            held_in: Arc::clone(&self.held_in),
            mandate: turn.and_then(|turn| turn.mandate.clone()),
            turn: turn.map_or(WhatTurnDid::NOTHING_KNOWN, OpenTurn::did),
        };
        let ask = asked.id;
        self.judging = Some((asked, judgement));
        let found = self.owes(move |found| Some(Command::Judged(ask, found.map(Box::new))));
        self.host.judge(judging, found);
    }

    fn end_judging(&mut self, ask: AskId) -> Option<(Asked, Judgement)> {
        self.judging.take_if(|(asked, _)| asked.id == ask)
    }

    fn judged(&mut self, asked: Asked, judgement: Judgement, found: Option<Says>) {
        let ruling = match found {
            None => ASKS,
            Some(Says::RefusesTheText(because)) => self.refuses(&asked, Some(because)),
            Some(Says::Judge(Verdict::Refuse(refusal))) => self.refuses_by(&asked, &refusal),
            Some(Says::Judge(Verdict::AskPerson(because))) => {
                Ruling::AskPerson(self.asks_because(because))
            }
            Some(Says::Judge(Verdict::Allow(proof))) => {
                return if self.still_holds(&asked, &proof) {
                    self.carry(asked, judgement, proof);
                } else {
                    self.judge_again(asked, judgement);
                };
            }
        };
        self.rule(&asked, ruling);
    }

    fn rule(&mut self, asked: &Asked, ruling: Ruling) -> Answered {
        let (subject, does) = self.tells(asked);
        let judged = Judged {
            subject,
            does,
            ruling,
        };
        self.conversation.judged(asked.id, judged)
    }

    fn tells(&self, asked: &Asked) -> (Subject, CallDoes) {
        let turn = self.turn_of(asked);
        self.held_in
            .tells(asked, turn.and_then(|turn| turn.mandate.as_ref()))
    }

    /// Through the door, which records it before the program hears it.
    fn carry(&mut self, asked: Asked, judgement: Judgement, proof: JudgedAllow) {
        let ask = asked.id;
        let (subject, _) = self.tells(&asked);
        self.judging = Some((asked.clone(), judgement));
        let arrives = self.owes(move |arrived: Option<()>| match arrived {
            Some(()) => None,
            None => Some(Command::NotAllowed(ask)),
        });
        self.host.allow(JudgedAnswer {
            asked,
            subject,
            proof,
            arrives,
        });
    }

    fn allow(&mut self, judged: JudgedAnswer) -> AllowTaken {
        let JudgedAnswer {
            asked,
            proof,
            arrives,
            ..
        } = judged;
        let _ = arrives.send(());
        let Some((asked, judgement)) = self.end_judging(asked.id) else {
            return AllowTaken::NotSent(Answered::NotAsked);
        };
        if !self.still_holds(&asked, &proof) {
            self.judge_again(asked, judgement);
            return AllowTaken::JudgedAgain;
        }
        let allowed = proof.into_allowed();
        let by = match allowed {
            Allowed::Reads { .. } => AllowedBy::Reading,
            Allowed::EditsFix { .. } | Allowed::Applies { .. } => AllowedBy::Setting,
        };
        match self.rule(&asked, Ruling::Allow(by)) {
            Answered::Taken => {}
            other => return AllowTaken::NotSent(other),
        }
        if let Allowed::Applies {
            removes: Some(removed),
            ..
        } = allowed
            && let Some(turn) = &mut self.turn
        {
            turn.removes(removed);
        }
        AllowTaken::Sent
    }

    /// Whether `proof` is for this question and the turn may still do as much. A question whose turn is
    /// over is no longer open, and says so when it is judged.
    fn still_holds(&self, asked: &Asked, proof: &JudgedAllow) -> bool {
        let mandate = self.turn_of(asked).and_then(|turn| turn.mandate.as_ref());
        let conversation = &self.held_in.conversation;
        let is_for = |request: &Request<'_>| proof.is_for(conversation, request.question);
        mandate.is_some_and(|mandate| !proof.is_stale(mandate))
            && self.held_in.put(&asked.question, is_for) == Some(true)
    }

    fn judge_again(&mut self, asked: Asked, judgement: Judgement) {
        match judgement {
            Judgement::First => self.judge(asked, Judgement::Second),
            Judgement::Second => drop(self.rule(&asked, ASKS)),
        }
    }

    fn refuses(&self, asked: &Asked, because: Option<RefusedBecause>) -> Ruling {
        let (subject, _) = self.tells(asked);
        Ruling::Refuse(Some(Refusal { subject, because }))
    }

    fn refuses_by(&self, asked: &Asked, refusal: &turn_judge::Refusal) -> Ruling {
        use turn_judge::Refusal::{
            NoTurn, NobodyToAsk, NotOffered, OutsideItsPlace, OutsideOpenedFolders,
        };
        match refusal {
            // Its moment is over, and there is nobody to tell.
            NoTurn => Ruling::Refuse(None),
            OutsideItsPlace { .. } => {
                let only = RefusedBecause::OnlyFolder(ORGANIZATION.to_string());
                self.refuses(asked, Some(only))
            }
            OutsideOpenedFolders | NotOffered | NobodyToAsk(_) => self.refuses(asked, None),
        }
    }

    fn asks_because(&mut self, because: Because) -> AskBecause {
        let Some(turn) = &mut self.turn else {
            return AskBecause::Permission;
        };
        match because {
            Because::OverBudget { removes, .. } => {
                AskBecause::Removals(turn.removals_with(removes))
            }
            Because::UndoNotReady {
                with_undo: WithUndo::Applies,
                ..
            } if turn.undo_told == UndoTold::No => {
                turn.undo_told = UndoTold::Yes;
                self.conversation.remark(HolderRemark::UndoNotReady);
                AskBecause::Permission
            }
            _ => AskBecause::Permission,
        }
    }

    fn answer(&mut self, answer: &PersonAnswer) -> Answered {
        let cards = &self.conversation.shown().view.cards;
        let card = cards.iter().find(|card| card.id == answer.ask).cloned();
        let answered = self.conversation.answer(answer.ask, &answer.option);
        if answered == Answered::Taken
            && let Some(card) = card
            && allows(&card, answer)
        {
            self.count_removal(&card, answer.rest);
        }
        answered
    }

    fn count_removal(&mut self, card: &Card, rest: Rest) {
        let AskBecause::Removals(concepts) = &card.because else {
            return;
        };
        let turn = self.turn.as_mut().filter(|turn| Some(turn.id) == card.turn);
        let Some((turn, removed)) = turn.zip(concepts.last()) else {
            return;
        };
        turn.removes(removed.clone());
        if rest == Rest::Allowed {
            turn.allow_the_rest();
        }
    }

    fn turn_of(&self, asked: &Asked) -> Option<&OpenTurn> {
        self.turn
            .as_ref()
            .filter(|turn| Some(turn.id) == asked.turn)
    }

    fn mandate_mut(&mut self) -> Option<&mut Mandate> {
        self.turn.as_mut()?.mandate.as_mut()
    }

    /// Where the host puts an answer, which `then` makes a command; `None` is one that was dropped.
    fn owes<T: Send + 'static>(
        &self,
        then: impl FnOnce(Option<T>) -> Option<Command> + Send + 'static,
    ) -> oneshot::Sender<T> {
        let (answers, answer) = oneshot::channel();
        let to_itself = self.to_itself.clone();
        tokio::spawn(async move {
            let command = then(answer.await.ok());
            if let Some((command, itself)) = command.zip(to_itself.upgrade()) {
                let _ = itself.send(command).await;
            }
        });
        answers
    }
}

fn allows(card: &Card, answer: &PersonAnswer) -> bool {
    let mut options = card.question.request.options.iter().flatten();
    let chosen = options.find(|option| option.option_id == answer.option);
    chosen.is_some_and(|option| {
        matches!(option.kind, OptionKind::AllowOnce | OptionKind::AllowAlways)
    })
}
