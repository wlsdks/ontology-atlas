//! The scans and small readers the app's TypeScript answered before this crate gave them
//! (`fixtures/recorded-scans.json`, written by `corpus/record-scan.mjs`): this repository's own
//! agent files, a folder of edges and refusals, and some thousand texts the readers meet.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a bad case should fail the test loudly"
)]

use std::cell::RefCell;
use std::collections::BTreeMap;

use agent_file_scan::read_scope::{ListClass, ReadClass, list_class, read_class};
use agent_file_scan::{
    AgentFileScan, AgentFileSource, FileTree, FolderEntry, Refusal, SourceText, hook_script_path,
    rule_globs, scan_agent_files, script_path_scopes, workflow_path_filters,
};
use serde::Deserialize;
use serde_json::{Value, json};

const RECORDED: &str = include_str!("fixtures/recorded-scans.json");

#[derive(Deserialize)]
struct Recorded {
    cases: Vec<Case>,
    readers: Readers,
}

#[derive(Deserialize)]
struct Readers {
    scripts: Vec<(String, Option<String>)>,
    rules: Vec<(String, Vec<String>)>,
    guards: Vec<(String, Vec<String>)>,
    workflows: Vec<(String, Vec<String>)>,
}

#[derive(Deserialize)]
struct Case {
    name: String,
    files: BTreeMap<String, String>,
    #[serde(default)]
    refused: BTreeMap<String, String>,
    excluded: Vec<String>,
    progress: Vec<(String, usize, Option<usize>)>,
    answer: Option<Value>,
    error: Option<String>,
}

/// The crate's tree in memory, keeping each question it was asked.
struct Asked {
    tree: FileTree,
    asked: RefCell<Vec<String>>,
}

impl Asked {
    fn new(case: &Case) -> Self {
        Self {
            tree: FileTree {
                files: case.files.clone(),
                refused: case.refused.clone(),
            },
            asked: RefCell::default(),
        }
    }
}

impl AgentFileSource for Asked {
    fn list(&self, path: &str) -> Result<Vec<FolderEntry>, Refusal> {
        self.asked.borrow_mut().push(path.to_string());
        self.tree.list(path)
    }

    fn read(&self, path: &str) -> Result<SourceText, Refusal> {
        self.asked.borrow_mut().push(path.to_string());
        self.tree.read(path)
    }

    fn exists(&self, path: &str) -> Option<bool> {
        assert_ne!(read_class(path), ReadClass::Invalid, "asked after {path}");
        self.tree.exists(path)
    }
}

/// The reply in the recording's shape, once every text it carries is the case's own.
fn recorded_shape(scan: &AgentFileScan, case: &Case) -> Value {
    let text_of = |path: &str| case.files.get(path).map(String::as_str);
    for file in &scan.files {
        assert_eq!(
            Some(file.text.as_str()),
            text_of(&file.path),
            "{}",
            file.path
        );
    }
    for workflow in &scan.workflows {
        assert_eq!(Some(workflow.text.as_str()), text_of(&workflow.path));
    }
    let reply = serde_json::to_value(scan).unwrap();
    json!({
        "files": scan.files.iter().map(|file| (&file.path, file.bytes)).collect::<Vec<_>>(),
        "hookGroups": reply["hookGroups"],
        "checkScripts": scan.check_scripts.iter().map(|check| (&check.name, &check.command)).collect::<Vec<_>>(),
        "declarations": reply["declarations"],
        "gitHooks": scan.git_hooks.iter().map(|hook| (&hook.name, !hook.text.is_empty())).collect::<Vec<_>>(),
        "workflows": scan.workflows.iter().map(|flow| (&flow.path, !flow.text.is_empty())).collect::<Vec<_>>(),
        "checkPrograms": scan.check_programs.as_ref().map(|file| &file.path),
        "topLevelFolders": reply["topLevelFolders"],
        "skipped": reply["skipped"],
    })
}

#[test]
fn every_recorded_repository_scans_to_the_recorded_answer() {
    let recorded: Recorded = serde_json::from_str(RECORDED).unwrap();
    assert!(recorded.cases.len() >= 10);
    for case in &recorded.cases {
        let tree = Asked::new(case);
        let mut progress = Vec::new();
        let scan = scan_agent_files(&tree, case.excluded.first().map(String::as_str), |step| {
            let stage = serde_json::to_value(step.stage).unwrap();
            progress.push((stage.as_str().unwrap().to_string(), step.done, step.total));
        });
        assert_eq!(progress, case.progress, "{}: progress", case.name);
        match (&scan, &case.answer) {
            (Ok(scan), Some(answer)) => {
                let shape = recorded_shape(scan, case);
                for (part, expected) in answer.as_object().unwrap() {
                    assert_eq!(&shape[part], expected, "{}: {part}", case.name);
                }
            }
            (Err(refusal), None) => {
                assert_eq!(Some(refusal.code()), case.error.as_deref(), "{}", case.name);
            }
            _ => panic!("{}: {scan:?}", case.name),
        }
    }
}

/// Each path is asked about once, and no path outside the allowed ones is.
#[test]
fn a_scan_reads_each_allowed_path_once_and_nothing_else() {
    let recorded: Recorded = serde_json::from_str(RECORDED).unwrap();
    for case in &recorded.cases {
        let tree = Asked::new(case);
        let _ = scan_agent_files(&tree, None, |_| {});
        let mut asked = tree.asked.into_inner();
        for path in &asked {
            let allowed = list_class(path) == ListClass::Listable
                || !matches!(
                    read_class(path),
                    ReadClass::NotAllowed | ReadClass::Denied | ReadClass::Invalid
                );
            assert!(allowed, "{}: {path}", case.name);
        }
        asked.sort();
        let total = asked.len();
        asked.dedup();
        // A config the folder walk did not meet is asked for again before its hooks are read.
        assert!(total - asked.len() <= 2, "{}", case.name);
    }
}

#[test]
fn the_small_readers_answer_every_recorded_text() {
    let Readers {
        scripts,
        rules,
        guards,
        workflows,
    } = serde_json::from_str::<Recorded>(RECORDED).unwrap().readers;
    assert!(scripts.len() > 100 && rules.len() > 100 && guards.len() > 100);
    for (command, path) in scripts {
        assert_eq!(hook_script_path(&command), path, "{command:?}");
    }
    for (text, globs) in rules {
        assert_eq!(rule_globs(&text), globs, "{text:?}");
    }
    for (text, scopes) in guards {
        assert_eq!(script_path_scopes(&text), scopes, "{text:?}");
    }
    for (text, filters) in workflows {
        // The recorded reader saw no list whose lines end as Git for Windows writes them.
        let plain = text.replace("\r\n", "\n");
        if plain == text {
            assert_eq!(workflow_path_filters(&text), filters, "{text:?}");
        } else {
            assert_eq!(
                workflow_path_filters(&text),
                workflow_path_filters(&plain),
                "{text:?}"
            );
        }
    }
}

/// A refusal of everything names the path it was met at, as the screen's detail.
#[test]
fn a_refusal_of_everything_names_where_it_was_met() {
    let refused = |path: &str| FileTree {
        files: [("AGENTS.md".to_string(), String::new())].into(),
        refused: [(path.to_string(), "harness-binding-changed".to_string())].into(),
    };
    let failure = |tree: FileTree| scan_agent_files(&tree, None, |_| {}).unwrap_err().0;
    assert_eq!(
        failure(refused("CLAUDE.md")),
        "harness-binding-changed: CLAUDE.md: harness-binding-changed"
    );
    assert_eq!(
        failure(refused("")),
        "harness-binding-changed: .: harness-binding-changed"
    );
}
