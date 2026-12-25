//! The Compile turn in the app. `compile_turn` runs one turn on the blocking pool, streams its
//! progress over a channel and answers with how it ended. Its ticket is one `llm_chat_prepare`
//! made, so Stop, a reloaded or closed window and quitting end it as they end the panel's turn
//! (`super::super::command`): the send in flight is dropped and its end recorded, and nothing
//! more is read or sent.

use std::sync::Arc;

use futures_util::future::{Either, select};
use tauri::ipc::Channel;

use super::super::command::{Starting, TurnControl};
use super::super::outbound::{Keys, LoggedOutbound};
use super::super::protocol::{AgentTurnEvent, ProviderName};
use super::super::rounds::Sink;
use super::COMPILE_PAGES_PER_TURN;
use super::folder::VaultFolder;
use super::model_text::{SCREEN_CONTEXT_BLOCK, TOOLS, system_prompt};
use super::protocol::{CompileTurnEnd, CompileTurnRequest};
use super::tools::Tools;
use super::turn::{Spoken, run_turn};
use crate::llm::folder_side::{FolderSide, InstalledFolderSide};
use crate::llm::logged::{Network, Transport};
use crate::llm::requests;
use atlas_contract::coded_error::coded;

/// The brief and the names the system prompt repeats. The longest brief is 64 KB
/// (`COMPILE_BRIEF_BYTE_LIMIT`).
const MAX_REQUEST_BYTES: usize = 256 * 1024;
/// A path, an address and a model's name are never prose.
const MAX_NAME_BYTES: usize = 4 * 1024;

/// A local model has no key, and no key is read for one.
struct NoKeys;

impl Keys for NoKeys {
    fn key(&self, _provider: ProviderName) -> Result<String, String> {
        Err(coded("no-key", ""))
    }
}

/// The Library's end of the turn. One that can no longer hear it stops it.
struct ChannelSink<'a> {
    channel: &'a Channel<AgentTurnEvent>,
    control: &'a TurnControl,
}

impl Sink for ChannelSink<'_> {
    fn emit(&mut self, event: AgentTurnEvent) {
        if self.channel.send(event).is_err() {
            self.control.halt();
        }
    }
}

/// The checks that need no disk: only names and prose of a size the Library writes.
fn check_request(turn: &CompileTurnRequest) -> Result<(), String> {
    let named = turn.targets.iter().chain(&turn.review_pages);
    let texts = turn.brief.len() + named.map(String::len).sum::<usize>();
    if texts > MAX_REQUEST_BYTES {
        return Err(coded("request-too-large", MAX_REQUEST_BYTES));
    }
    if [&turn.vault_path, &turn.base_url, &turn.model]
        .iter()
        .any(|name| name.len() > MAX_NAME_BYTES)
    {
        return Err(coded("request-invalid", ""));
    }
    Ok(())
}

fn run_in_app(
    turn: &CompileTurnRequest,
    control: &TurnControl,
    events: &Channel<AgentTurnEvent>,
    transport: &dyn Transport,
    folder_side: &dyn FolderSide,
) -> Result<CompileTurnEnd, String> {
    let vault = folder_side.granted_vault(&turn.vault_path)?;
    let mut folder = VaultFolder::open(&vault, &turn.pages, control, folder_side)?;
    let mut outbound = LoggedOutbound::new(
        &vault,
        ProviderName::Local,
        Some(&turn.base_url),
        control,
        transport,
        &NoKeys,
        folder_side,
    );
    let tools = Tools::new(
        &turn.sources,
        turn.pages.iter().map(|page| page.slug.as_str()),
        &turn.model,
        COMPILE_PAGES_PER_TURN,
        &mut folder,
    );
    let system = system_prompt(&turn.model, &turn.targets, &turn.review_pages);
    Ok(run_turn(
        Spoken {
            model: &turn.model,
            system: &system,
            screen_context_block: SCREEN_CONTEXT_BLOCK,
            brief: &turn.brief,
        },
        &TOOLS,
        tools,
        &mut outbound,
        &mut ChannelSink {
            channel: events,
            control,
        },
        &|| control.is_halted(),
    ))
}

/// Runs one turn to its end. `Err` only when none could start, or the runner itself failed: its
/// message stays here, since it may quote anything the turn held.
pub(super) async fn drive(
    window: String,
    request_id: String,
    turn: CompileTurnRequest,
    events: Channel<AgentTurnEvent>,
    transport: Arc<dyn Transport>,
    folder_side: InstalledFolderSide,
) -> Result<CompileTurnEnd, String> {
    check_request(&turn)?;
    let mut ticket = requests::registry().claim(&window, &request_id)?;
    let control = Arc::new(TurnControl::new(&window, &request_id, ""));
    let _tracked = Starting::track(&control);
    let work = tauri::async_runtime::spawn_blocking({
        let control = Arc::clone(&control);
        move || run_in_app(&turn, &control, &events, &*transport, &*folder_side)
    });
    let finished = match select(work, &mut ticket.receiver).await {
        Either::Left((finished, _)) => finished,
        Either::Right((_, work)) => {
            control.halt();
            work.await
        }
    };
    finished.map_err(|_| coded("request-failed", ""))?
}

/// One Compile turn with the model on this computer, asked for when the person presses Compile.
/// It proposes pages; `allow` in the Library writes them.
#[tauri::command(async)]
pub async fn compile_turn(
    window: tauri::WebviewWindow,
    folder_side: tauri::State<'_, InstalledFolderSide>,
    request_id: String,
    turn: CompileTurnRequest,
    events: Channel<AgentTurnEvent>,
) -> Result<CompileTurnEnd, String> {
    drive(
        window.label().to_string(),
        request_id,
        turn,
        events,
        Arc::new(Network),
        Arc::clone(&folder_side),
    )
    .await
}
