//! A turn: from a request, or from the program going on by itself, to its end.

use atlas_contract::wire;
use std::fmt;
use std::time::Instant;

use super::Conversation;
use super::cards::Closing;
use super::effect::{Effect, EndBecause};
use super::remark::Remark;
use super::rows::{Request, RowBody, RowId};
use super::trouble::Trouble;
use super::view::{Change, Phase};
use crate::limits::STOP_ANSWER;
use crate::protocol::client::{CallFailure, Reply};
use agent_protocol::{PromptBlock, StopReason, TurnEnded};

/// Later turns are greater.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
#[wire(output)]
pub struct TurnId(pub(super) u32);

impl TurnId {
    /// As the page was told it.
    pub const fn told(number: u32) -> Self {
        Self(number)
    }

    pub(crate) const fn number(self) -> u32 {
        self.0
    }
}

impl fmt::Display for TurnId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(f)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpenedBy {
    Request,
    /// It went on by itself, as when a command it had left running ended. It is judged by the terms of
    /// the turn before it.
    Program,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[wire(output)]
pub enum TurnStage {
    /// The request has not gone to the agent.
    Preparing,
    Answering,
    Stopping,
}

#[derive(Debug, Clone, PartialEq, Eq)]
#[wire(output)]
pub enum TurnOutcome {
    Completed,
    /// By the person or Atlas, whatever the agent said of it.
    Stopped,
    /// The agent ended the whole turn over one refusal.
    OnRefusal,
    /// The agent stopped short, for a reason of its own.
    CutShort {
        reason: StopReason,
    },
    Failed {
        trouble: Trouble,
    },
}

/// Why a request was not taken.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotSent {
    Blank,
    TurnOpen,
    /// The conversation has no program, or it is still opening.
    NotOpen,
}

/// What became of a stop.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StopTaken {
    Yes,
    AlreadyStopping,
    NoTurn,
}

#[derive(Debug)]
pub(super) struct Turn {
    pub(super) id: TurnId,
    pub(super) progress: Progress,
    stop: Option<Stop>,
    /// What the conversation goes back to after a turn of the program's own.
    rests_as: Phase,
    by: OpenedBy,
    /// Its rows are the ones after this.
    pub(super) after: RowId,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Progress {
    /// The holder takes what the turn can be undone to.
    Preparing,
    /// Everything is taken, and the program is on its way back to a mode that asks.
    WaitingForMode,
    Answering,
    /// The agent answered the request and still works: a command ended meanwhile.
    Answered(TurnEnded),
}

#[derive(Debug, Clone, Copy)]
struct Stop {
    deadline: Instant,
    given_up: GivenUp,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum GivenUp {
    No,
    Yes,
}

impl Turn {
    pub(super) const fn is_stopping(&self) -> bool {
        self.stop.is_some()
    }

    pub(super) const fn is_with_agent(&self) -> bool {
        matches!(self.progress, Progress::Answering | Progress::Answered(_))
    }

    const fn stage(&self) -> TurnStage {
        if self.is_stopping() {
            TurnStage::Stopping
        } else if self.is_with_agent() {
            TurnStage::Answering
        } else {
            TurnStage::Preparing
        }
    }

    fn phase(&self) -> Phase {
        Phase::Working {
            turn: self.id,
            stage: self.stage(),
        }
    }

    pub(super) fn stop_deadline(&self) -> Option<Instant> {
        let stop = self.stop.filter(|stop| stop.given_up == GivenUp::No)?;
        Some(stop.deadline)
    }
}

impl Conversation {
    /// Opens a turn. The request goes to the agent once [`Self::turn_prepared`] says so.
    pub fn prompt(&mut self, request: Request) -> Result<TurnId, NotSent> {
        if request.text.trim().is_empty() {
            return Err(NotSent::Blank);
        }
        if self.turn.is_some() {
            return Err(NotSent::TurnOpen);
        }
        if !matches!(self.view().phase, Phase::Ready | Phase::Failed { .. }) {
            return Err(NotSent::NotOpen);
        }
        self.modes.give_another_chance();
        self.end_history();
        self.publish(Change::Plan { plan: None });
        self.mark_ended_early();
        self.add_row(RowBody::Person { request });
        let id = self.open_turn(OpenedBy::Request, Progress::Preparing, Phase::Ready);
        self.tell_standing();
        Ok(id)
    }

    /// What the turn can be undone to is taken, so its request may go out. A turn that must not go on
    /// is stopped instead, and then nothing is sent.
    pub fn turn_prepared(&mut self, turn: TurnId, now: Instant) {
        if let Some(open) = &mut self.turn
            && open.id == turn
            && open.progress == Progress::Preparing
        {
            open.progress = Progress::WaitingForMode;
            self.hold_asking_mode(now);
        }
        self.settle(now);
    }

    /// Sends the request of a turn that waited for the mode, once the mode is settled.
    pub(super) fn send_when_held(&mut self, now: Instant) {
        let waits = |turn: &Turn| turn.progress == Progress::WaitingForMode;
        if self.is_changing_mode() || !self.turn.as_ref().is_some_and(waits) {
            return;
        }
        if !self.is_asking_now() {
            let trouble = self.mode_trouble();
            return self.end_turn(
                TurnOutcome::Failed {
                    trouble: trouble.clone(),
                },
                Phase::Failed { trouble },
            );
        }
        let Some(session) = self.view().session.clone() else {
            return;
        };
        let requests = self
            .view()
            .rows
            .iter()
            .rev()
            .find_map(|row| match &row.body {
                RowBody::Person { request } => Some(request.as_sent()),
                _ => None,
            });
        let prompt = vec![PromptBlock::Text {
            text: requests.unwrap_or_default(),
        }];
        self.modes.has_prompted();
        let call = self.client.prompt(session, prompt, now);
        self.waiting.push((call, super::Waiting::Prompt));
        self.turn_goes_on_as(Progress::Answering);
    }

    /// Stops the turn, whatever the agent makes of it: each open question is answered `cancelled`, and
    /// a turn still open when its time is up has its program ended.
    pub fn stop(&mut self, now: Instant) -> StopTaken {
        let taken = self.stop_turn(now);
        self.settle(now);
        taken
    }

    pub(super) fn stop_turn(&mut self, now: Instant) -> StopTaken {
        let Some(turn) = &mut self.turn else {
            return StopTaken::NoTurn;
        };
        if turn.is_stopping() {
            return StopTaken::AlreadyStopping;
        }
        turn.stop = Some(Stop {
            deadline: now + STOP_ANSWER,
            given_up: GivenUp::No,
        });
        let phase = turn.phase();
        if !turn.is_with_agent() {
            self.end_turn(TurnOutcome::Stopped, Phase::Ready);
            return StopTaken::Yes;
        }
        self.cancel_at_agent();
        self.publish(Change::Phase { phase });
        self.cut_off_allowed_calls();
        StopTaken::Yes
    }

    /// `session/cancel`, and then `cancelled` for each open question.
    pub(super) fn cancel_at_agent(&mut self) {
        let open = self.asks.open_where(|_| true);
        if let Some(session) = self.view().session.clone() {
            self.client.cancel(session);
        }
        self.write_steps();
        for ask in open {
            self.close_ask(ask, Closing::Stopped);
        }
    }

    pub(super) fn cut_off_allowed_calls(&mut self) {
        for (subject, may) in self.allowed.cut_off() {
            self.add_remark(Remark::StoppedAfterAllow { subject, may });
        }
    }

    /// Gives up on a stopped turn whose time is up.
    pub(super) fn pass_stop_deadline(&mut self, now: Instant) {
        if let Some(turn) = &mut self.turn
            && turn.stop_deadline().is_some_and(|deadline| deadline <= now)
            && let Some(stop) = &mut turn.stop
        {
            stop.given_up = GivenUp::Yes;
            self.effects
                .push_back(Effect::EndProgram(EndBecause::StopUnanswered));
        }
    }

    pub(super) fn prompt_answered(&mut self, answer: Result<Reply, CallFailure>) {
        let Some(turn) = &self.turn else { return };
        match answer {
            Ok(Reply::Ended(ended)) if self.works == Works::Yes => {
                self.turn_goes_on_as(Progress::Answered(ended));
            }
            Ok(Reply::Ended(ended)) => self.end_turn(outcome(ended), Phase::Ready),
            Ok(_) => {}
            Err(failure) => {
                let trouble = Trouble::from(failure);
                let outcome = if turn.is_stopping() {
                    TurnOutcome::Stopped
                } else {
                    TurnOutcome::Failed {
                        trouble: trouble.clone(),
                    }
                };
                self.drop_echo(&trouble);
                if trouble == Trouble::NotWritten {
                    // A request half written is acted on once the program reads again, after the
                    // person was told that it failed and may have sent it anew.
                    self.end_unreached_program();
                } else {
                    self.end_turn(outcome, Phase::Failed { trouble });
                }
            }
        }
    }

    /// The program says that it works. With no turn open it went on by itself, and that is a turn
    /// like any other: its writes are judged and a stop ends it.
    pub(super) fn agent_works(&mut self, now: Instant) {
        self.works = Works::Yes;
        let rests_as = self.view().phase.clone();
        if self.turn.is_some() || !matches!(rests_as, Phase::Ready | Phase::Failed { .. }) {
            return;
        }
        self.end_history();
        self.open_turn(OpenedBy::Program, Progress::Answering, rests_as);
        // It works already: one that left the asking mode while it rested is stopped.
        self.hold_asking_mode(now);
    }

    pub(super) fn agent_rests(&mut self) {
        self.works = Works::No;
        let Some(turn) = &self.turn else { return };
        match (turn.by, turn.progress.clone()) {
            (OpenedBy::Program, _) => {
                let phase = turn.rests_as.clone();
                self.end_turn(TurnOutcome::Completed, phase);
            }
            (OpenedBy::Request, Progress::Answered(ended)) => {
                self.end_turn(outcome(ended), Phase::Ready);
            }
            (OpenedBy::Request, _) => {}
        }
    }

    fn open_turn(&mut self, by: OpenedBy, progress: Progress, rests_as: Phase) -> TurnId {
        self.turns += 1;
        let turn = Turn {
            id: TurnId(self.turns),
            progress,
            stop: None,
            rests_as,
            by,
            after: self.row_ids.last(),
        };
        let (id, phase) = (turn.id, turn.phase());
        self.turn = Some(turn);
        self.publish(Change::Phase { phase });
        self.effects.push_back(Effect::TurnOpened { turn: id, by });
        id
    }

    fn turn_goes_on_as(&mut self, progress: Progress) {
        if let Some(turn) = &mut self.turn {
            turn.progress = progress;
            let phase = turn.phase();
            self.publish(Change::Phase { phase });
        }
    }
}

/// Whether the program says that it works; one that says nothing of it counts as at rest.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Works {
    Yes,
    No,
}

fn outcome(ended: TurnEnded) -> TurnOutcome {
    match ended.stop_reason {
        None | Some(StopReason::EndTurn) => TurnOutcome::Completed,
        Some(StopReason::Cancelled) => TurnOutcome::OnRefusal,
        Some(reason) => TurnOutcome::CutShort { reason },
    }
}
