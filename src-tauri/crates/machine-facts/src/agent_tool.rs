use std::path::Path;

use machine_calls::processes::{ProcessRecord, Processes};

/// An agent program Atlas recognizes on this computer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum AgentTool {
    ClaudeCode,
    Codex,
}

impl AgentTool {
    /// The one that `command` starts in a terminal.
    pub fn started_by(command: &str) -> Option<Self> {
        tool_for_executable(Path::new(command))
    }
}

/// The program file npm's `@anthropic-ai/claude-code` starts on every computer, macOS too.
const CLAUDE_CODE_OF_NPM: &str = "claude.exe";

/// Claude Code installs as `claude`, as `claude.exe` or as `.../claude/versions/<version>`; Codex as `codex`.
fn tool_for_executable(path: &Path) -> Option<AgentTool> {
    let name = path.file_name()?.to_str()?;
    match name {
        "claude" | CLAUDE_CODE_OF_NPM => return Some(AgentTool::ClaudeCode),
        "codex" => return Some(AgentTool::Codex),
        _ => {}
    }
    let versions = path.parent()?;
    let installed = versions.parent()?;
    (versions.file_name()? == "versions" && installed.file_name()? == "claude")
        .then_some(AgentTool::ClaudeCode)
}

/// The agent a process of kernel name `name` is. An upgrade deletes the file a running agent was
/// started from, and macOS then tells no `executable`; the name alone decides that case.
#[cfg(any(not(target_os = "linux"), test))]
fn agent_tool(name: &str, executable: Option<&Path>) -> Option<AgentTool> {
    match (executable, name) {
        (Some(path), _) => tool_for_executable(path),
        (None, "codex") => Some(AgentTool::Codex),
        (None, "claude" | CLAUDE_CODE_OF_NPM) => Some(AgentTool::ClaudeCode),
        (None, name) => is_claude_code_version(name).then_some(AgentTool::ClaudeCode),
    }
}

/// Claude Code's program file is named by its version, such as `2.1.330`.
#[cfg(any(not(target_os = "linux"), test))]
fn is_claude_code_version(name: &str) -> bool {
    let parts: Vec<&str> = name.split('.').collect();
    parts.len() == 3
        && parts
            .iter()
            .all(|part| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()))
}

/// The name is checked first, so only an agent-looking process pays for its path read.
#[cfg(not(target_os = "linux"))]
pub(crate) fn agent_of(
    record: &ProcessRecord,
    source: &(impl Processes + ?Sized),
) -> Option<AgentTool> {
    let name = record.name.as_str();
    let looks_like_agent = name == "claude"
        || name == CLAUDE_CODE_OF_NPM
        || name == "codex"
        || (!name.is_empty() && name.chars().all(|c| c.is_ascii_digit() || c == '.'));
    looks_like_agent
        .then(|| agent_tool(name, source.executable(record.key.pid()).as_deref()))
        .flatten()
}

/// The program file alone decides.
#[cfg(target_os = "linux")]
pub(crate) fn agent_of(
    record: &ProcessRecord,
    source: &(impl Processes + ?Sized),
) -> Option<AgentTool> {
    tool_for_executable(&source.executable(record.key.pid())?)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An upgrade deletes the file a running agent was started from.
    #[test]
    fn a_program_named_as_an_agent_is_one_only_while_no_path_says_otherwise() {
        for (name, tool) in [
            ("claude", Some(AgentTool::ClaudeCode)),
            ("claude.exe", Some(AgentTool::ClaudeCode)),
            ("2.1.330", Some(AgentTool::ClaudeCode)),
            ("codex", Some(AgentTool::Codex)),
            ("node", None),
            ("7", None),
            ("2.1", None),
            ("2..330", None),
            ("...", None),
        ] {
            assert_eq!(agent_tool(name, None), tool, "{name}");
            assert_eq!(agent_tool(name, Some(Path::new("/opt/other"))), None);
        }
    }

    #[test]
    fn an_agent_is_known_by_its_executable_path() {
        for (path, tool) in [
            ("/Users/a/.local/bin/claude", Some(AgentTool::ClaudeCode)),
            (
                "/a/node_modules/@anthropic-ai/claude-code/bin/claude.exe",
                Some(AgentTool::ClaudeCode),
            ),
            (
                "/Users/a/.local/share/claude/versions/2.1.330",
                Some(AgentTool::ClaudeCode),
            ),
            (
                "/Users/a/.codex/packages/app-server-daemon/bin/codex",
                Some(AgentTool::Codex),
            ),
            ("/usr/bin/node", None),
            ("/opt/x/versions/2.1.0", None),
            ("/bin/zsh", None),
            ("/x/claude-helper", None),
            ("/x/Codex", None),
        ] {
            assert_eq!(tool_for_executable(Path::new(path)), tool, "{path}");
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    #[expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "only a program that runs shows what the kernel tells of one whose file is gone"
    )]
    fn a_running_agent_whose_program_file_was_deleted_is_still_an_agent() {
        use std::io::Read;
        use std::process::{Command, Stdio};

        use machine_calls::processes::KernelProcesses;

        let folder = tempfile::tempdir().expect("a temporary folder");
        for (name, tool) in [
            ("2.1.330", AgentTool::ClaudeCode),
            ("claude.exe", AgentTool::ClaudeCode),
            ("codex", AgentTool::Codex),
        ] {
            let program = folder.path().join(name);
            test_git_settings::place_program(&program);
            let mut stand_in = Command::new(&program)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .spawn()
                .expect("the stand-in starts");
            // macOS kills a program whose file goes before it has started, so it speaks first.
            let says = stand_in.stdout.as_mut().expect("its output");
            says.read_exact(&mut [0]).expect("it runs");
            std::fs::remove_file(&program).expect("its file is deleted");
            let path = KernelProcesses.executable(stand_in.id());
            let listing = crate::listed_processes(&KernelProcesses).expect("a listing");
            let by_pid = listing.by_pid();
            let seen = by_pid
                .get(&stand_in.id())
                .map(|facts| (facts.name.as_str(), facts.tool));
            stand_in.kill().expect("it ends");
            stand_in.wait().expect("it is collected");
            assert_eq!(path, None);
            assert_eq!(seen, Some((name, Some(tool))));
        }
    }
}
