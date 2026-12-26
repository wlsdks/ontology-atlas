//! One conversation with an agent, as a state machine: what is heard, said and answered goes in, and
//! what others do about it waits in [`Conversation::next_effect`], in the order it must happen. It
//! reads no pipe, judges no question, starts no program and is told the time.
//!
//! What it shows is a fold of its own changes ([`view`]), so nobody holds a second state. It names no
//! agent program: what one does its own way is in its [`Adapter`].

mod allowed;
mod asking;
mod calls;
mod cards;
mod choices;
mod effect;
mod ended_early;
mod history;
mod modes;
mod opening;
mod opening_mode;
mod remark;
mod request_line;
mod rows;
mod told;
mod tool_output;
mod trouble;
mod turn;
mod turn_end;
mod updates;
mod view;
mod visible;

#[cfg(test)]
pub(crate) mod tests;

use std::collections::VecDeque;
use std::time::Instant;

pub use calls::{CallPatch, CallRow, CallState, Told};
pub use cards::{
    AllowedBy, Answered, AskBecause, AskId, Asked, CallDoes, Card, Closing, Judged, Ruling,
    Subject, ToldTool,
};
pub use choices::{OfferedMode, OfferedModel, Offers};
pub use effect::{Effect, EndBecause, LogNote, Memory, NextProgram, Remembered, Standing};
pub use ended_early::EndedRequest;
pub use modes::{ModesBefore, NotChosen};
pub use opening::{AlreadyRuns, Beginning, Resume};
pub use remark::{EndedEarly, HolderRemark, MovedInto, Refusal, RefusedBecause, Remark};
pub use rows::{Author, Request, Row, RowBody, RowChange, RowId, Rows};
pub use told::{Command, ContextFill, Cost, File, PlanProgress, PlanSteps, Usage, WaitsFor};
pub use tool_output::{CallOutput, Found};
pub use trouble::{ModeAdvice, Trouble};
pub use turn::{NotSent, OpenedBy, StopTaken, TurnId, TurnOutcome, TurnStage};
pub use view::{Change, Past, PastConversation, Phase, View};

use allowed::AllowedCalls;
use cards::Asks;
use history::History;
use modes::Modes;
use opening::Start;
use rows::RowIds;
use turn::{Turn, Works};

use agent_programs::Adapter;

use crate::protocol::client::{Heard, ProtocolClient, Step};
use agent_protocol::{AgentLine, CallId, ModeChoice, ModeId, ModelId, SessionId};

/// How a program came to its end.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProgramEnd {
    /// Atlas ended it, for the person or for [`Effect::EndProgram`].
    Asked,
    ByItself,
}

#[derive(Debug)]
pub struct Conversation {
    adapter: Adapter,
    client: ProtocolClient,
    /// The calls of the client whose answer changes something here.
    waiting: Vec<(CallId, Waiting)>,
    view: View,
    row_ids: RowIds,
    start: Option<Start>,
    history: Option<History>,
    turns: u32,
    turn: Option<Turn>,
    works: Works,
    asks: Asks,
    allowed: AllowedCalls,
    wants_large_answers: bool,
    modes: Modes,
    /// Every mode the program listed, hidden ones too.
    listed_modes: Vec<ModeChoice>,
    /// The mode the person last saw, for a program that starts again under this conversation.
    seen_mode: Option<Remembered>,
    /// The last turn ended early and no row says so yet.
    unmarked: Option<EndedEarly>,
    standing: Standing,
    /// Heard while a line was being written, and next to be taken.
    heard: VecDeque<Heard>,
    effects: VecDeque<Effect>,
}

#[derive(Debug)]
enum Waiting {
    Opening,
    Prompt,
    SetBack,
    Mode(ModeId),
    Model(ModelId),
    Past,
}

impl Conversation {
    pub fn new(adapter: Adapter) -> Self {
        Self {
            client: ProtocolClient::new(adapter),
            adapter,
            waiting: Vec::new(),
            view: View::default(),
            row_ids: RowIds::default(),
            start: None,
            history: None,
            turns: 0,
            turn: None,
            works: Works::No,
            asks: Asks::default(),
            allowed: AllowedCalls::default(),
            wants_large_answers: false,
            modes: Modes::new(),
            listed_modes: Vec::new(),
            seen_mode: None,
            unmarked: None,
            standing: Standing::NoProgram,
            heard: VecDeque::new(),
            effects: VecDeque::new(),
        }
    }

    /// Whether the turns from here on tell [`Change::LargeAnswer`].
    pub const fn want_large_answers(&mut self, wants: bool) {
        self.wants_large_answers = wants;
    }

    pub fn next_effect(&mut self) -> Option<Effect> {
        self.effects.pop_front()
    }

    /// A line of the program.
    pub fn hear(&mut self, line: AgentLine, now: Instant) {
        self.client.hear(line);
        self.settle(now);
    }

    /// The line of this call did not reach the program.
    pub fn not_written(&mut self, call: CallId, now: Instant) {
        self.client.not_written(call);
        self.settle(now);
    }

    /// When [`Self::pass_time`] has something to do next.
    pub fn next_deadline(&self) -> Option<Instant> {
        let stop = self.turn.as_ref().and_then(Turn::stop_deadline);
        self.client.next_deadline().into_iter().chain(stop).min()
    }

    pub fn pass_time(&mut self, now: Instant) {
        self.client.pass_deadlines(now);
        self.settle(now);
        self.pass_stop_deadline(now);
    }

    /// Something only the holder of the program knows.
    pub fn remark(&mut self, remark: HolderRemark) {
        self.add_remark(Remark::Holder { says: remark });
    }

    /// The last turn that was opened, and zero before the first.
    pub(crate) const fn last_turn(&self) -> TurnId {
        TurnId::told(self.turns)
    }

    /// Whether a program may be opened: none runs, as far as this conversation knows.
    pub(crate) fn has_no_program(&self) -> bool {
        matches!(self.view().phase, Phase::AtRest | Phase::Broken { .. })
    }

    /// An answer did not reach the program, which waits for it without end: nothing else will either. A
    /// turn that is being stopped has its deadline already, and is no failure.
    pub(crate) fn answer_not_written(&mut self) {
        self.log(LogNote::AnswerNotWritten);
        if self.turn.as_ref().is_some_and(Turn::is_stopping) {
            return;
        }
        self.end_unreached_program();
    }

    /// The program did not read what it was to be told, and nothing tells how much of it.
    fn end_unreached_program(&mut self) {
        let trouble = Trouble::NotWritten;
        // The person who stops a turn is told that it stopped, not that it failed.
        let phase = if self.turn.as_ref().is_some_and(Turn::is_stopping) {
            Phase::AtRest
        } else {
            Phase::Broken {
                trouble: trouble.clone(),
            }
        };
        // Before the turn ends, which forgets the calls that still run.
        self.cut_off_allowed_calls();
        self.end_turn(TurnOutcome::Failed { trouble }, phase.clone());
        self.close_every_ask();
        self.publish_changed(Change::Phase { phase });
        self.effects
            .push_back(Effect::EndProgram(EndBecause::NotWritten));
        self.tell_standing();
    }

    /// The program goes on by what it was allowed for good, which nothing takes back from it. It ends, and
    /// the conversation rests for the next one, or says why it has none.
    pub(crate) fn end_for_kept_allow(&mut self, next: NextProgram, now: Instant) {
        if self.has_no_program() {
            return;
        }
        self.stop_turn(now);
        if next == NextProgram::DoesTheSame {
            let trouble = Trouble::AllowsUnknown;
            let phase = Phase::Broken {
                trouble: trouble.clone(),
            };
            self.end_turn(TurnOutcome::Stopped, phase);
            self.close_every_ask();
            self.fail_opening(trouble);
            return self.tell_standing();
        }
        self.add_remark(Remark::AllowTakenBack);
        // What is still opening ends with its program.
        if self.view().phase != Phase::Starting {
            let phase = Phase::AtRest;
            self.end_turn(TurnOutcome::Stopped, phase.clone());
            self.close_every_ask();
            self.publish_changed(Change::Phase { phase });
        }
        self.effects
            .push_back(Effect::EndProgram(EndBecause::KeepsAnAllow));
        self.tell_standing();
    }

    /// The program is gone. The rows stay, and [`Self::open`] goes on with them.
    pub fn program_ended(&mut self, how: ProgramEnd) {
        let phase = self.phase_without_program(how);
        self.cut_off_allowed_calls();
        self.allowed = AllowedCalls::default();
        self.abandon_modes();
        self.client.starts_again();
        self.waiting.clear();
        self.heard.clear();
        self.close_every_ask();
        let outcome = match how {
            ProgramEnd::Asked => TurnOutcome::Stopped,
            ProgramEnd::ByItself => TurnOutcome::Failed {
                trouble: Trouble::ProgramEnded,
            },
        };
        self.end_turn(outcome, phase.clone());
        self.keep_history_told();
        self.end_history();
        // What the program had started ended with it.
        self.interrupt_calls(Told::Live, RowId(0));
        self.start = None;
        self.works = Works::No;
        self.publish_changed(Change::Plan { plan: None });
        self.publish_changed(Change::WaitsFor {
            waits_for: WaitsFor::default(),
        });
        self.publish_changed(Change::Phase { phase });
        self.tell_standing();
    }

    fn close_every_ask(&mut self) {
        for ask in self.asks.open_where(|_| true) {
            self.close_ask(ask, Closing::ProgramEnded);
        }
    }

    fn phase_without_program(&self, how: ProgramEnd) -> Phase {
        let is_stopping = self.turn.as_ref().is_some_and(Turn::is_stopping);
        match &self.view().phase {
            // It took no answer because it was ending.
            Phase::Broken {
                trouble: Trouble::NotWritten,
            } if how == ProgramEnd::ByItself => Phase::Broken {
                trouble: Trouble::ProgramEnded,
            },
            Phase::Broken { trouble } => Phase::Broken {
                trouble: trouble.clone(),
            },
            _ if how == ProgramEnd::Asked || is_stopping => Phase::AtRest,
            Phase::Failed { trouble } => Phase::Broken {
                trouble: trouble.clone(),
            },
            Phase::Ready if self.view().cards.is_empty() => Phase::AtRest,
            Phase::AtRest => Phase::AtRest,
            Phase::Starting | Phase::Ready | Phase::Working { .. } => Phase::Broken {
                trouble: Trouble::ProgramEnded,
            },
        }
    }

    pub(crate) const fn view(&self) -> &View {
        &self.view
    }

    /// The conversation the program has open and takes a request in.
    fn open_session(&self) -> Option<SessionId> {
        let is_open = matches!(
            self.view().phase,
            Phase::Ready | Phase::Failed { .. } | Phase::Working { .. }
        );
        self.view().session.clone().filter(|_| is_open)
    }

    /// As [`Self::open_session`], from the answer that opened it on.
    fn start_session(&self) -> Option<&SessionId> {
        let is_loading = self.history.as_ref().is_some_and(History::is_loading);
        self.view().session.as_ref().filter(|_| !is_loading)
    }

    fn has_rows(&self) -> bool {
        let mut rows = self.view().rows.iter();
        rows.any(|row| !matches!(row.body, RowBody::Remark { .. }))
    }

    /// The only way this conversation's state changes.
    fn publish(&mut self, change: Change) {
        self.view.take(&change);
        self.effects.push_back(Effect::Publish(change));
    }

    fn publish_changed(&mut self, change: Change) {
        let view = self.view();
        let is_known = match &change {
            Change::Plan { plan } => view.plan == *plan,
            Change::WaitsFor { waits_for } => view.waits_for == *waits_for,
            Change::Phase { phase } => view.phase == *phase,
            _ => false,
        };
        if !is_known {
            self.publish(change);
        }
    }

    fn add_row(&mut self, body: RowBody) -> RowId {
        let row = self.row_ids.row(body);
        let id = row.id;
        self.publish(Change::Row {
            change: RowChange::Added { row },
        });
        id
    }

    fn add_remark(&mut self, remark: Remark) -> RowId {
        self.add_row(RowBody::Remark { remark })
    }

    fn remember(&mut self, remembered: Remembered) {
        if matches!(remembered.what, Memory::SeenMode(_)) {
            self.seen_mode = Some(remembered.clone());
        }
        self.effects.push_back(Effect::Remember(remembered));
    }

    fn log(&mut self, note: LogNote) {
        self.effects.push_back(Effect::Log(note));
    }

    /// What was told again stands as it is from here on.
    fn end_history(&mut self) {
        if self.history.take().is_some() {
            self.interrupt_calls(Told::InHistory, RowId(0));
        }
    }

    /// Does what the client has waiting, until nothing follows from it.
    fn settle(&mut self, now: Instant) {
        loop {
            while let Some(heard) = self.next_heard() {
                self.take_heard(heard, now);
            }
            let waited = self.waiting.len();
            self.send_when_held(now);
            if self.waiting.len() == waited {
                break;
            }
        }
        self.tell_standing();
    }

    fn next_heard(&mut self) -> Option<Heard> {
        if self.heard.is_empty() {
            self.write_steps();
        }
        self.heard.pop_front()
    }

    /// The lines of an answer or a stop, ahead of what is told of it.
    fn write_steps(&mut self) {
        while let Some(step) = self.client.next_step() {
            match step {
                Step::Write(said) => self.effects.push_back(Effect::Write(said)),
                Step::Hear(heard) => self.heard.push_back(heard),
            }
        }
    }

    fn tell_standing(&mut self) {
        let view = self.view();
        let standing = match (&view.phase, view.cards.first()) {
            (Phase::AtRest | Phase::Broken { .. }, _) => Standing::NoProgram,
            (Phase::Starting, None) => Standing::Starting,
            (_, Some(card)) => Standing::WaitsForPerson {
                card: card.id,
                turn: card.turn,
            },
            (Phase::Working { turn, .. }, None) => Standing::Works(*turn),
            (Phase::Ready | Phase::Failed { .. }, None) => Standing::Rests,
        };
        if standing != self.standing {
            self.standing = standing;
            self.effects.push_back(Effect::Stands(standing));
        }
    }
}
