//! The turn's tool server: the conversation's bundled MCP child (`vault_agent_tools`), whose
//! allowlist, cleared environment and reply cut apply to every call. Each reply is
//! remembered there for the audit line of the body that carries it.

use serde_json::Value;

use super::ordered_json::{self, Json};
use super::provider::AgentTool;
use super::rounds::Server;
use super::tool_branches::ServerReply;
use crate::coded_error::coded;
use crate::vault_agent_tools::{Conversations, Program, allowed_tools, folder_to_connect};

pub(super) struct BridgeServer<'a> {
    conversations: &'a Conversations,
    program: &'a (dyn Fn() -> Result<Program, String> + Send + Sync),
    window: &'a str,
    conversation: &'a str,
    vault_path: &'a str,
}

impl<'a> BridgeServer<'a> {
    pub(super) fn new(
        conversations: &'a Conversations,
        program: &'a (dyn Fn() -> Result<Program, String> + Send + Sync),
        window: &'a str,
        conversation: &'a str,
        vault_path: &'a str,
    ) -> Self {
        BridgeServer {
            conversations,
            program,
            window,
            conversation,
            vault_path,
        }
    }
}

impl Server for BridgeServer<'_> {
    fn tools(&self) -> Vec<AgentTool> {
        allowed_tools()
            .iter()
            .map(AgentTool::from_catalog)
            .collect()
    }

    fn call(&mut self, name: &str, args: &Json) -> Result<ServerReply, String> {
        // The model's arguments as it wrote them; the child reads them as JSON, key order aside.
        let arguments: Value = serde_json::from_str(&ordered_json::to_text(args))
            .map_err(|_| coded("tool-arguments-invalid", name))?;
        let reply = self.conversations.call(
            || (self.program)(),
            self.window,
            self.conversation,
            self.vault_path,
            name,
            &arguments,
        )?;
        Ok(ServerReply {
            text: reply.text,
            is_error: reply.is_error,
            wrote_nothing: reply.wrote_nothing,
        })
    }

    fn folder_to_connect(&self, project: Option<&str>) -> Option<String> {
        folder_to_connect(self.vault_path, project)
    }
}
