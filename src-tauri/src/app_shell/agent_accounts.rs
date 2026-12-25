//! The page's side of who is signed in to an agent's tool. The page names a tool, never a program
//! or an argument, and no address is logged.

use std::time::Duration;

use tauri::State;
use terminal_host::{Answered, Question, SignIns, Tool};

const PATIENCE: Duration = Duration::from_secs(20);

/// None when the person's shell and the tool took longer than [`PATIENCE`]. The tool is still asked,
/// and the next call waits for the same answer. Quit waits for no answer, as the tool finishes
/// without Atlas, so this is not counted among the work a quit lets finish.
#[tauri::command]
pub(crate) async fn agent_sign_in(
    sign_ins: State<'_, SignIns>,
    tool: Tool,
) -> Result<Option<Answered>, String> {
    let sign_ins = sign_ins.inner().clone();
    tauri::async_runtime::spawn_blocking(move || sign_ins.ask(&Question { tool }, PATIENCE))
        .await
        .map_err(|error| error.to_string())
}
