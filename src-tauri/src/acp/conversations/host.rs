//! What the engine has the app do for one conversation.

use std::sync::{Arc, Mutex};

use act_door::{Door, StreamOwner};
use tokio::sync::{mpsc, oneshot};
use turn_engine::{
    Change, EndBecause, Host, JudgedAnswer, Judging, LogNote, Notice, Remembered, Says, Standing,
    TurnId, TurnOutcome, UndoStep,
};

use agent_protocol::ModelId;

use super::Conversations;
use super::facts::FactsOf;
use super::held::{Known, ProgramNow, locked, show};
use super::operations::{AgentConversation, ConversationItem, RememberedShown, RequestAnswer};
use super::undo::UndoOfTurns;
use crate::acp::session::held_program::{End, Programs};
use crate::blocking::run_blocking;

/// Lines that wait while the program reads an earlier one. Past it a line is lost, and the conversation
/// told so.
const WAITING_LINES: usize = 64;

struct Line {
    program: String,
    text: String,
    written: oneshot::Sender<()>,
}

pub(super) struct AppHost {
    pub(super) conversations: Conversations,
    pub(super) programs: Arc<dyn Programs>,
    pub(super) door: Door,
    pub(super) program: Arc<ProgramNow>,
    pub(super) shown: Arc<StreamOwner<AgentConversation>>,
    pub(super) known: Arc<Mutex<Known>>,
    pub(super) undo: UndoOfTurns,
    /// What the questions are looked at with, for a program yet to be named.
    pub(super) facts: FactsOf,
    pub(super) writer: Writer,
}

/// Writes lines one after another. Dropped, it writes those it has and ends.
pub(super) struct Writer(mpsc::Sender<Line>);

impl Writer {
    pub(super) fn through(
        programs: Arc<dyn Programs>,
        shown: Arc<StreamOwner<AgentConversation>>,
    ) -> Self {
        let (lines, mut waiting) = mpsc::channel::<Line>(WAITING_LINES);
        drop(tauri::async_runtime::spawn(async move {
            while let Some(line) = waiting.recv().await {
                match programs.send(&line.program, line.text).await {
                    Ok(()) => drop(line.written.send(())),
                    Err(why) => {
                        log::warn!(
                            "acp session {}: a line was not written: {why}",
                            line.program
                        );
                        show(&shown, ConversationItem::NotWritten { why });
                    }
                }
            }
        }));
        Self(lines)
    }
}

impl Host for AppHost {
    fn write(&mut self, text: String, written: oneshot::Sender<()>) {
        let Some(program) = self.program.get() else {
            return;
        };
        let line = Line {
            program: program.session,
            text,
            written,
        };
        if self.writer.0.try_send(line).is_err() {
            log::warn!("a line for an agent was lost: too many wait before it");
        }
    }

    fn end_program(&mut self, because: EndBecause) {
        log::info!("an agent is ended: {because:?}");
        let Some(program) = self.program.get() else {
            return;
        };
        let programs = Arc::clone(&self.programs);
        // Not refused while the app closes: what it leaves the quit ends.
        drop(tauri::async_runtime::spawn_blocking(move || {
            if let Err(error) = program.end(programs.as_ref(), End::ForGood) {
                log::warn!("an agent kept running: {error}");
            }
        }));
    }

    fn publish(&mut self, change: Change) {
        match &change {
            Change::Session { session } => {
                locked(&self.known).session = Some(session.as_str().to_string());
                self.undo.is_of(session.as_str());
            }
            Change::CardOpened { card } => locked(&self.known).cards.push(Arc::clone(card)),
            Change::CardClosed { card, .. } => {
                locked(&self.known).cards.retain(|open| open.id != *card);
            }
            _ => {}
        }
        show(&self.shown, ConversationItem::Changed { change });
    }

    fn stands(&mut self, standing: Standing) {
        locked(&self.known).standing = standing;
    }

    fn judge(&mut self, judging: Judging, found: oneshot::Sender<Says>) {
        let Some(program) = self.program.get() else {
            return;
        };
        let facts = FactsOf {
            session: program.session,
            ..self.facts.clone()
        };
        drop(tauri::async_runtime::spawn(run_blocking(move || {
            if let Some(says) = facts.found(&judging) {
                let _ = found.send(says);
            }
            Ok(())
        })));
    }

    fn allow(&mut self, judged: JudgedAnswer) {
        let (door, conversations) = (self.door.clone(), self.conversations.clone());
        drop(tauri::async_runtime::spawn(run_blocking(move || {
            // Refused, the answer is dropped, and the person is asked.
            let carried = door.by_proof::<RequestAnswer, _>(&Arc::new(conversations), judged);
            carried.map_err(|failure| {
                log::warn!("an allow of the judge was not carried: {}", failure.code());
                failure.code().to_string()
            })
        })));
    }

    fn undo(&mut self, step: UndoStep) {
        self.undo.tell(step);
    }

    fn turn_ended(&mut self, _: TurnId, _: &TurnOutcome) {}

    fn remember(&mut self, remembered: Remembered) {
        let remembered = RememberedShown::of(remembered);
        show(&self.shown, ConversationItem::Remembered { remembered });
    }

    fn remember_model(&mut self, model: ModelId) {
        show(&self.shown, ConversationItem::ModelKept { model });
    }

    fn log(&mut self, note: LogNote) {
        match note {
            LogNote::Protocol(Notice::Declined { method }) => {
                let method = named_in_the_protocol(&method).unwrap_or("one not of the protocol");
                log::info!("a conversation with an agent: it asked for {method}, and was refused");
            }
            note => log::info!("a conversation with an agent: {note:?}"),
        }
    }
}

/// The rest of what a program asks for is its own text, which the log of the app takes none of.
fn named_in_the_protocol(method: &str) -> Option<&'static str> {
    let of_the_client = [
        "elicitation/create",
        "fs/read_text_file",
        "fs/write_text_file",
        "terminal/create",
        "terminal/kill",
        "terminal/output",
        "terminal/release",
        "terminal/wait_for_exit",
    ];
    of_the_client.into_iter().find(|known| *known == method)
}
