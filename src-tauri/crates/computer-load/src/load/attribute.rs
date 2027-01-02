//! Whose load a process is: the session it counts for and the tool group it is shown in.

use std::collections::BTreeMap;
use std::path::Path;

use serde::Serialize;

use machine_facts::{AgentTool, Runtime};

use super::commands::CommandLoad;

/// How a process is shown, by its kernel program name from a closed list.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[cfg_attr(
    any(test, feature = "typescript"),
    derive(ts_rs::TS),
    ts(rename = "LoadTool")
)]
#[serde(rename_all = "camelCase")]
pub(crate) enum ToolGroup {
    Agent,
    Node,
    Rust,
    Java,
    Xcode,
    Python,
    Git,
    Other,
}

pub(crate) fn group_for(name: &str, tool: Option<AgentTool>) -> ToolGroup {
    if tool.is_some() {
        return ToolGroup::Agent;
    }
    match Runtime::named(name) {
        Some(Runtime::Node) => return ToolGroup::Node,
        Some(Runtime::Python) => return ToolGroup::Python,
        None => {}
    }
    match name {
        "claude" | "codex" => ToolGroup::Agent,
        "cargo" | "rustc" | "rustdoc" | "clippy-driver" => ToolGroup::Rust,
        "java" => ToolGroup::Java,
        "xcodebuild" | "clang" | "swift-frontend" | "ld" => ToolGroup::Xcode,
        "git" => ToolGroup::Git,
        _ => ToolGroup::Other,
    }
}

/// Gradle keeps an idle daemon in `<Gradle home>/daemon/<version>`; while it builds, its working
/// folder is the build's own, which places it in that worktree instead.
pub(crate) fn is_gradle_daemon_folder(folder: &Path) -> bool {
    let daemon = folder.parent();
    let home = daemon.and_then(Path::parent);
    daemon
        .and_then(Path::file_name)
        .is_some_and(|name| name == "daemon")
        && home
            .and_then(Path::file_name)
            .is_some_and(|name| name == ".gradle")
}

/// One process whose usage was read this sample.
#[derive(Debug, Clone)]
pub(crate) struct Measured {
    pub(crate) pid: u32,
    /// Seconds since the epoch.
    pub(crate) started_at: Option<i64>,
    pub(crate) tool: Option<AgentTool>,
    pub(crate) name: String,
    /// The pid of the session it is credited to: an Atlas agent session's, else that of the nearest
    /// agent program above it the page sent.
    pub(crate) session: u32,
    pub(crate) memory_bytes: u64,
    /// `None` on the first sample, or after a pause long enough to make a rate meaningless.
    pub(crate) cpu_cores: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct LoadGroup {
    pub(crate) tool: ToolGroup,
    pub(crate) count: u32,
    pub(crate) memory_bytes: u64,
    /// Cores busy over the sample: 1.0 is one core for all of it; none on the first sample.
    pub(crate) cpu_cores: Option<f64>,
}

#[expect(
    clippy::option_option,
    reason = "the outer None is not asked or not read, the inner None is asked and empty"
)]
/// One session's own command tree, whichever folders it works in.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SessionLoad {
    pub(crate) memory_bytes: u64,
    pub(crate) cpu_cores: Option<f64>,
    /// Every group with a process in the tree, the one with the largest share of the cores or the memory
    /// first.
    pub(crate) groups: Vec<LoadGroup>,
    /// What the agent started and still runs, the oldest first; none for an agent the page did not send.
    pub(crate) commands: Vec<CommandLoad>,
    /// Cores of the programs its step started: absent when the page sent no
    /// step starts, `null` for a session without a step or on the first sample.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(any(test, feature = "typescript"), ts(optional))]
    pub(crate) step_cpu_cores: Option<Option<f64>>,
}

#[derive(Default)]
struct Tally {
    memory_bytes: u64,
    cpu_cores: Option<f64>,
    groups: BTreeMap<ToolGroup, LoadGroup>,
}

pub(super) fn add_cpu(total: Option<f64>, more: Option<f64>) -> Option<f64> {
    match (total, more) {
        (Some(total), Some(more)) => Some(total + more),
        (total, None) => total,
        (None, more) => more,
    }
}

impl Tally {
    fn add(&mut self, tool: ToolGroup, process: &Measured) {
        self.memory_bytes += process.memory_bytes;
        self.cpu_cores = add_cpu(self.cpu_cores, process.cpu_cores);
        let entry = self.groups.entry(tool).or_insert(LoadGroup {
            tool,
            count: 0,
            memory_bytes: 0,
            cpu_cores: None,
        });
        entry.count += 1;
        entry.memory_bytes += process.memory_bytes;
        entry.cpu_cores = add_cpu(entry.cpu_cores, process.cpu_cores);
    }

    fn sorted_groups(&self) -> Vec<LoadGroup> {
        let mut groups: Vec<LoadGroup> = self.groups.values().cloned().collect();
        groups.sort_by(|a, b| {
            b.memory_bytes
                .cmp(&a.memory_bytes)
                .then(a.tool.cmp(&b.tool))
        });
        groups
    }
}

/// The load of each session with a process credited to it. O(processes).
pub(crate) fn by_session(measured: &[Measured]) -> BTreeMap<u32, SessionLoad> {
    let mut sessions: BTreeMap<u32, Tally> = BTreeMap::new();
    for process in measured {
        sessions
            .entry(process.session)
            .or_default()
            .add(group_for(&process.name, process.tool), process);
    }
    sessions
        .into_iter()
        .map(|(pid, tally)| {
            let load = SessionLoad {
                memory_bytes: tally.memory_bytes,
                cpu_cores: tally.cpu_cores,
                groups: tally.sorted_groups(),
                commands: vec![],
                step_cpu_cores: None,
            };
            (pid, load)
        })
        .collect()
}
