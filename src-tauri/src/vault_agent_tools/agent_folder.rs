//! The folder and its tools as a model's turn takes them: the port `llm::FolderSide` names,
//! filled with the granted vault and the app's tool conversations.

use std::path::{Path, PathBuf};

use agent_writes::{Copies, OpenedFolders};

use super::turn_undo::StoredTurn;
use super::{
    Program, VaultAgentTool, allowed_tools, bundled_program, conversations, folder_to_connect,
    replies_sent_in,
};
use crate::llm::{
    AgentTool, Conversation, FolderSide, ServerReply, ToolCall, TurnUndo, WriteToHold, tool_schema,
};
use crate::llm_audit::AuditToolReply;

/// Names the program a conversation's child runs for the provider whose model asks.
type ProgramFor = fn(Option<&str>) -> Result<Program, String>;

pub(crate) struct AgentFolder {
    program: ProgramFor,
}

impl AgentFolder {
    /// With the bundled server.
    pub(crate) fn installed() -> Self {
        Self {
            program: bundled_program,
        }
    }

    #[cfg(test)]
    pub(crate) fn running(program: ProgramFor) -> Self {
        Self { program }
    }
}

impl FolderSide for AgentFolder {
    fn granted_vault(&self, vault_path: &str) -> Result<PathBuf, String> {
        crate::vault::GrantedVault::named_or_code(vault_path)
            .map(crate::vault::GrantedVault::into_path)
    }

    fn is_granted(&self, vault: &Path) -> bool {
        crate::vault::is_vault_granted(vault)
    }

    fn tools(&self) -> Vec<AgentTool> {
        allowed_tools().iter().map(AgentTool::from).collect()
    }

    fn call(&self, call: &ToolCall<'_>) -> Result<ServerReply, String> {
        let reply = conversations().call(
            || (self.program)(Some(call.provider.word())),
            call.conversation.window,
            call.conversation.id,
            call.vault_path,
            call.name,
            call.arguments,
        )?;
        Ok(ServerReply {
            text: reply.text,
            is_error: reply.is_error,
            wrote_nothing: reply.wrote_nothing,
        })
    }

    fn folder_to_connect(&self, vault_path: &str, project: Option<&str>) -> Option<String> {
        folder_to_connect(vault_path, project)
    }

    fn opened_folders(&self, vault_path: &str) -> OpenedFolders {
        OpenedFolders::new(
            vault_path,
            crate::vault::opened_project(vault_path).as_deref(),
        )
    }

    fn copies_of(&self, vault_path: &str, files: &[String]) -> Copies {
        crate::vault::copies_of(vault_path, files)
    }

    fn begin_undo(
        &self,
        vault_path: &str,
        conversation: &str,
    ) -> Result<Box<dyn TurnUndo>, String> {
        Ok(Box::new(StoredTurn::begin(vault_path, conversation)?))
    }

    fn hold(&self, write: WriteToHold<'_>) {
        conversations().hold(
            write.conversation.window,
            write.conversation.id,
            write.vault,
            write.id,
            write.name,
            write.arguments,
        );
    }

    fn forget_held(&self, conversation: Conversation<'_>) {
        conversations().forget_held(conversation.window, conversation.id);
    }

    fn replies_in(&self, body: &str) -> Vec<AuditToolReply> {
        replies_sent_in(body)
    }
}

/// The catalog entry as the panel held it.
impl From<&VaultAgentTool> for AgentTool {
    fn from(tool: &VaultAgentTool) -> Self {
        Self {
            name: tool.name.clone(),
            description: tool.description.clone(),
            parameters: tool_schema(&tool.input_schema),
            read_only: tool.read_only,
            previews: tool.previews,
        }
    }
}
