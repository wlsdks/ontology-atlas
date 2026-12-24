//! The app and an agent answer from one graph: after each of fifty saved batches applied one by one
//! to the folder the app holds, the graph an agent is answered from (`OpenFolder::agent_graph`, a
//! patch of the one before) has the hash of a cold read of the same files by the app, and of the
//! MCP server's first read of them (`KeptGraph` with nothing kept: a fresh document cache and
//! `ontology_graph::compile`). Its health answer is the server's, its notes are the server's as a
//! set (the app orders them by Korean collation), and each note's meaning findings are the warnings
//! the server's validation gives it. Run on the storefront sample and on this repository's vault.
//!
//! The mapping share is not compared here: the app computes it from no Rust row yet, and the
//! slice that moves it compares it with `build-depth`'s.
#![allow(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    clippy::expect_used,
    clippy::indexing_slicing,
    clippy::panic,
    clippy::unwrap_used,
    reason = "a test file: it makes the folder it opens, and a bad case should fail loudly"
)]

use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};

use std::collections::{BTreeMap, BTreeSet};

use confined_files::VaultRoot;
use ontology_graph::{CompiledGraph, Operation, QueryRequest, SelectionOperation, run_query};
use open_folder::{Cancellation, FolderEvent, FolderMessage, OpenFolder, PathBatch};
use vault_document::{DocumentCache, LoadedVault};

/// The warnings `body_findings` and the kind-folder check give, which the app keeps on each note.
const MEANING_CODES: [&str; 5] = [
    "definition-missing",
    "boundary-missing",
    "uncertainty-missing",
    "epistemic-exclusion",
    "slug-outside-kind-folder",
];

const BATCHES: usize = 50;
/// Old enough that every document cache trusts a file's stamp.
const FIRST_SAVE_MS: u64 = 1_750_000_000_000;

/// A 32-bit xorshift, so every run makes the same batches.
struct Draws(u32);

impl Draws {
    fn below(&mut self, limit: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        usize::try_from(self.0).unwrap() % limit
    }
}

struct Vault {
    _folder: tempfile::TempDir,
    root: PathBuf,
    saved_ms: u64,
}

impl Vault {
    fn copy_of(sample: &Path) -> Self {
        let folder = tempfile::tempdir().unwrap();
        let root = folder.path().canonicalize().unwrap();
        let mut vault = Self {
            _folder: folder,
            root,
            saved_ms: FIRST_SAVE_MS,
        };
        for (path, text) in notes_under(sample, "") {
            vault.write(&path, &text);
        }
        vault
    }

    fn write(&mut self, path: &str, text: &str) {
        let file = self.root.join(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, text).unwrap();
        self.saved_ms += 1_000;
        File::options()
            .write(true)
            .open(&file)
            .unwrap()
            .set_modified(UNIX_EPOCH + Duration::from_millis(self.saved_ms))
            .unwrap();
    }

    fn read(&self, path: &str) -> String {
        fs::read_to_string(self.root.join(path)).unwrap()
    }

    fn notes(&self) -> Vec<String> {
        let mut notes: Vec<String> = notes_under(&self.root, "")
            .into_iter()
            .map(|(path, _)| path)
            .filter(|path| path.contains('/'))
            .collect();
        notes.sort();
        notes
    }

    fn root(&self) -> VaultRoot {
        VaultRoot::open(&self.root).unwrap()
    }
}

fn notes_under(root: &Path, relative: &str) -> Vec<(String, String)> {
    let mut notes = Vec::new();
    for entry in fs::read_dir(root.join(relative)).unwrap() {
        let entry = entry.unwrap();
        let name = entry.file_name().into_string().unwrap();
        let path = if relative.is_empty() {
            name.clone()
        } else {
            format!("{relative}/{name}")
        };
        if entry.file_type().unwrap().is_dir() {
            notes.extend(notes_under(root, &path));
        } else if name.ends_with(".md") {
            notes.push((path.clone(), fs::read_to_string(root.join(&path)).unwrap()));
        }
    }
    notes
}

fn with_line(text: &str, key: &str, line: &str) -> String {
    let prefix = format!("{key}:");
    if text.lines().any(|held| held.starts_with(&prefix)) {
        let lines: Vec<&str> = text
            .lines()
            .map(|held| {
                if held.starts_with(&prefix) {
                    line
                } else {
                    held
                }
            })
            .collect();
        format!("{}\n", lines.join("\n"))
    } else {
        text.replacen("---\n", &format!("---\n{line}\n"), 1)
    }
}

fn slug_of(path: &str) -> &str {
    path.strip_suffix(".md").unwrap()
}

/// One saved batch of one to three files; returns the paths the watcher names.
fn save_batch(vault: &mut Vault, draws: &mut Draws, batch: usize) -> Vec<String> {
    let mut paths = Vec::new();
    for _ in 0..=draws.below(3) {
        let notes = vault.notes();
        let path = notes[draws.below(notes.len())].clone();
        let other = slug_of(&notes[draws.below(notes.len())]).to_string();
        match draws.below(6) {
            0 => {
                let text = with_line(
                    &vault.read(&path),
                    "title",
                    &format!("title: Renamed {batch}"),
                );
                vault.write(&path, &text);
            }
            1 => {
                let line = format!("dependencies: [{other}]");
                let text = with_line(&vault.read(&path), "dependencies", &line);
                vault.write(&path, &text);
            }
            2 => {
                let text = format!("{}\nOne more line, {batch}.\n", vault.read(&path));
                vault.write(&path, &text);
            }
            3 => {
                let added = format!("capabilities/added-{batch}.md");
                let text = format!(
                    "---\nuid: 00000000-0000-4000-8000-{batch:012}\nkind: capability\n\
                     title: Added {batch}\ndomain: domains/customer\ndependencies: [{other}]\n---\n\nAdded.\n"
                );
                vault.write(&added, &text);
                paths.push(added);
                continue;
            }
            4 => fs::remove_file(vault.root.join(&path)).unwrap(),
            _ => {
                let text = with_line(&vault.read(&path), "domain", &format!("domain: {other}"));
                vault.write(&path, &text);
            }
        }
        paths.push(path);
    }
    paths
}

fn opened(root: VaultRoot) -> OpenFolder {
    let mut folder = OpenFolder::new(root, 1);
    let mut is_ready = false;
    folder.open(&Cancellation::default(), &mut |message: FolderMessage| {
        is_ready |= matches!(message.event, FolderEvent::Ready);
    });
    assert!(is_ready, "the folder was read");
    folder
}

/// What the app answers from the folder it holds and an agent from a cold read must share.
#[derive(Debug, PartialEq, Eq)]
struct Answers {
    graph_hash: String,
    health: String,
    notes: BTreeSet<String>,
    findings: BTreeMap<String, BTreeSet<String>>,
}

fn health_of(graph: &CompiledGraph) -> String {
    let request = QueryRequest::new(Operation::Selection(SelectionOperation::Health));
    serde_json::to_string(&run_query(graph, &request).unwrap()).unwrap()
}

fn app_answers(folder: &mut OpenFolder) -> Answers {
    let notes = folder
        .notes()
        .iter()
        .map(|note| note.slug.to_string())
        .collect();
    let findings = folder
        .notes()
        .iter()
        .filter_map(|note| {
            let codes: BTreeSet<String> = note
                .meaning_findings
                .iter()
                .flatten()
                .map(ToString::to_string)
                .collect();
            (!codes.is_empty()).then(|| (note.slug.to_string(), codes))
        })
        .collect();
    let graph = folder.agent_graph().unwrap();
    Answers {
        graph_hash: graph.graph_hash().to_string(),
        health: health_of(graph),
        notes,
        findings,
    }
}

fn mcp_cold_answers(root: &VaultRoot) -> Answers {
    let vault = LoadedVault::load(root, &DocumentCache::default()).unwrap();
    let graph = ontology_graph::compile(vault.documents()).unwrap();
    let findings = vault
        .documents()
        .iter()
        .filter_map(|document| {
            let codes: BTreeSet<String> = document
                .issues_at_slug()
                .into_iter()
                .map(|issue| issue.code.to_string())
                .filter(|code| MEANING_CODES.contains(&code.as_str()))
                .collect();
            (!codes.is_empty()).then(|| (document.slug().to_string(), codes))
        })
        .collect();
    Answers {
        graph_hash: graph.graph_hash().to_string(),
        health: health_of(&graph),
        notes: vault
            .documents()
            .iter()
            .map(|document| document.slug().to_string())
            .collect(),
        findings,
    }
}

fn agree_after_fifty_batches(sample: &Path, seed: u32) {
    let mut vault = Vault::copy_of(sample);
    let mut held = opened(vault.root());
    let first = app_answers(&mut held);
    let mut findings_compared = first.findings.len();
    assert_eq!(first, mcp_cold_answers(&vault.root()));
    let mut draws = Draws(seed);
    for batch in 0..BATCHES {
        let paths = save_batch(&mut vault, &mut draws, batch);
        held.apply(
            &PathBatch {
                paths,
                rescan: false,
                ..PathBatch::default()
            },
            &Cancellation::default(),
            &mut |_: FolderMessage| {},
        );
        let found = app_answers(&mut held);
        findings_compared += found.findings.len();
        assert_eq!(
            found.graph_hash,
            app_answers(&mut opened(vault.root())).graph_hash,
            "batch {batch}: a cold read by the app"
        );
        assert_eq!(
            found,
            mcp_cold_answers(&vault.root()),
            "batch {batch}: the MCP server's first read"
        );
    }
    assert!(findings_compared > 0, "every finding compared was absent");
}

#[test]
fn after_each_of_fifty_saved_batches_the_app_and_an_agent_answer_from_one_graph() {
    let sample = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../samples/storefront");
    agree_after_fifty_batches(&sample, 0x2026_1217);
}

#[test]
fn on_this_repositorys_vault_the_app_and_an_agent_answer_alike_after_fifty_batches() {
    let vault = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../docs/ontology");
    agree_after_fifty_batches(&vault, 0x2026_1218);
}
