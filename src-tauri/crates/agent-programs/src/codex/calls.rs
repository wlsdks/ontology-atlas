use std::borrow::Cow;

use serde_json::{Map, Value};
use turn_judge::{AgentAsks, CallDoes, ServerFrom};

use super::patch;
use super::step::{PATCH, plain};
use crate::calls::{FilesOfACall, ReadsCalls, TextOf};

/// By its hooks (`rust-v0.180.0`, `codex-rs/core/src/tools`).
#[derive(Debug, Clone, Copy)]
pub struct CallsOfCodex;

impl ReadsCalls for CallsOfCodex {
    fn in_a_tool<'a>(&self, server: &'a str) -> Cow<'a, str> {
        plain(server).into()
    }

    fn does(&self, tool: &str, _: &Map<String, Value>, _: Option<&str>) -> CallDoes {
        match tool {
            PATCH => CallDoes::Writes,
            "Bash" | "write_stdin" => CallDoes::Runs,
            // A helper works in the same sandbox, and each call of it is told of as well.
            "spawn_agent"
            | "send_message"
            | "followup_task"
            | "wait_agent"
            | "list_agents"
            | "list_agent_models"
            | "update_plan"
            | "view_image"
            | "web_search"
            | "tool_search"
            | "request_user_input"
            | "request_permissions"
            | "list_mcp_resources"
            | "list_mcp_resource_templates"
            | "read_mcp_resource"
            | "get_context_remaining"
            | "new_context"
            | "curr_time"
            | "sleep"
            | "wait_for_environment" => CallDoes::Reads,
            _ => CallDoes::NotKnown,
        }
    }

    fn files(
        &self,
        tool: &str,
        input: &Map<String, Value>,
        now: &dyn Fn(&str) -> TextOf,
    ) -> FilesOfACall {
        if tool != PATCH {
            return FilesOfACall::None;
        }
        let given = input.get("command").and_then(Value::as_str);
        given
            .and_then(|given| patch::leaves(given, now))
            .map_or(FilesOfACall::NotTold, FilesOfACall::These)
    }

    /// It does not say. Atlas gives its own a name that no other has.
    fn server_from(&self, _: Option<&str>) -> ServerFrom {
        ServerFrom::TheRun
    }

    /// Nor does it say that nobody is asked, and where a limit holds it is called so that its own rules do.
    fn asks(&self, _: Option<&str>) -> AgentAsks {
        AgentAsks::ThePerson
    }

    /// Its sandbox holds a patch and a command, and the tools of Atlas are set to ask. What another server does
    /// neither of them sees.
    fn holds_by_itself(&self, does: CallDoes) -> bool {
        does != CallDoes::NotKnown
    }
}
