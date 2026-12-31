//! What Claude Code is handed for one run: a settings file, which it puts over the person's settings field by
//! field, and beside it the servers.

use agent_talk::program::{Handed, HookLine, HookWay, IsJudged, ReportsBy, ToHandOver};
use serde_json::{Map, Value, json};

use super::status_line::command;

const TOLD: [&str; 12] = [
    "SessionStart",
    "UserPromptSubmit",
    "MessageDisplay",
    "PreToolUse",
    "PostToolUse",
    "PostToolUseFailure",
    "PermissionDenied",
    "Notification",
    "Stop",
    "StopFailure",
    "Interrupt",
    "SessionEnd",
];
/// Claude Code waits for a report, and ends one of an Atlas that hangs after so many seconds.
const TELLS_FOR: u64 = 5;
/// The longest of these is how long Claude Code may take to quit.
const ENDS_FOR: u64 = 1;
/// The hook gives up on Atlas after half of it, and then says so itself.
const JUDGES_FOR: u64 = 10;
/// Claude Code would end one that waits after ten minutes, and the person may be away for longer.
const ASKS_FOR: u64 = 24 * 60 * 60;

pub(super) fn handed(what: ToHandOver<'_>) -> Option<Handed> {
    let ToHandOver {
        rules: mut settings,
        hooks,
        status_line,
        servers,
    } = what;
    if let Some(line) = &status_line {
        let line = json!({ "type": "command", "command": command(line)? });
        settings.insert("statusLine".into(), line);
    }
    if let Some(hooks) = hooks {
        settings.insert("hooks".into(), hooks.clone().into());
    }
    if settings.is_empty() {
        return None;
    }
    let servers = servers.map(|servers| {
        let servers = json!({ "mcpServers": servers });
        servers.to_string().into_bytes()
    });
    Some(Handed {
        settings: Value::from(settings).to_string().into_bytes(),
        servers,
    })
}

pub(super) fn hooks(line: &dyn Fn(HookWay) -> HookLine, judged: IsJudged) -> Map<String, Value> {
    let entry = |way: HookWay, limit: u64| {
        let of = line(way);
        // Without a matcher: one that names a tool would change how Claude Code plans.
        let (command, args) = match of.by {
            ReportsBy::AShell { shell, script } => (
                shell.to_owned(),
                json!(["-fc", script, "atlas", of.folder, of.way, of.refusal]),
            ),
            ReportsBy::OfAtlas {
                program, option, ..
            } => (program, json!([option, of.folder, of.way, of.refusal])),
        };
        json!([{ "hooks": [{
            "type": "command",
            "command": command,
            "args": args,
            "timeout": limit,
        }] }])
    };
    let told = TOLD.map(|name| {
        let limit = if name == "SessionEnd" {
            ENDS_FOR
        } else {
            TELLS_FOR
        };
        let waits = judged != IsJudged::No && name == "PreToolUse";
        let entry = if waits {
            let mut entry = entry(HookWay::Judges, JUDGES_FOR);
            if judged == IsJudged::Yes
                && let Some(hook) = entry
                    .pointer_mut("/0/hooks/0")
                    .and_then(Value::as_object_mut)
            {
                hook.insert("onFailure".into(), "block".into());
            }
            entry
        } else {
            entry(HookWay::Says, limit)
        };
        (name.to_owned(), entry)
    });
    let asked = (
        "PermissionRequest".to_owned(),
        entry(HookWay::Asks, ASKS_FOR),
    );
    told.into_iter().chain([asked]).collect()
}
