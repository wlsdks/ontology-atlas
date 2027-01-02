//! T13 (`docs/architecture/ai-extension.md` 6): the turn engine, the judge and the host of terminals name no agent
//! program, nor a field only one of them sends.
//! R12: no other shipped code names one either, but for the files of `still_names_one.txt`, a list that only shrinks.
#![expect(
    clippy::disallowed_methods,
    reason = "the test reads the source of other crates"
)]

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use agent_programs::{ClaudeCode, Codex, PROGRAMS};
use agent_talk::program::AgentProgram as _;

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
                "[T13] {file}:{} names `{word}`: ask its `Program`, and write it in the program's file of \
                 `agent-programs`",
                at + 1
            ))
        })
        .collect()
}

fn is_a_test(path: &Path) -> bool {
    let stem = path.file_stem().unwrap_or_default().to_string_lossy();
    path.iter().any(|part| part == "tests")
        || [".test", ".fixture", "tests"]
            .iter()
            .any(|ending| stem.ends_with(ending))
        || stem.starts_with("test_")
}

fn sources(folder: &Path, endings: &[&str]) -> Vec<PathBuf> {
    let mut found = Vec::new();
    for entry in fs::read_dir(folder).expect("a folder of source") {
        let path = entry.expect("an entry").path();
        if path.is_dir() {
            found.extend(sources(&path, endings));
        } else if path
            .extension()
            .is_some_and(|kind| endings.iter().any(|ending| kind == *ending))
            && !is_a_test(&path)
        {
            found.push(path);
        }
    }
    found
}

#[test]
fn no_source_of_the_engine_the_judge_or_the_terminal_host_names_a_program() {
    let mut found = Vec::new();
    for folder in [
        concat!(env!("CARGO_MANIFEST_DIR"), "/../turn-engine/src"),
        concat!(env!("CARGO_MANIFEST_DIR"), "/../turn-judge/src"),
        concat!(env!("CARGO_MANIFEST_DIR"), "/../terminal-host/src"),
    ] {
        let folder = fs::canonicalize(folder).expect("the crate's source");
        let files = sources(&folder, &["rs"]);
        assert!(files.len() > 5, "only {files:?} was read");
        for file in files {
            let source = fs::read_to_string(&file).expect("a source file");
            found.extend(offences(&file.display().to_string(), shipped(&source)));
        }
    }
    assert_eq!(found, Vec::<String>::new());
}

/// Shipped files that name a program in their code. The list only shrinks: a new file asks the program's file instead.
const STILL_NAME_ONE: &str = include_str!("still_names_one.txt");

/// The lines before a file's own tests.
fn shipped(source: &str) -> &str {
    source.split("\nmod tests {").next().unwrap_or_default()
}

/// One word for `claude-code`, `claudeCode`, `CLAUDE_CODE` and `Claude Code`.
fn plain(word: &str) -> String {
    word.chars()
        .filter(|letter| !matches!(letter, '-' | '_' | ' '))
        .map(|letter| letter.to_ascii_lowercase())
        .collect()
}

fn names() -> BTreeSet<String> {
    let of_the_list = PROGRAMS
        .iter()
        .flat_map(|program| [program.id, program.name, program.command]);
    of_the_list
        .chain([ClaudeCode.name(), Codex.name()])
        .map(plain)
        .collect()
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Language {
    Rust,
    TypeScript,
}

/// Where the text that opens at `from` ends: at its `quote`, or for TypeScript at the end of the line.
fn end_of_text(bytes: &[u8], from: usize, quote: u8, language: Language) -> usize {
    let mut at = from;
    while let Some(byte) = bytes.get(at) {
        if *byte == quote || (*byte == b'\n' && language == Language::TypeScript) {
            return at;
        }
        at += if *byte == b'\\' { 2 } else { 1 };
    }
    bytes.len()
}

/// The first word of the shipped code that is a program's name and nothing else: a text or an identifier, in any
/// spelling. Comments are not code, and a longer sentence or identifier is another word.
fn named_in_code(source: &str, language: Language, names: &BTreeSet<String>) -> Option<String> {
    let source = shipped(source);
    let bytes = source.as_bytes();
    let is_word = |byte: &u8| byte.is_ascii_alphanumeric() || *byte == b'_';
    let mut at = 0;
    while let Some(&byte) = bytes.get(at) {
        let rest = source.get(at..).unwrap_or_default();
        let after_a_colon = at > 0 && bytes.get(at - 1) == Some(&b':');
        if rest.starts_with("//") && (language == Language::Rust || !after_a_colon) {
            at += rest.find('\n').unwrap_or(rest.len());
        } else if rest.starts_with("/*") {
            at += rest.find("*/").map_or(rest.len(), |end| end + 2);
        } else if language == Language::Rust && byte == b'\'' {
            // A letter and not a lifetime: `'"'` opens no text.
            at += match bytes.get(at + 1..).unwrap_or_default() {
                [b'\\', _, ..] => 3,
                [_, b'\'', ..] => 3,
                _ => 1,
            };
        } else if byte == b'"' || byte == b'\'' {
            let end = end_of_text(bytes, at + 1, byte, language);
            let text = source.get(at + 1..end).unwrap_or_default();
            if names.contains(&plain(text)) {
                return Some(text.to_string());
            }
            at = end + 1;
        } else if is_word(&byte) {
            let length = bytes
                .iter()
                .skip(at)
                .take_while(|byte| is_word(byte))
                .count();
            let word = source.get(at..at + length).unwrap_or_default();
            if names.contains(&plain(word)) {
                return Some(word.to_string());
            }
            at += length;
        } else {
            at += 1;
        }
    }
    None
}

#[test]
fn shipped_code_names_a_program_in_the_listed_files_only() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let crates = fs::read_dir(root.join("src-tauri/crates")).expect("the crates");
    let mut folders: Vec<PathBuf> = crates
        .map(|entry| entry.expect("a crate").path())
        .filter(|path| !path.ends_with("agent-programs"))
        .map(|path| path.join("src"))
        .filter(|path| path.is_dir())
        .collect();
    folders.extend([root.join("src-tauri/src"), root.join("src")]);
    let names = names();
    let mut found = BTreeMap::new();
    for file in folders
        .iter()
        .flat_map(|folder| sources(folder, &["rs", "ts", "tsx"]))
    {
        let language = if file.extension().is_some_and(|kind| kind == "rs") {
            Language::Rust
        } else {
            Language::TypeScript
        };
        let source = fs::read_to_string(&file).expect("a source file");
        let name = file.strip_prefix(&root).expect("a file of the repository");
        let name = name.to_string_lossy().replace('\\', "/");
        if name == "src/shared/contract/agent-programs.ts" {
            continue;
        }
        if let Some(word) = named_in_code(&source, language, &names) {
            found.insert(name, word);
        }
    }
    let listed: BTreeSet<&str> = STILL_NAME_ONE.lines().collect();
    let mut wrong: Vec<String> = found
        .iter()
        .filter(|(file, _)| !listed.contains(file.as_str()))
        .map(|(file, word)| {
            format!(
                "[R12] [R-NAME-15] {file} names `{word}`: give the program's file in `agent-programs` a field and ask that"
            )
        })
        .collect();
    wrong.extend(
        listed
            .iter()
            .filter(|file| !found.contains_key(**file))
            .map(|file| {
                format!(
                    "[R12] {file} names no program any more: take it out of `still_names_one.txt`"
                )
            }),
    );
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn a_name_is_found_in_code_in_every_spelling() {
    let names = names();
    for line in [
        r#"id == "codex-acp""#,
        r#"tool == "codex""#,
        "Tool::ClaudeCode => 1",
        "const CLAUDE_CODE: u8 = 1;",
        r#"let quote = '"'; let program = "claude";"#,
        r#"let quote = '\''; let program = "claude";"#,
        r#"fn a<'a>() { "Claude Code" }"#,
    ] {
        let found = named_in_code(line, Language::Rust, &names);
        assert!(found.is_some(), "{line}");
    }
    for line in [
        "tool === 'codex'",
        "const NAMES = { codex: 1 };",
        "agent === 'claudeCode'",
        "see('https://example.com'); agent === 'claude-code'",
    ] {
        let found = named_in_code(line, Language::TypeScript, &names);
        assert!(found.is_some(), "{line}");
    }
}

#[test]
fn a_comment_a_sentence_and_a_files_own_tests_are_not_counted() {
    let names = names();
    for line in [
        "// codex",
        "/* codex */ fn a() {}",
        r#"say("Claude Code is not signed in")"#,
        "fn codex_models() {}",
        "fn a() {}\nmod tests {\n    \"codex\"\n}",
    ] {
        let found = named_in_code(line, Language::Rust, &names);
        assert_eq!(found, None, "{line}");
    }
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
    assert!(offences("a.rs", "ask its program").is_empty());
}
