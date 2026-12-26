//! Begins a conversation, and gives one whose program ended a new one.

use std::sync::atomic::AtomicU32;
use std::sync::{Arc, Mutex};

use act_door::StreamOwner;
use agent_programs::adapter_of;
use agent_protocol::ModeId;
use serde_json::{Map, Value};
use tauri::async_runtime::block_on;
use tokio::task::JoinHandle;
use turn_engine::{Asking, Beginning, HeldIn, HolderRemark, Standing, hold};

use super::Conversations;
use super::facts::FactsOf;
use super::held::{
    HeldConversation, Known, NeedsOfConversations, ProgramNow, RunningProgram, TakenPlace, locked,
};
use super::host::{AppHost, Writer};
use super::operations::{ConversationItem, ConversationShown, ProgramShown};
use super::undo::UndoOfTurns;
use crate::acp::session::held_program::{End, HeldProgram, Listener, ProgramAsked};
use agent_setup::agent_process::Tree;
use agent_setup::launch::codex_config::VaultServer;

/// Which conversation a start is for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Place {
    pub(super) id: String,
    pub(super) window: String,
    pub(super) runtime_id: String,
    /// The vault as it was opened.
    pub(super) vault: String,
    pub(super) fix_id: Option<String>,
    /// The name its sessions give the Atlas server.
    pub(super) atlas_server: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum NotStarted {
    /// The app itself is not there to start one.
    NoApp,
    AlreadyRuns,
    /// As many run as may.
    NoPlace,
    /// The one before it was to end, and nobody knows that it has.
    OneStillRuns,
    /// The conversation says why.
    ProgramFailed,
}

impl Conversations {
    /// Blocks until its program runs and is spoken to.
    pub(super) fn start(
        &self,
        place: &Place,
        folder: String,
        vault_server: VaultServer,
        beginning: Beginning,
    ) -> Result<(), NotStarted> {
        let needs = self.needs().ok_or(NotStarted::NoApp)?;
        let held = self.get(&place.id);
        let runs =
            |held: &Arc<HeldConversation>| locked(&held.known).standing != Standing::NoProgram;
        if held.as_ref().is_some_and(runs) {
            return Err(NotStarted::AlreadyRuns);
        }
        if let Some(held) = &held {
            see_the_one_before_gone(needs, held)?;
        }
        let taken = self.take_a_place().ok_or(NotStarted::NoPlace)?;
        let conversation = held.unwrap_or_else(|| {
            let begun = Arc::new(self.begun(needs, place));
            self.keep_asking(Arc::clone(&begun));
            begun
        });
        let asking = self.asking();
        let asked = ProgramAsked {
            window: place.window.clone(),
            runtime_id: place.runtime_id.clone(),
            cwd: folder,
            fix_id: place.fix_id.clone(),
            vault_server,
            asking,
        };
        let started = needs.programs.start(asked).map_err(|why| {
            log::warn!("an agent did not start: {why}");
            conversation.show(ConversationItem::NotStarted { why });
            NotStarted::ProgramFailed
        })?;
        speak(needs, &conversation, started, asking, beginning, taken)?;
        // The setting may have gone on while it started, and a file may be one nobody can read.
        self.end_if_it_keeps_an_allow(&conversation);
        Ok(())
    }

    fn begun(&self, needs: &NeedsOfConversations, place: &Place) -> HeldConversation {
        let shown = Arc::new(StreamOwner::new(ConversationShown::default()));
        let program = Arc::new(ProgramNow::default());
        let known = Arc::new(Mutex::new(Known::NOTHING_YET));
        let undo = UndoOfTurns::kept_in(place.vault.clone());
        let host = AppHost {
            conversations: self.clone(),
            programs: Arc::clone(&needs.programs),
            door: needs.door.clone(),
            program: Arc::clone(&program),
            shown: Arc::clone(&shown),
            known: Arc::clone(&known),
            undo: undo.clone(),
            facts: FactsOf {
                agents: needs.agents.clone(),
                session: String::new(),
                vault: place.vault.clone(),
                check: Arc::clone(&needs.check),
            },
            writer: Writer::through(Arc::clone(&needs.programs), Arc::clone(&shown)),
        };
        let held_in = HeldIn {
            conversation: place.id.clone(),
            atlas_server: place.atlas_server.clone(),
        };
        let adapter = adapter_of(&place.runtime_id);
        let runtime = tauri::async_runtime::handle();
        let held = hold(runtime.inner(), held_in, adapter, self.asking(), host);
        self.watch(place.id.clone(), held.ends);
        HeldConversation {
            id: place.id.clone(),
            window: place.window.clone(),
            page: AtomicU32::new(self.pages_of(&place.window)),
            runtime_id: place.runtime_id.clone(),
            vault: place.vault.clone(),
            fix_id: place.fix_id.clone(),
            handle: held.handle,
            shown,
            undo,
            program,
            known,
        }
    }
}

impl Conversations {
    fn end_failed(&self, id: &str) {
        let program = self.let_go(id).and_then(|failed| failed.program.get());
        let ended = program
            .zip(self.needs())
            .map(|(program, needs)| program.end(needs.programs.as_ref(), End::ForGood));
        if let Some(Err(error)) = ended {
            log::warn!("the agent of a conversation that failed kept running: {error}");
        }
    }

    /// A conversation whose task failed answers nobody: it is let go, which its page is told, and its
    /// program ends with it.
    pub(super) fn watch(&self, conversation: String, task: JoinHandle<()>) {
        let conversations = self.clone();
        drop(tauri::async_runtime::spawn(async move {
            let Err(failed) = task.await else { return };
            log::error!("the task of a conversation failed: {failed}");
            let end = move || conversations.end_failed(&conversation);
            drop(tauri::async_runtime::spawn_blocking(end).await);
        }));
    }
}

/// Blocks until the program before is gone. The conversation says that none runs from the moment one is to
/// end, and nothing starts beside one whose end is not known.
fn see_the_one_before_gone(
    needs: &NeedsOfConversations,
    held: &HeldConversation,
) -> Result<(), NotStarted> {
    let Some(before) = held.program.get() else {
        return Ok(());
    };
    match before.end(needs.programs.as_ref(), End::ForGood) {
        Ok(Tree::Gone) => Ok(()),
        became => {
            log::warn!("no agent starts beside one that may still run: {became:?}");
            Err(NotStarted::OneStillRuns)
        }
    }
}

/// Has the conversation speak to a program that just started.
fn speak(
    needs: &NeedsOfConversations,
    conversation: &Arc<HeldConversation>,
    started: HeldProgram,
    asking: Asking,
    mut beginning: Beginning,
    taken: TakenPlace,
) -> Result<(), NotStarted> {
    let running = RunningProgram::new(started.session.clone(), asking);
    if conversation.fix_id.is_some() {
        match started.fix {
            Some(fix) => {
                beginning.work_mode = Some(ModeId::new(fix.mode));
                if let Some(Value::Object(meta)) = fix.session_meta {
                    let told = beginning.opening.meta.get_or_insert_default();
                    add_to(told, meta);
                }
            }
            None => beginning.remarks.push(HolderRemark::CommandsAsk),
        }
    }
    // Before the conversation says so itself, or a second start would find none.
    locked(&conversation.known).standing = Standing::Starting;
    drop(taken);
    // Before the conversation is told: its first line goes to this program.
    conversation.program.set(running.clone());
    let program = ProgramShown {
        session: started.session,
        pid: started.pid,
    };
    conversation.show(ConversationItem::Program { program });
    let Ok(Ok(lines)) = block_on(conversation.handle.open(beginning)) else {
        if let Err(error) = running.end(needs.programs.as_ref(), End::ForGood) {
            log::warn!("an agent nobody speaks to kept running: {error}");
        }
        return Err(NotStarted::AlreadyRuns);
    };
    let (beside, notice) = (Arc::downgrade(conversation), Arc::downgrade(conversation));
    (started.listen)(Listener {
        lines,
        beside: Box::new(move |line| {
            if let Some(conversation) = beside.upgrade() {
                conversation.show(ConversationItem::Beside { line });
            }
        }),
        notice: Box::new(move |notice_told| {
            if let Some(conversation) = notice.upgrade() {
                let notice = notice_told;
                conversation.show(ConversationItem::Notice { notice });
            }
        }),
        was_asked: running.was_asked,
        has_ended: running.has_ended,
    });
    Ok(())
}

/// What Atlas itself starts the program with goes over what the page says of the same.
pub(super) fn add_to(told: &mut Map<String, Value>, of_atlas: Map<String, Value>) {
    for (name, value) in of_atlas {
        match (told.get_mut(&name), value) {
            (Some(Value::Object(told)), Value::Object(value)) => told.extend(value),
            (_, value) => drop(told.insert(name, value)),
        }
    }
}
