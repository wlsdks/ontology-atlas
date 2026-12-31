//! The name an agent goes by in a ticket.

/// What a program calls itself where it connects or is started, and its agent.
const KNOWN: [(&str, &str); 6] = [
    ("codex-mcp-client", "codex"),
    ("codex-acp", "codex"),
    ("claude-mcp-client", "claude-code"),
    ("claude", "claude-code"),
    ("claude-acp", "claude-code"),
    ("gemini-cli-mcp-client", "gemini"),
];

/// A name that is not known stays as it is.
pub(crate) fn of_client(name: &str) -> &str {
    let name = name.trim();
    let known = KNOWN
        .iter()
        .find(|(client, _)| client.eq_ignore_ascii_case(name));
    known.map_or(name, |(_, agent)| agent)
}
