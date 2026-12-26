use std::collections::VecDeque;
use std::sync::Arc;
use std::time::Instant;

use actor_kit::{Mailbox, Next};
use tokio::sync::{mpsc, oneshot};
use turn_judge::{
    Allowed, Asking, Because, JudgedAllow, Mandate, Narrowing, Request, Verdict, WithUndo,
};

use super::ProgramLines;
use super::command::{
    Command, FromProgram, LastTurn, LineId, Lost, PersonAnswer, Pressing, Reached, Rest,
};
use super::delivery::{Deliveries, Taken};
use super::host::{
    AllowTaken, HeldIn, Host, JudgedAnswer, Judging, Says, TurnTerms, UndoStep, UndoTaken,
    WhatTurnDid,
};
use super::open_turn::{OpenTurn, UndoTold, mandate_of};
use super::write_groups::WriteGroups;
use crate::conversation::{
    AllowedBy, AlreadyRuns, Answered, AskBecause, AskId, Asked, Beginning, CallDoes, Card, Change,
    Conversation, Effect, EndBecause, HolderRemark, Judged, OpenedBy, ProgramEnd, Refusal,
    RefusedBecause, Ruling, Subject, TurnId,
};
use crate::limits::{JUDGE_ANSWER, UNDO_ANSWER, WAITING_LINES};
use agent_protocol::{AtlasCall, AtlasSaid};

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
    mailbox: Mailbox<Pressing, Command, FromProgram>,
    last_turn: LastTurn,
    asking: Asking,
    /// Of the request being taken.
    terms: Option<Box<TurnTerms>>,
    turn: Option<OpenTurn>,
    /// Of the last turn, by which one that the program opens itself is judged.
    last_mandate: Option<Mandate>,
    groups: WriteGroups,
    /// Judged one after another, for one that is allowed counts for the next.
    questions: VecDeque<Asked>,
    judging: Option<BeingJudged>,
    /// It waits for the lines before it.
    carried: Option<(JudgedAnswer, oneshot::Sender<Taken<AllowTaken>>)>,
    lines: u64,
    /// The lines nobody has said to have reached the program, in order.
    on_their_way: Vec<LineId>,
    deliveries: Deliveries,
}

/// With the host: first for a verdict, and after an allow with the door.
#[derive(Debug)]
struct BeingJudged {
    asked: Asked,
    judgement: Judgement,
    until: Instant,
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
        mut mailbox: Mailbox<Pressing, Command, FromProgram>,
        last_turn: LastTurn,
    ) -> Self {
        let asking = mailbox.cell().asking;
        Self {
            held_in: Arc::new(held_in),
            conversation,
            host,
            to_itself,
            mailbox,
            last_turn,
            asking,
            terms: None,
            turn: None,
            last_mandate: None,
            groups: WriteGroups::default(),
            questions: VecDeque::new(),
            judging: None,
            carried: None,
            lines: 0,
            on_their_way: Vec::new(),
            deliveries: Deliveries::default(),
        }
    }

    pub(super) async fn run(mut self) {
        loop {
            let deadline = self.next_deadline();
            let (next, now) = self.mailbox.next(deadline).await;
            let pressing = *self.mailbox.cell();
            // Whatever came, no answer goes out under a setting or a turn the person took back.
            self.hear_pressing(pressing, now);
            match next {
                Next::Cell => {}
                Next::Command(command) => self.take(command, now),
                Next::Line(said) => self.hear(said, now),
                Next::LinesEnded => {
                    self.host.end_program(EndBecause::NotHeard);
                    self.program_ended(ProgramEnd::ByItself);
                }
                Next::Time => self.pass_time(now),
                Next::Closed => return self.let_go(now),
            }
            self.do_what_follows(now);
        }
    }

    fn next_deadline(&self) -> Option<Instant> {
        let judged = self.judging.as_ref().map(|judging| judging.until);
        let undo = self.turn.as_ref().and_then(OpenTurn::undo_deadline);
        let conversation = self.conversation.next_deadline();
        conversation.into_iter().chain(judged).chain(undo).min()
    }

    fn pass_time(&mut self, now: Instant) {
        if let Some(late) = self.judging.take_if(|judging| judging.until <= now) {
            self.rule(&late.asked, ASKS);
        }
        if let Some(turn) = &self.turn
            && turn.undo_deadline().is_some_and(|until| until <= now)
        {
            self.undo_taken(turn.id, None, now);
        }
        self.conversation.pass_time(now);
    }

    /// Nobody can reach the conversation any more, so whatever it had begun ends with it.
    fn let_go(mut self, now: Instant) {
        if self.mailbox.is_listening() {
            self.host.end_program(EndBecause::LetGo);
            self.program_ended(ProgramEnd::Asked);
            self.do_what_follows(now);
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
        self.do_what_follows(now);
    }

    fn hear(&mut self, said: FromProgram, now: Instant) {
        match said {
            FromProgram::Said(line) => self.conversation.hear(line, now),
            FromProgram::IsFetched => self.conversation.is_fetching(now),
            FromProgram::Ended(how) => self.program_ended(how),
        }
    }

    fn program_ended(&mut self, how: ProgramEnd) {
        self.mailbox.stop_listening();
        self.on_their_way.clear();
        self.deliveries.program_ended();
        self.conversation.program_ended(how);
    }

    fn open(
        &mut self,
        mut beginning: Beginning,
        now: Instant,
    ) -> Result<ProgramLines, AlreadyRuns> {
        // Its end may have been told, and commands come before lines.
        for _ in 0..WAITING_LINES {
            if self.conversation.has_no_program() {
                break;
            }
            let Some(said) = self.mailbox.waiting_line() else {
                break;
            };
            self.hear(said, now);
            self.do_what_follows(now);
        }
        if !self.conversation.has_no_program() {
            return Err(AlreadyRuns);
        }
        if self.mailbox.is_listening() {
            // The program before is not known to have ended, and nothing more is heard of it.
            self.program_ended(ProgramEnd::Asked);
        }
        beginning.asking = self.asking;
        self.conversation.open(beginning, now)?;
        Ok(ProgramLines(self.mailbox.listen(WAITING_LINES)))
    }

    /// An answer nobody waits for any more is no failure of the conversation.
    fn take(&mut self, command: Command, now: Instant) {
        match command {
            Command::Open(beginning, told) => {
                let _ = told.send(self.open(*beginning, now));
            }
            Command::Prompt(request, terms, told) => {
                self.conversation
                    .want_large_answers(terms.wants_large_answers);
                self.terms = Some(terms);
                let sent = self.conversation.prompt(request);
                self.last_turn.is(self.conversation.last_turn());
                let is_sent = sent.is_ok();
                let (tells, taken) = Taken::new(sent);
                if is_sent {
                    self.deliveries.wait_for_request(tells);
                }
                let _ = told.send(taken);
            }
            Command::Answer(answer, told) => {
                let answered = self.answer(&answer);
                self.tell(told, answered, now);
            }
            Command::Allow(judged, told) => self.arrived(*judged, told, now),
            Command::ChooseModel(model, told) => {
                let chosen = self.conversation.choose_model(model, now);
                self.tell(told, chosen, now);
            }
            Command::ChooseMode(mode, told) => {
                let chosen = self.conversation.choose_mode(mode, now);
                self.tell(told, chosen, now);
            }
            Command::EndForKeptAllow(next, told) => {
                self.conversation.end_for_kept_allow(next, now);
                self.do_what_follows(now);
                let _ = told.send(());
            }
            Command::Judged(ask, found) => {
                if let Some((asked, judgement)) = self.end_judging(ask) {
                    self.judged(asked, judgement, found.map(|found| *found), now);
                }
            }
            Command::NotAllowed(ask) => {
                if let Some((asked, _)) = self.end_judging(ask) {
                    self.rule(&asked, ASKS);
                }
            }
            Command::UndoTaken(turn, taken) => self.undo_taken(turn, taken, now),
            Command::Wrote(line, reached) => self.wrote(line, reached, now),
        }
    }

    /// Told once what follows has begun, so the lines it brought are known.
    fn tell<T>(&mut self, told: oneshot::Sender<Taken<T>>, answer: T, now: Instant) {
        let before = self.lines;
        self.do_what_follows(now);
        let (tells, taken) = Taken::new(answer);
        let its_own = self.on_their_way.iter().filter(|line| line.0 > before);
        self.deliveries.wait_for(its_own.copied().collect(), tells);
        let _ = told.send(taken);
    }

    fn do_what_follows(&mut self, now: Instant) {
        self.last_turn.is(self.conversation.last_turn());
        while let Some(effect) = self.conversation.next_effect() {
            match effect {
                Effect::Write(said) => self.write(&said),
                Effect::Publish(change) => self.publish(change),
                Effect::Judge(asked) => self.questions.push_back(asked),
                Effect::TurnOpened { turn, by } => self.turn_opened(turn, by, now),
                Effect::TurnEnded { turn, outcome } => {
                    self.deliveries.turn_ended();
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
        if self.send_carried(now) {
            return self.do_what_follows(now);
        }
        self.judge_next(now);
    }

    fn write(&mut self, said: &AtlasSaid) {
        self.lines += 1;
        let line = LineId(self.lines);
        self.on_their_way.push(line);
        if let AtlasSaid::Calls {
            call: AtlasCall::Prompt(_),
            ..
        } = said
        {
            self.deliveries.request_goes(line);
        }
        let lost = match said {
            AtlasSaid::Calls { id, .. } => Lost::Call(*id),
            AtlasSaid::Answers { .. } => Lost::Answer,
            AtlasSaid::Cancels(_) => Lost::Stop,
        };
        let written = self.owes(move |written: Option<()>| {
            let reached = written.map_or(Reached::Nobody(lost), |()| Reached::TheProgram);
            Some(Command::Wrote(line, reached))
        });
        if let Ok(line) = said.line() {
            self.host.write(line, written);
        }
    }

    fn wrote(&mut self, line: LineId, reached: Reached, now: Instant) {
        let on_its_way = self.on_their_way.iter().position(|one| *one == line);
        let Some(at) = on_its_way else {
            // It was for a program that has ended.
            return;
        };
        self.on_their_way.remove(at);
        self.deliveries.arrived(line, reached);
        match reached {
            Reached::TheProgram | Reached::Nobody(Lost::Stop) => {}
            Reached::Nobody(Lost::Call(call)) => self.conversation.not_written(call, now),
            Reached::Nobody(Lost::Answer) => self.conversation.answer_not_written(),
        }
    }

    fn publish(&mut self, change: Change) {
        if self.turn.is_some()
            && let Change::Row { change } = &change
        {
            for step in self.groups.follow(change) {
                self.host.undo(step);
            }
        }
        self.host.publish(change);
    }

    fn turn_opened(&mut self, turn: TurnId, by: OpenedBy, now: Instant) {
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
        self.turn = Some(OpenTurn::new(turn, mandate, now + UNDO_ANSWER));
        self.groups = WriteGroups::default();
        let taken = self.owes(move |taken| Some(Command::UndoTaken(turn, taken)));
        self.host.undo(UndoStep::Begin { turn, taken });
    }

    fn undo_taken(&mut self, turn: TurnId, taken: Option<UndoTaken>, now: Instant) {
        let is_waited_for = |open: &&mut OpenTurn| open.id == turn && open.takes_its_undo();
        let Some(open) = self.turn.as_mut().filter(is_waited_for) else {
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

    /// One question after another. One that closed meanwhile holds up nobody.
    fn judge_next(&mut self, now: Instant) {
        let conversation = &self.conversation;
        self.judging
            .take_if(|judging| !conversation.is_judging(judging.asked.id));
        self.questions
            .retain(|asked| conversation.is_judging(asked.id));
        if self.judging.is_some() || self.turn.as_ref().is_some_and(OpenTurn::takes_its_undo) {
            return;
        }
        if let Some(asked) = self.questions.pop_front() {
            self.judge(asked, Judgement::First, now);
        }
    }

    fn judge(&mut self, asked: Asked, judgement: Judgement, now: Instant) {
        let turn = self.turn_of(&asked);
        let judging = Judging {
            asked: asked.clone(),
            held_in: Arc::clone(&self.held_in),
            mandate: self.mandate_for(&asked),
            turn: turn.map_or(WhatTurnDid::NOTHING_KNOWN, OpenTurn::did),
        };
        let ask = asked.id;
        self.is_judging(asked, judgement, now);
        let found = self.owes(move |found| Some(Command::Judged(ask, found.map(Box::new))));
        self.host.judge(judging, found);
    }

    fn is_judging(&mut self, asked: Asked, judgement: Judgement, now: Instant) {
        self.judging = Some(BeingJudged {
            asked,
            judgement,
            until: now + JUDGE_ANSWER,
        });
    }

    fn end_judging(&mut self, ask: AskId) -> Option<(Asked, Judgement)> {
        let judging = self.judging.take_if(|judging| judging.asked.id == ask)?;
        Some((judging.asked, judging.judgement))
    }

    /// What the turn may do as this question is asked: in a plan nothing changes without the person,
    /// though the turn may leave its plan and go on.
    fn mandate_for(&self, asked: &Asked) -> Option<Mandate> {
        let mut mandate = self.turn_of(asked)?.mandate.clone()?;
        if self.conversation.plans(asked.mode.as_ref()) {
            mandate.narrow(Narrowing::ReadOnly);
        }
        Some(mandate)
    }

    fn judged(&mut self, asked: Asked, judgement: Judgement, found: Option<Says>, now: Instant) {
        let ruling = match found {
            None => ASKS,
            Some(Says::RefusesTheText(because)) => self.refuses(&asked, Some(because)),
            Some(Says::Judge(Verdict::Refuse(refusal))) => self.refuses_by(&asked, &refusal),
            Some(Says::Judge(Verdict::AskPerson(because))) => {
                Ruling::AskPerson(self.asks_because(&asked, because))
            }
            Some(Says::Judge(Verdict::Allow(proof))) => {
                return if self.still_holds(&asked, &proof) {
                    self.carry(asked, judgement, proof, now);
                } else {
                    self.judge_again(asked, judgement, now);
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
    fn carry(&mut self, asked: Asked, judgement: Judgement, proof: JudgedAllow, now: Instant) {
        let ask = asked.id;
        let (subject, _) = self.tells(&asked);
        self.is_judging(asked.clone(), judgement, now);
        let arrives = self.owes(move |arrived: Option<()>| match arrived {
            Some(()) => None,
            None => Some(Command::NotAllowed(ask)),
        });
        self.host.allow(JudgedAnswer {
            conversation: Arc::clone(&self.held_in),
            asked,
            subject,
            proof,
            arrives,
        });
    }

    /// Back from the door. A line still on its way may wait at a full pipe, and what is handed to the
    /// host after it could not be taken back.
    fn arrived(
        &mut self,
        judged: JudgedAnswer,
        told: oneshot::Sender<Taken<AllowTaken>>,
        now: Instant,
    ) {
        let current = self.judging.as_ref().map(|judging| judging.asked.id);
        if current != Some(judged.asked.id) {
            // Too late, and the one that waits may still be good.
            let taken = self.allow(judged, now);
            self.tell(told, taken, now);
            return;
        }
        if let Some((_, before)) = self.carried.replace((judged, told)) {
            // Its question is no longer the one that is judged.
            self.tell(before, AllowTaken::NotSent(Answered::NotAsked), now);
        }
    }

    /// Whether there was one to send.
    fn send_carried(&mut self, now: Instant) -> bool {
        let is_judged = |ask| self.conversation.is_judging(ask);
        let waits = |(judged, _): &(JudgedAnswer, _)| {
            !self.on_their_way.is_empty() && is_judged(judged.asked.id)
        };
        let Some((judged, told)) = self.carried.take_if(|carried| !waits(carried)) else {
            return false;
        };
        let taken = self.allow(judged, now);
        self.tell(told, taken, now);
        true
    }

    fn allow(&mut self, judged: JudgedAnswer, now: Instant) -> AllowTaken {
        let JudgedAnswer {
            asked,
            proof,
            arrives,
            ..
        } = judged;
        let _ = arrives.send(());
        let ask = asked.id;
        let Some((asked, judgement)) = self.end_judging(ask) else {
            let found = self.conversation.found_closed(ask);
            return AllowTaken::NotSent(found.unwrap_or(Answered::NotAsked));
        };
        if !self.still_holds(&asked, &proof) {
            self.judge_again(asked, judgement, now);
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
        let mandate = self.mandate_for(asked);
        let conversation = &self.held_in.conversation;
        let is_for = |request: &Request<'_>| proof.is_for(conversation, request.question);
        mandate.is_some_and(|mandate| !proof.is_stale(&mandate))
            && self.held_in.put(&asked.question, is_for) == Some(true)
    }

    fn judge_again(&mut self, asked: Asked, judgement: Judgement, now: Instant) {
        match judgement {
            Judgement::First => self.judge(asked, Judgement::Second, now),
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
                let only = RefusedBecause::OnlyFolder {
                    folder: ORGANIZATION.to_string(),
                };
                self.refuses(asked, Some(only))
            }
            OutsideOpenedFolders | NotOffered | NobodyToAsk(_) => self.refuses(asked, None),
        }
    }

    fn asks_because(&mut self, asked: &Asked, because: Because) -> AskBecause {
        let turn = self.turn.as_mut();
        let Some(turn) = turn.filter(|turn| Some(turn.id) == asked.turn) else {
            return AskBecause::Permission;
        };
        match because {
            Because::OverBudget { removes, .. } => AskBecause::Removals {
                concepts: turn.removals_with(removes),
            },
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
        let option = answer.option.as_ref();
        let allows = option.is_some_and(|option| self.conversation.would_allow(answer.ask, option));
        let cards = &self.conversation.view().cards;
        let card = cards.iter().find(|card| card.id == answer.ask).cloned();
        let answered = self.conversation.answer(answer.ask, option);
        if answered == Answered::Taken
            && allows
            && let Some(card) = card
        {
            self.count_removal(&card, answer.rest);
        }
        answered
    }

    fn count_removal(&mut self, card: &Card, rest: Rest) {
        let AskBecause::Removals { concepts } = &card.because else {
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
