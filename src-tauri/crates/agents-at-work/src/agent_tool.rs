use serde::Serialize;

/// The agent program a process is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum AgentTool {
    ClaudeCode,
    Codex,
}

impl AgentTool {
    pub fn of_runtime(runtime_id: &str) -> Option<Self> {
        match runtime_id {
            "claude-acp" => Some(Self::ClaudeCode),
            "codex-acp" => Some(Self::Codex),
            _ => None,
        }
    }
}

impl From<machine_facts::AgentTool> for AgentTool {
    fn from(tool: machine_facts::AgentTool) -> Self {
        match tool {
            machine_facts::AgentTool::ClaudeCode => Self::ClaudeCode,
            machine_facts::AgentTool::Codex => Self::Codex,
        }
    }
}
