//! The adapter each program is spoken to through over ACP, and nothing else uses.

/// npx takes no dependency published after this instant.
pub(super) const DEPENDENCY_CUTOFF: &str = "2026-12-24T14:01:31.496Z";

const ADAPTER_PACKAGES: &[(&str, &str)] = &[
    (
        "claude-acp",
        "@agentclientprotocol/claude-agent-acp@0.119.2",
    ),
    ("codex-acp", "@agentclientprotocol/codex-acp@2.18.0"),
];

pub(crate) fn adapter_package(runtime_id: &str) -> Option<&'static str> {
    ADAPTER_PACKAGES
        .iter()
        .find(|(id, _)| *id == runtime_id)
        .map(|(_, package)| *package)
}
