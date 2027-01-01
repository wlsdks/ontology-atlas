//! What a call of Codex does, as a line of the conversation says it, and what it was given.

use agent_talk::program::ToolGiven;
use agent_talk::{Does, Field, LineCount, Step, Wanted};
use atlas_contract::Count;
use serde_json::{Map, Value};

use crate::on_a_line::{OnALine, concepts_named};

pub(super) const PATCH: &str = "apply_patch";
/// Before the name of a file in a patch.
const FILES: [&str; 4] = [
    "*** Add File: ",
    "*** Update File: ",
    "*** Delete File: ",
    "*** Move to: ",
];
const ADDS: &str = "*** Add File: ";
const DELETES: &str = "*** Delete File: ";

pub(super) fn step(given: &ToolGiven<'_>, is_atlas: bool) -> Step {
    let ToolGiven {
        tool,
        input,
        places,
    } = *given;
    let command = input.get("command").and_then(Value::as_str);
    let patch = command.filter(|_| tool == PATCH);
    let mut line = OnALine::default();
    let files = patch.map_or_default(|patch| files_of(patch));
    let files = files.iter().map(|file| line.short(&places(file))).collect();
    let concepts = is_atlas.then(|| concepts_named(input)).flatten();
    Step {
        tool: tool.to_owned(),
        is_atlas,
        does: match tool {
            "Bash" => Does::Run,
            PATCH => Does::Change,
            "spawn_agent" => Does::Agent,
            _ => Does::Other,
        },
        files,
        command: command
            .filter(|_| patch.is_none())
            .map(|command| line.short(command)),
        description: concepts.map(|concepts| line.short(&concepts)),
        is_cut: line.is_cut,
        changed: patch.and_then(changed),
        helper: None,
    }
}

pub(super) fn wanted(given: &ToolGiven<'_>) -> Wanted {
    let ToolGiven { tool, input, .. } = given;
    let mut others = (*input).clone();
    let command = match others.remove("command") {
        Some(Value::String(command)) if *tool == "Bash" => Some(command),
        Some(other) => {
            others.insert("command".into(), other);
            None
        }
        None => None,
    };
    let fields = others.into_iter().map(|(name, value)| Field {
        name,
        value: match value {
            Value::String(text) => text,
            value => value.to_string(),
        },
    });
    let fields = fields.collect();
    match command {
        Some(command) => Wanted::Command {
            command,
            description: None,
            in_background: false,
            limit_ms: None,
            others: fields,
        },
        None => Wanted::Tool {
            name: (*tool).to_owned(),
            fields,
        },
    }
}

/// `mcp__<server>__<tool>`, as its hooks name it.
pub(super) fn name_of_a_call(server: &str, tool: &str) -> String {
    plain(&format!("mcp__{server}__{tool}"))
}

/// Codex writes `_` for each sign that is no letter and no digit.
pub(super) fn plain(name: &str) -> String {
    let is_plain = |letter: char| letter.is_ascii_alphanumeric() || letter == '_';
    let letters = name.chars();
    letters
        .map(|letter| if is_plain(letter) { letter } else { '_' })
        .collect()
}

pub(super) fn is_tool_of(tool: &str, server: &str) -> bool {
    let server = plain(server);
    let named = tool.strip_prefix("mcp__");
    let named = named.and_then(|named| named.strip_prefix(server.trim_end_matches('_')));
    let named = named.and_then(|named| named.strip_prefix("__"));
    named.is_some_and(|tool| !tool.is_empty())
}

fn files_of(patch: &str) -> Vec<&str> {
    let mut files: Vec<&str> = Vec::new();
    for line in patch.lines() {
        let file = FILES.iter().find_map(|mark| line.strip_prefix(mark));
        if let Some(file) = file.map(str::trim).filter(|file| !files.contains(file)) {
            files.push(file);
        }
    }
    files
}

/// Whether a patch only adds files.
pub(super) fn makes_its_files(tool: &str, input: &Map<String, Value>) -> bool {
    let patch = input.get("command").and_then(Value::as_str);
    patch.filter(|_| tool == PATCH).is_some_and(|patch| {
        let mut named = patch
            .lines()
            .filter_map(|line| FILES.iter().find(|mark| line.starts_with(**mark)));
        let first = named.next();
        first == Some(&ADDS) && named.all(|mark| *mark == ADDS)
    })
}

/// `None` where a file is deleted, whose lines a patch does not say.
fn changed(patch: &str) -> Option<LineCount> {
    let (mut added, mut removed) = (0, 0);
    for line in patch.lines() {
        if line.starts_with(DELETES) {
            return None;
        }
        match line.as_bytes().first() {
            Some(b'+') => added += 1,
            Some(b'-') => removed += 1,
            _ => {}
        }
    }
    Some(LineCount {
        added: Count::of(added),
        removed: Count::of(removed),
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn told(tool: &str, input: &Value, is_atlas: bool) -> Step {
        let given = ToolGiven {
            tool,
            input: input.as_object().unwrap(),
            places: &|file| file.trim_start_matches("/work/").to_owned(),
        };
        step(&given, is_atlas)
    }

    #[test]
    fn a_patch_names_each_file_once_and_counts_its_lines() {
        let patch = "*** Begin Patch\n*** Update File: /work/a.txt\n*** Move to: /work/b.txt\n@@ fn\n-old\n+new\n+more\n same\n*** Add File: c.txt\n+one\n*** End Patch";
        let step = told(PATCH, &json!({ "command": patch }), false);
        assert!(step.does == Does::Change && step.command.is_none());
        assert_eq!(step.files, ["a.txt", "b.txt", "c.txt"]);
        let changed = step.changed.unwrap();
        assert_eq!((changed.added.get(), changed.removed.get()), (3, 1));
        let deletes = "*** Begin Patch\n*** Delete File: a.txt\n*** End Patch";
        let step = told(PATCH, &json!({ "command": deletes }), false);
        assert!(step.changed.is_none() && step.files == ["a.txt"]);
    }

    #[test]
    fn only_a_patch_that_adds_files_alone_makes_them() {
        let makes = |patch: &str| {
            let input = json!({ "command": patch });
            makes_its_files(PATCH, input.as_object().unwrap())
        };
        assert!(makes(
            "*** Begin Patch\n*** Add File: a.txt\n+a\n*** End Patch"
        ));
        assert!(!makes(
            "*** Add File: a.txt\n+a\n*** Update File: b.txt\n+b"
        ));
        assert!(!makes("*** Begin Patch\n*** End Patch"));
    }

    #[test]
    fn a_command_and_a_call_of_the_map_say_what_they_are_about() {
        let step = told("Bash", &json!({ "command": "ls" }), false);
        assert!(step.does == Does::Run && step.command.as_deref() == Some("ls"));
        let input = json!({ "slug": "domains/lamps" });
        let step = told("mcp__atlas__get_concept", &input, true);
        assert_eq!(step.description.as_deref(), Some("domains/lamps"));
        assert!(told("mcp__x__get", &input, false).description.is_none());
    }

    #[test]
    fn a_tool_is_of_a_server_by_the_name_codex_makes_of_it() {
        let is_of = |tool: &str| is_tool_of(tool, "atlas-vault-k3");
        assert!(is_of("mcp__atlas_vault_k3__get_concept"));
        for other in [
            "mcp__atlas_vault_k3__",
            "mcp__atlas_vault_k33__get",
            "atlas_vault_k3__get",
        ] {
            assert!(!is_of(other), "{other}");
        }
    }
}
