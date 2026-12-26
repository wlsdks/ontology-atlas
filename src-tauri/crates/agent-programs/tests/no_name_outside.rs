//! T13 (`docs/architecture/ai-extension.md` 6): the turn engine, the judge and the host of terminals name no agent
//! program, nor a field only one of them sends. The app crate, `agent-setup`, `agent-hosting` and the page still
//! do in the files listed here, a list that only shrinks.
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

/// What still asks "is it this program?" of an id, instead of asking the program's file.
const STILL_NAMES_ONE: &[&str] = &[
    "src-tauri/crates/agent-hosting/src/acp/session/fix_scope.rs",
    "src-tauri/crates/agent-hosting/src/acp/session/registry.rs",
    "src-tauri/crates/agent-hosting/src/acp/session/start.rs",
    "src-tauri/crates/agent-setup/src/detection.rs",
    "src-tauri/crates/agent-setup/src/detection/login_probe.rs",
    "src-tauri/crates/agent-setup/src/install/answers.rs",
    "src-tauri/crates/agent-setup/src/install/cli.rs",
    "src-tauri/crates/agent-setup/src/isolation.rs",
    "src-tauri/crates/agent-setup/src/isolation/copied_sign_in.rs",
    "src-tauri/crates/agent-setup/src/isolation/current_login.rs",
    "src-tauri/crates/agent-setup/src/isolation/login_lock.rs",
    "src-tauri/crates/agent-setup/src/isolation/sign_in.rs",
    "src-tauri/crates/agent-setup/src/launch/runtime_environment.rs",
    "src-tauri/crates/agent-setup/src/runtime.rs",
    "src-tauri/crates/agents-at-work/src/agent_tool.rs",
    "src/features/acp-doctor/ui/use-agent-doctor.tsx",
    "src/features/acp-session/model/quiet-turn/quiet-session.ts",
    "src/features/acp-session/model/turns/told-work.ts",
    "src/shared/lib/agent-activity/agent-display-name.ts",
    "src/shared/lib/agent-chat/clearing-error.ts",
    "src/views/agents/model/agent-paths.ts",
    "src/views/agents/ui/chat/AgentsBoard.tsx",
    "src/views/agents/ui/chat/GuidePlate.tsx",
    "src/views/home/ui/map-surfaces/MapStartSurface.tsx",
    "src/views/teach-ai/ui/teach-parts.tsx",
    "src/widgets/vault-agent-panel/ui/AgentChooseConnection.tsx",
];

/// The lines before a file's own tests.
fn shipped(source: &str) -> &str {
    source.split("\nmod tests {").next().unwrap_or_default()
}

/// Whether shipped lines hold a program's id as a word of the code.
fn compares_an_id(source: &str) -> bool {
    let shipped = shipped(source);
    PROGRAMS.iter().any(|program| {
        ['"', '\'']
            .iter()
            .any(|quote| shipped.contains(&format!("{quote}{}{quote}", program.id)))
    })
}

#[test]
fn the_app_and_the_page_name_a_program_in_the_listed_files_only() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let mut found = Vec::new();
    for (folder, endings) in [
        ("src-tauri/src", &["rs"][..]),
        ("src-tauri/crates/agent-hosting/src", &["rs"]),
        ("src-tauri/crates/agent-setup/src", &["rs"]),
        ("src-tauri/crates/agents-at-work/src", &["rs"]),
        ("src-tauri/crates/build-output-clearing/src", &["rs"]),
        ("src-tauri/crates/computer-load/src", &["rs"]),
        ("src-tauri/crates/session-reading/src", &["rs"]),
        ("src-tauri/crates/work-screen/src", &["rs"]),
        ("src-tauri/crates/worktree-cleanup/src", &["rs"]),
        ("src-tauri/crates/worktree-files/src", &["rs"]),
        ("src", &["ts", "tsx"]),
    ] {
        for file in sources(&root.join(folder), endings) {
            let source = fs::read_to_string(&file).expect("a source file");
            let name = file.strip_prefix(&root).expect("a file of the repository");
            let name = name.to_string_lossy().replace('\\', "/");
            if name != "src/shared/contract/agent-programs.ts" && compares_an_id(&source) {
                found.push(name);
            }
        }
    }
    found.sort_unstable();
    assert_eq!(
        found, STILL_NAMES_ONE,
        "[R12] [R-NAME-15] a program's name is used outside its own file: give its file in `agent-programs` a field \
         and ask that; a listed file that names none any more leaves the list"
    );
}

#[test]
fn an_id_in_a_files_own_tests_is_not_counted() {
    assert!(compares_an_id(r#"id == "codex-acp""#));
    assert!(compares_an_id("runtime.id === 'claude-acp'"));
    assert!(!compares_an_id(
        "fn a() {}\nmod tests {\n    \"codex-acp\"\n}"
    ));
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
