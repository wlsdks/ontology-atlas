//! What a model request takes from the person's folder: whether it may work there, and the tools
//! that work on it. The vault embeds its notes through this module and the tool server speaks its
//! types, so both stand above it, and the root passes them in as one [`FolderSide`].

use std::path::{Path, PathBuf};
use std::sync::Arc;

use agent_writes::{Copies, OpenedFolders};
use serde_json::Value;

use super::agent_turn::protocol::ProviderName;
use super::agent_turn::provider::AgentTool;
use super::agent_turn::tool_branches::ServerReply;
use crate::llm_audit::AuditToolReply;

/// The app's one folder side, managed by the root.
pub(crate) type InstalledFolderSide = Arc<dyn FolderSide>;

/// The conversation of a window that a tool call or a held write belongs to.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Conversation<'a> {
    pub window: &'a str,
    pub id: &'a str,
}

/// One tool call of the model, as the tool server takes it.
#[derive(Debug, Clone, Copy)]
pub(crate) struct ToolCall<'a> {
    pub conversation: Conversation<'a>,
    /// Whose model asks; what the server stamps on a write.
    pub provider: ProviderName,
    pub vault_path: &'a str,
    pub name: &'a str,
    pub arguments: &'a Value,
}

/// A write that waits for the person's card, with exactly the arguments Apply will send.
#[derive(Debug)]
pub(crate) struct WriteToHold<'a> {
    pub conversation: Conversation<'a>,
    /// The granted folder, resolved.
    pub vault: &'a Path,
    pub id: &'a str,
    pub name: &'a str,
    pub arguments: String,
}

/// The undo record of one turn, open until it is dropped.
pub(crate) trait TurnUndo {
    /// Called before the turn writes: what others saved since its last write is set apart, so an
    /// undo leaves it alone.
    fn before_write(&mut self);
    /// Called once that write has landed, failed or been given up.
    fn after_write(&mut self);
}

pub(crate) trait FolderSide: Send + Sync {
    /// The folder the page names, resolved, when it is a granted one.
    fn granted_vault(&self, vault_path: &str) -> Result<PathBuf, String>;
    /// Whether a resolved folder is still granted.
    fn is_granted(&self, vault: &Path) -> bool;
    fn tools(&self) -> Vec<AgentTool>;
    /// `Err` carries the failure text, led by its code.
    fn call(&self, call: &ToolCall<'_>) -> Result<ServerReply, String>;
    /// The code folder a connection of `project` means when it names none; `None` when no folder
    /// is certain.
    fn folder_to_connect(&self, vault_path: &str, project: Option<&str>) -> Option<String>;
    /// The folders a call may name without the person being asked.
    fn opened_folders(&self, vault_path: &str) -> OpenedFolders;
    /// Whether an undo can put back every one of these files.
    fn copies_of(&self, vault_path: &str, files: &[String]) -> Copies;
    /// Takes the copy an undo of the turn restores. `Err` is led by its code.
    fn begin_undo(&self, vault_path: &str, conversation: &str)
    -> Result<Box<dyn TurnUndo>, String>;
    fn hold(&self, write: WriteToHold<'_>);
    fn forget_held(&self, conversation: Conversation<'_>);
    /// Every tool reply `body` carries, for its audit line.
    fn replies_in(&self, body: &str) -> Vec<AuditToolReply>;
}
