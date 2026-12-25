//! The turn's tool server: the conversation's tools, as the root's `FolderSide` runs them. Its
//! allowlist, cleared environment and reply cut apply to every call. Each reply is remembered
//! there for the audit line of the body that carries it.

use serde_json::Value;

use super::ordered_json::{self, Json};
use super::protocol::ProviderName;
use super::provider::AgentTool;
use super::rounds::Server;
use super::tool_branches::ServerReply;
use crate::llm::folder_side::{Conversation, FolderSide, ToolCall};
use atlas_contract::coded_error::coded;

pub(super) struct BridgeServer<'a> {
    folder_side: &'a dyn FolderSide,
    conversation: Conversation<'a>,
    provider: ProviderName,
    vault_path: &'a str,
}

impl<'a> BridgeServer<'a> {
    pub(super) fn new(
        folder_side: &'a dyn FolderSide,
        conversation: Conversation<'a>,
        provider: ProviderName,
        vault_path: &'a str,
    ) -> Self {
        BridgeServer {
            folder_side,
            conversation,
            provider,
            vault_path,
        }
    }
}

impl Server for BridgeServer<'_> {
    fn tools(&self) -> Vec<AgentTool> {
        self.folder_side.tools()
    }

    fn call(&mut self, name: &str, args: &Json) -> Result<ServerReply, String> {
        // The model's arguments as it wrote them; the child reads them as JSON, key order aside.
        let arguments: Value = serde_json::from_str(&ordered_json::to_text(args))
            .map_err(|_| coded("tool-arguments-invalid", name))?;
        self.folder_side.call(&ToolCall {
            conversation: self.conversation,
            provider: self.provider,
            vault_path: self.vault_path,
            name,
            arguments: &arguments,
        })
    }

    fn folder_to_connect(&self, project: Option<&str>) -> Option<String> {
        self.folder_side.folder_to_connect(self.vault_path, project)
    }
}
