//! The hooks a config names. `Wired` only means the script stands on disk: whether a hook fires,
//! blocks, or was approved in Codex is session state no file shows.

use answer_format::collation::compare_text;
use answer_format::whitespace::{is_whitespace, trim};
use serde::Serialize;
use serde_json::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum HookStatus {
    Wired,
    /// The guard is silently absent.
    Missing,
    /// The command runs no script file this scan can look for, or one behind a link that was not followed.
    Unresolved,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct HookScriptRef {
    pub path: Option<String>,
    /// As written, so the screen shows what it tried.
    pub command: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct HookFact {
    /// The events the script runs at, joined by ` · `.
    pub events: String,
    #[serde(rename = "ref")]
    pub script: HookScriptRef,
    pub status: HookStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct HookConfigFacts {
    pub config_path: String,
    pub hooks: Vec<HookFact>,
    /// The tool runs a hook only after an approval Atlas cannot read (Codex).
    pub approval_gate: bool,
}

const SCRIPT_RUNNERS: [&str; 9] = [
    "bash", "sh", "zsh", "node", "python", "python3", "bun", "deno", "tsx",
];
const SCRIPT_ENDINGS: [&str; 5] = [".sh", ".mjs", ".cjs", ".js", ".py"];
/// The project-folder prefixes Claude Code documents, with or without a default.
const PROJECT_DIR_PREFIXES: [&str; 3] = [
    "${CLAUDE_PROJECT_DIR}/",
    "${CLAUDE_PROJECT_DIR:-.}/",
    "$CLAUDE_PROJECT_DIR/",
];

/// The script a hook command runs: its first word, or a runner's first argument that is no flag.
/// A later argument (`npx prettier --write src/index.js`) is never taken for the script. `None`
/// when no script file inside the repository can be read from the command. O(command).
///
/// `src/entities/agent-files/model/hook-wiring.ts` reads a config line the same way; the recorded
/// commands in `tests/fixtures/recorded-scans.json` hold both.
pub fn hook_script_path(command: &str) -> Option<String> {
    let mut words = command
        .split(is_whitespace)
        .filter(|word| !word.is_empty())
        .map(|word| word.replace(['"', '\''], ""));
    let program = words.next()?;
    let runs = program.rsplit('/').next().unwrap_or_default();
    let script = if SCRIPT_RUNNERS.contains(&runs) {
        words.find(|word| !word.starts_with('-'))?
    } else {
        program
    };
    if !SCRIPT_ENDINGS.iter().any(|ending| script.ends_with(ending)) {
        return None;
    }
    let inside = PROJECT_DIR_PREFIXES
        .iter()
        .find_map(|prefix| script.strip_prefix(prefix))
        .unwrap_or(&script);
    let path = inside.strip_prefix("./").unwrap_or(inside);
    // A variable left in the path cannot be looked for on disk, and a path spelled as Windows spells one (a
    // drive, a backslash, `%VARIABLE%`) is no name below the repository.
    let is_spelled_as_windows_does = path.contains('\\')
        || path.split('%').count() > 2
        || path
            .strip_prefix(|drive: char| drive.is_ascii_alphabetic())
            .is_some_and(|rest| rest.starts_with(':'));
    let outside = path.contains('$')
        || is_spelled_as_windows_does
        || path.starts_with(['/', '~'])
        || path.split('/').any(|part| part == "..");
    (!outside && !path.is_empty()).then(|| path.to_string())
}

/// Each command of a Claude `settings.json` or a Codex `hooks.json`, which nest alike, with its event.
fn commands_of(config: &Value) -> impl Iterator<Item = (&str, &str)> {
    let events = config.get("hooks").and_then(Value::as_object);
    events.into_iter().flatten().flat_map(|(event, groups)| {
        let groups = groups.as_array().into_iter().flatten();
        groups
            .filter_map(|group| group.get("hooks")?.as_array())
            .flatten()
            .filter_map(|hook| hook.get("command")?.as_str())
            .filter(|command| !trim(command).is_empty())
            .map(move |command| (event.as_str(), command))
    })
}

/// One row per script a config names, ordered by path. O(commands × distinct scripts); a config
/// names a few dozen.
pub(crate) fn collect_hooks(
    config_path: &str,
    config: &str,
    approval_gate: bool,
    exists: impl Fn(&str) -> Option<bool>,
) -> HookConfigFacts {
    let config: Value = serde_json::from_str(config).unwrap_or_default();
    let mut found: Vec<(Vec<&str>, HookScriptRef)> = Vec::new();
    for (event, command) in commands_of(&config) {
        let path = hook_script_path(command);
        let same = found.iter_mut().find(|(_, script)| match &path {
            Some(path) => script.path.as_ref() == Some(path),
            None => script.path.is_none() && script.command == command,
        });
        match same {
            Some((events, _)) if events.contains(&event) => {}
            Some((events, _)) => events.push(event),
            None => found.push((
                vec![event],
                HookScriptRef {
                    path,
                    command: command.to_string(),
                },
            )),
        }
    }
    let mut hooks: Vec<HookFact> = found
        .into_iter()
        .map(|(events, script)| HookFact {
            events: events.join(" · "),
            status: match script.path.as_deref().and_then(&exists) {
                None => HookStatus::Unresolved,
                Some(true) => HookStatus::Wired,
                Some(false) => HookStatus::Missing,
            },
            script,
        })
        .collect();
    hooks.sort_by(|a, b| compare_text(listed_as(a), listed_as(b)));
    HookConfigFacts {
        config_path: config_path.to_string(),
        hooks,
        approval_gate,
    }
}

fn listed_as(hook: &HookFact) -> &str {
    hook.script.path.as_ref().unwrap_or(&hook.script.command)
}
