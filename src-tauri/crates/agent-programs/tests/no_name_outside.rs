//! T13 (`docs/architecture/ai-extension.md` 6): the protocol, the turn engine and the judge name no
//! agent program, nor a field only one of them sends.
#![expect(
    clippy::disallowed_methods,
    reason = "the test reads the source of other crates"
)]

use std::fs;
use std::path::{Path, PathBuf};

use agent_programs::PROGRAMS;

/// Fields of one program that do not hold its name.
const FIELDS: [&str; 2] = ["is_mcp_tool_", "elicitation-"];

fn offences(file: &str, source: &str) -> Vec<String> {
    let words = PROGRAMS.iter().map(|program| program.name.to_lowercase());
    let words: Vec<String> = words.chain(FIELDS.map(str::to_string)).collect();
    let lines = source.lines().enumerate();
    lines
        .filter_map(|(at, line)| {
            let line = line.to_lowercase();
            let word = words.iter().find(|word| line.contains(word.as_str()))?;
            Some(format!(
                "[T13] {file}:{} names `{word}`: ask the `Adapter`, and write it in the program's file of \
                 `agent-programs`",
                at + 1
            ))
        })
        .collect()
}

fn is_a_test(path: &Path) -> bool {
    let stem = path.file_stem().unwrap_or_default().to_string_lossy();
    path.iter().any(|part| part == "tests") || stem.ends_with("tests") || stem.starts_with("test_")
}

fn sources(folder: &Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    for entry in fs::read_dir(folder).expect("a folder of source") {
        let path = entry.expect("an entry").path();
        if path.is_dir() {
            found.extend(sources(&path));
        } else if path.extension().is_some_and(|kind| kind == "rs") && !is_a_test(&path) {
            found.push(path);
        }
    }
    found
}

#[test]
fn no_source_of_the_engine_the_judge_or_the_protocol_names_a_program() {
    let mut found = Vec::new();
    for folder in [
        concat!(env!("CARGO_MANIFEST_DIR"), "/../agent-protocol/src"),
        concat!(env!("CARGO_MANIFEST_DIR"), "/../turn-engine/src"),
        concat!(env!("CARGO_MANIFEST_DIR"), "/../turn-judge/src"),
    ] {
        let folder = fs::canonicalize(folder).expect("the crate's source");
        let files = sources(&folder);
        assert!(files.len() > 5, "only {files:?} was read");
        for file in files {
            let source = fs::read_to_string(&file).expect("a source file");
            found.extend(offences(&file.display().to_string(), &source));
        }
    }
    assert_eq!(found, Vec::<String>::new());
}

#[test]
fn a_name_in_any_spelling_and_a_programs_own_field_are_found() {
    for line in [
        "// as Claude Code does",
        r#"meta.member("claudeCode")"#,
        r#"id == "codex-acp""#,
        r#"meta.member("is_mcp_tool_call")"#,
    ] {
        assert_eq!(offences("a.rs", line).len(), 1, "{line}");
    }
    assert!(offences("a.rs", "ask the adapter").is_empty());
}
