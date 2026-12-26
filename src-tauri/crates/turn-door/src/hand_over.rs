use std::sync::Arc;

use serde_json::Value;

use crate::OpenDoor;

/// What an agent is started with to reach a door: a server entry of its own.
#[derive(Debug)]
pub struct HandOver {
    pub name: &'static str,
    /// The entry as the agent takes it among its MCP servers.
    pub entry: Value,
    pub door: OpenDoor,
}

/// `None` only where the hand is not offered: not macOS, or a build without it.
pub type HandFor = Arc<dyn Fn() -> Option<HandOver> + Send + Sync>;
