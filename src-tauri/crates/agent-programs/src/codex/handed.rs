//! What Codex is handed for one run, each as one `--config`: the hooks and the servers. Both go beside the
//! person's own, which stay as they are.

use agent_talk::program::{
    HOOK_PROGRAM, Handed, HookLine, HookWay, IsJudged, ReportsBy, ToHandOver,
};
use secret_text::{begins_as_token, is_secret_name, mask_secrets, names_a_credential};
use serde_json::{Map, Value, json};

use super::toml_words::{key, value};

/// The variable that names the folder of the run to its hooks. A person says yes to the text of a hook, so
/// that text is the same in every run.
pub(super) const FOLDER_VARIABLE: &str = "ATLAS_RUN_FOLDER";

/// What a report says under an approval policy of `never`. By itself Codex then asks nobody, so its judge gives
/// this to the hook to refuse by where Atlas does not answer.
const REPORTS_THAT_NOBODY_IS_ASKED: &str = r#""permission_mode":"bypassPermissions""#;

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
    let entry = |way: HookWay, limit: u64| json!([{ "hooks": [{ "type": "command", "command": command(&line(way), way, judged), "timeout": limit }] }]);
    let mut hooks: Map<String, Value> = TOLD
        .into_iter()
        .map(|name| (name.to_owned(), entry(HookWay::Says, TELLS_FOR)))
        .collect();
    hooks.insert("SessionEnd".into(), entry(HookWay::Says, ENDS_FOR));
    hooks.insert("PermissionRequest".into(), entry(HookWay::Asks, ASKS_FOR));
    if judged != IsJudged::No {
        let mut entry = entry(HookWay::Judges, JUDGES_FOR);
        if judged == IsJudged::Yes
            && let Some(hook) = entry
                .pointer_mut("/0/hooks/0")
                .and_then(Value::as_object_mut)
        {
            hook.insert("onFailure".into(), "block".into());
        }
        hooks.insert("PreToolUse".into(), entry);
    }
    hooks
}

/// Codex has the person's own shell read it, so it is made of what each of them reads alike. On Windows that is
/// cmd or PowerShell, which name a variable and a quoted program each in its own way: there cmd reads it.
fn command(line: &HookLine, way: HookWay, judged: IsJudged) -> String {
    let word = line.way;
    let texts = [line.refusal.as_str(), REPORTS_THAT_NOBODY_IS_ASKED];
    // A call that only waits goes where Atlas does not answer, whoever is asked about it.
    let given = match (way, judged) {
        (HookWay::Judges, IsJudged::Yes) => 2,
        (HookWay::Judges, IsJudged::WaitsAlone | IsJudged::No) => 1,
        (HookWay::Says | HookWay::Asks, _) => 0,
    };
    let texts = texts.into_iter().take(given);
    match &line.by {
        ReportsBy::AShell { shell, script } => {
            let added: String = texts.map(|text| format!(" {}", quoted(text))).collect();
            format!(
                r#"{shell} -fc {} atlas "${FOLDER_VARIABLE}" {word}{added}"#,
                quoted(script)
            )
        }
        ReportsBy::OfAtlas { option, .. } if cfg!(not(windows)) => {
            let added: String = texts.map(|text| format!(" {}", quoted(text))).collect();
            format!(r#""${HOOK_PROGRAM}" {option} "${FOLDER_VARIABLE}" {word}{added}"#)
        }
        ReportsBy::OfAtlas {
            option_of_the_run,
            in_plain_letters,
            ..
        } => {
            let added: String = texts
                .map(|text| format!(" {}", in_plain_letters(text)))
                .collect();
            format!(
                r#"C:\Windows\System32\cmd.exe /d /s /c "%{HOOK_PROGRAM}% {option_of_the_run} {word}{added}""#
            )
        }
    }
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

/// Whether this may stand in an option, which every program of the computer can read. A secret in the words of a
/// command is told as wherever Atlas masks one, and an option that may be given one is enough: here a command
/// that is held back costs less than a key that is shown.
pub fn command_may_be_seen<'a>(words: impl IntoIterator<Item = &'a str>) -> bool {
    let words: Vec<&str> = words.into_iter().collect();
    let is_seen = |word: &&str| {
        let address = word.find("://").map(|at| {
            let before = word.get(..at).unwrap_or_default();
            let scheme = before.trim_end_matches(|letter: char| letter.is_ascii_alphabetic());
            word.get(scheme.len()..).unwrap_or_default()
        });
        is_plain(word) && !may_be_given_a_secret(word) && address.is_none_or(address_may_be_seen)
    };
    is_plain(&words.join(" ")) && words.iter().all(is_seen)
}

fn is_plain(text: &str) -> bool {
    mask_secrets(text) == text && !begins_as_token(text)
}

/// `--key x`, `--bearer x`, `-W x`, and a header, whose name says little of what it holds.
fn may_be_given_a_secret(word: &str) -> bool {
    let Some(option) = word.strip_prefix('-') else {
        return false;
    };
    let name = option.trim_start_matches('-').split('=').next();
    let is_named = name.is_some_and(|name| names_a_credential(name) || is_secret_name(name));
    is_named || option.starts_with(['H', 'W']) || option.starts_with("-header")
}

/// The same of an address. Many a connector has its key in the path, with nothing beside it that says so, so an
/// address goes only where every part of its path is plainly a word.
pub fn address_may_be_seen(address: &str) -> bool {
    let Some((_, after_scheme)) = address.split_once("://") else {
        return false;
    };
    let (host, path) = after_scheme.split_once('/').unwrap_or((after_scheme, ""));
    !address.contains(['?', '#', '@', '\\'])
        && is_plain(host)
        && path
            .split('/')
            .all(|part| part.is_empty() || is_plainly_a_word(part))
}

/// Short words of small letters, as `mcp`, `read-only`, `v1` or `authv2`, and none that names a secret, whose
/// value would stand beside it.
fn is_plainly_a_word(part: &str) -> bool {
    const LONGEST_WORD: usize = 12;
    const MOST_WORDS: usize = 3;
    /// `mcp` and `sse` have no vowel to know them by.
    const LONGEST_WITHOUT_A_VOWEL: usize = 4;
    let is_word = |word: &str| {
        let letters = word.trim_end_matches(|letter: char| letter.is_ascii_digit());
        (1..=LONGEST_WORD).contains(&letters.len())
            && word.len() - letters.len() <= 2
            && letters.bytes().all(|letter| letter.is_ascii_lowercase())
            && (letters.len() <= LONGEST_WITHOUT_A_VOWEL
                || letters.contains(['a', 'e', 'i', 'o', 'u', 'y']))
    };
    let mut words = part.split(['-', '_', '.']);
    !names_a_credential(part)
        && !is_secret_name(part)
        && words.clone().count() <= MOST_WORDS
        && words.all(is_word)
}

/// A variable or a header may hold a token. Only where Atlas's own server finds its folders is known to be none.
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
            let command = server.get("command")?.as_str()?;
            let arguments = server.get("args")?.as_array()?;
            let arguments: Vec<&str> =
                arguments.iter().map(Value::as_str).collect::<Option<_>>()?;
            if !command_may_be_seen([command].into_iter().chain(arguments.iter().copied())) {
                return None;
            }
            Some(json!({
                "command": command,
                "args": arguments,
                "env": variables.cloned().unwrap_or_default(),
            }))
        }
        "http" if has_none("headers") => {
            let address = server.get("url")?.as_str()?;
            address_may_be_seen(address).then(|| json!({ "url": address }))
        }
        _ => None,
    }
}

/// Paths alone.
const OPEN_VARIABLES: [&str; 3] = ["OATLAS_VAULT", "OATLAS_REPO_ROOT", "OATLAS_WRITE_RECEIPTS"];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_server_whose_words_may_hold_a_secret_is_not_put_in_an_option() {
        let command =
            |args: Value| json!({ "type": "stdio", "command": "npx", "args": args, "env": {} });
        let address = |url: &str| json!({ "type": "http", "url": url, "headers": {} });
        for (server, may_be_seen) in [
            (
                command(json!(["-y", "@scope/server", "/home/me/notes"])),
                true,
            ),
            (command(json!(["--token", "hunter2"])), false),
            (command(json!(["--api-key=hunter2"])), false),
            (
                command(json!(["ghp_0123456789abcdefghij0123456789abcdef"])),
                false,
            ),
            (command(json!(["postgres://me:hunter2@db/shop"])), false),
            (address("http://127.0.0.1:8080/mcp"), true),
            (address("http://127.0.0.1/mcp?key=hunter2"), false),
            (address("http://127.0.0.1/mcp#hunter2"), false),
            (address("http://me:hunter2@127.0.0.1/mcp"), false),
            (address("http://hunter2@127.0.0.1/mcp"), false),
            (
                address("http://127.0.0.1/ghp_0123456789abcdefghij0123456789abcdef/mcp"),
                false,
            ),
            (address("https://mcp.linear.app/mcp"), true),
            (address("https://api.githubcopilot.com/mcp/"), true),
            (address("https://mcp.atlassian.com/v1/mcp/authv2"), true),
            (address("https://gitlab.com/api/v4/mcp"), true),
            (address("https://mcp.example.com"), true),
            (
                address("https://mcp.zapier.com/api/mcp/s/TmpFMk1HUXdaVGd0/mcp"),
                false,
            ),
            (
                address("https://host/0123456789abcdef0123456789abcdef/sse"),
                false,
            ),
            (address("https://host/qzxwvkjhgfdbnmlp/sse"), false),
            (address("https://host/s/zkqxjvbn/mcp"), false),
            (address("https://host/token/hunter/mcp"), false),
            (address("https://host/key/hunter/mcp"), false),
            (address("https://host/%68unter/mcp"), false),
            (address("https://host\\s3cr3tkey/mcp"), false),
            (address("mcp.example.com/mcp"), false),
            (
                command(json!(["mcp-remote", "https://mcp.linear.app/mcp"])),
                true,
            ),
            (
                command(json!(["mcp-remote", "https://host/s/TmpFMk1HUXdaVGd0/mcp"])),
                false,
            ),
            (
                command(json!(["--url=https://host/s/TmpFMk1HUXdaVGd0/mcp"])),
                false,
            ),
            (
                command(json!(["--port", "8080", "--read-only", "-y"])),
                true,
            ),
            (command(json!(["--key", "hunter"])), false),
            (command(json!(["--key=hunter"])), false),
            (command(json!(["--bearer", "hunter"])), false),
            (command(json!(["-W", "hunter"])), false),
            (command(json!(["--header", "X-Mine: hunter"])), false),
            (command(json!(["-H", "X-Mine: hunter"])), false),
        ] {
            let told = reached(server.as_object().unwrap());
            assert_eq!(told.is_some(), may_be_seen, "{server}");
        }
    }
}
