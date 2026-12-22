//! Which TCP ports this account's programs listen on, and who holds each.

use serde::Serialize;

use super::attribute::ToolGroup;

#[cfg_attr(not(test), expect(dead_code, reason = "no sample reads ports yet"))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum PortHolder {
    Session { pid: u32 },
    Outside,
}

/// Names one entry of the offers Rust holds, never reused in an app run. The same process and port
/// keep their id from sample to sample; anything else about the process stays in Rust.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ServerStopOffer {
    pub(crate) id: u64,
}

/// One row a port and holder. A port under an agent program the page did not send has no row.
#[derive(Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PortRow {
    pub(crate) port: u16,
    pub(crate) holder: PortHolder,
    pub(crate) tool: ToolGroup,
    /// The program's name for an outside holder; `None` for a session's.
    pub(crate) name: Option<String>,
    /// The listening process's own memory; `None` when not read.
    pub(crate) memory_bytes: Option<u64>,
    /// `None`: no Stop for this one.
    pub(crate) stop: Option<ServerStopOffer>,
}

/// Leaves out the names, so no log line, error or panic message can carry them.
impl std::fmt::Debug for PortRow {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("PortRow")
            .field("port", &self.port)
            .field("holder", &self.holder)
            .field("tool", &self.tool)
            .field("stop", &self.stop)
            .finish_non_exhaustive()
    }
}
