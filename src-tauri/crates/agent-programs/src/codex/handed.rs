//! What Codex is handed for one run, each as one `--config`: the hooks and the servers. Both go beside the
//! person's own, which stay as they are.

use agent_talk::program::{Handed, HookLine, HookWay, IsJudged, ToHandOver};
use serde_json::{Map, Value, json};

use super::toml_words::{key, value};

/// The variable that names the folder of the run to its hooks. A person says yes to the text of a hook, so
/// that text is the same in every run.
pub(super) const FOLDER_VARIABLE: &str = "ATLAS_RUN_FOLDER";

const TOLD: [&str; 6] = [
    "SessionStart",
    "UserPromptSubmit",
    "PreToolUse",
    "PostToolUse",
    "Stop",
    "Interrupt",
];
/// Codex waits for a report, and ends one of an Atlas that hangs after so many seconds.
const TELLS_FOR: u64 = 5;
const ENDS_FOR: u64 = 1;
/// The hook gives up on Atlas after half of it, and then says so itself.
const JUDGES_FOR: u64 = 10;
/// The person may be away for longer than Codex would wait by itself.
const ASKS_FOR: u64 = 24 * 60 * 60;

/// `None` for rules, which Codex has no settings for, and for a server that it could be told of only where
/// every program of the computer reads it. The line under its input line it draws itself.
pub(super) fn handed(what: &ToHandOver<'_>) -> Option<Handed> {
    if !what.rules.is_empty() {
        return None;
    }
    let hooks = value(&Value::Object(what.hooks?.clone()))?;
    let servers = match what.servers {
        Some(handed) => Some(servers(handed)?.into_bytes()),
        None => None,
    };
    Some(Handed {
        settings: format!("hooks={hooks}").into_bytes(),
        servers,
    })
}

pub(super) fn hooks(line: &dyn Fn(HookWay) -> HookLine, judged: IsJudged) -> Map<String, Value> {
    let entry = |way: HookWay, limit: u64| json!([{ "hooks": [{ "type": "command", "command": command(&line(way), way), "timeout": limit }] }]);
    let mut hooks: Map<String, Value> = TOLD
        .into_iter()
        .map(|name| (name.to_owned(), entry(HookWay::Says, TELLS_FOR)))
        .collect();
    hooks.insert("SessionEnd".into(), entry(HookWay::Says, ENDS_FOR));
    hooks.insert("PermissionRequest".into(), entry(HookWay::Asks, ASKS_FOR));
    if judged == IsJudged::Yes {
        let mut entry = entry(HookWay::Judges, JUDGES_FOR);
        if let Some(hook) = entry
            .pointer_mut("/0/hooks/0")
            .and_then(Value::as_object_mut)
        {
            hook.insert("onFailure".into(), "block".into());
        }
        hooks.insert("PreToolUse".into(), entry);
    }
    hooks
}

/// Codex has the person's own shell read it, so it is made of what each of them reads alike.
fn command(line: &HookLine, way: HookWay) -> String {
    let HookLine {
        shell,
        script,
        way: word,
        refusal,
        ..
    } = line;
    let mut command = format!(
        r#"{shell} -fc {} atlas "${FOLDER_VARIABLE}" {word}"#,
        quoted(script)
    );
    if way == HookWay::Judges {
        command.push(' ');
        command.push_str(&quoted(refusal));
    }
    command
}

fn quoted(text: &str) -> String {
    format!("'{}'", text.replace('\'', r"'\''"))
}

fn servers(servers: &Map<String, Value>) -> Option<String> {
    let servers = servers.iter().map(|(name, server)| {
        let server = server.as_object()?;
        Some(format!("{}={}", key(name), value(&reached(server)?)?))
    });
    let servers: Vec<String> = servers.collect::<Option<_>>()?;
    Some(format!("mcp_servers={{{}}}", servers.join(",")))
}

/// What stands in an option can be read by every program of the computer, and a variable or a header may hold
/// a token. Only where Atlas's own server finds its folders is known to be none.
fn reached(server: &Map<String, Value>) -> Option<Value> {
    let has_none = |name: &str| {
        let held = server.get(name).and_then(Value::as_object);
        held.is_none_or(Map::is_empty)
    };
    match server.get("type").and_then(Value::as_str)? {
        "stdio" => {
            let variables = server.get("env").and_then(Value::as_object);
            let is_open = |name: &String| OPEN_VARIABLES.contains(&name.as_str());
            if !variables.is_none_or(|variables| variables.keys().all(is_open)) {
                return None;
            }
            Some(json!({
                "command": server.get("command")?,
                "args": server.get("args")?,
                "env": variables.cloned().unwrap_or_default(),
            }))
        }
        "http" if has_none("headers") => Some(json!({ "url": server.get("url")? })),
        _ => None,
    }
}

/// Paths alone.
const OPEN_VARIABLES: [&str; 3] = ["OATLAS_VAULT", "OATLAS_REPO_ROOT", "OATLAS_WRITE_RECEIPTS"];
