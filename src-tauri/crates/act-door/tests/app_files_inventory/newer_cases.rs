//! T22: each line of a format of Atlas's own names the test that a newer build's file is kept as it
//! is, or waits for the slice that writes it.

use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;

use syn::visit::{self, Visit};

use crate::file_list::Line;
use crate::shipped_source::ShippedSource;
use crate::shown;

/// The lines with no newer-build case yet, by the slice of `docs/architecture/migration.md` that
/// gives them one. An entry goes with its case, and `the_allowance_only_shrinks` holds how many
/// are left; none is added.
pub const NO_CASE_YET: [(&str, &[&str]); 5] = [
    ("S10", &["workshop-cleanup.log"]),
    (
        "S19",
        &[
            ".ontology-atlas/map-check-schedule.json",
            ".ontology-atlas/rounds.json",
        ],
    ),
    (
        "S28",
        &[
            ".ontology-atlas/activity.jsonl",
            ".ontology-atlas/llm-audit.jsonl",
            ".ontology-atlas/map-check-result.json",
            ".ontology-atlas/rounds-ledger.jsonl",
        ],
    ),
    (
        "S29",
        &[
            ".ontology-atlas/acp-work.jsonl",
            ".ontology-atlas/analyses/<record>.md",
            ".ontology-atlas/library-collections.json",
            ".ontology-atlas/map-analysis.jsonl",
            ".ontology-atlas/meaning-transitions/<record>.md",
            ".ontology-atlas/meaning-transitions/artifacts/<sha256>.artifact",
            ".ontology-atlas/removed/<time>/<path>",
            ".ontology-atlas/undone/<round>/<path>",
            ".ontology-atlas/undone/<run>/<path>",
            "agent-config/claude-acp/.atlas-signed-in-here",
            "agent-undo/<vault key>/content/<number>.pack",
            "agent-undo/<vault key>/content/index.txt",
            "agent-undo/<vault key>/open-turn.json",
            "agent-undo/<vault key>/vault-root",
            "agent-undo/<vault key>/vault-scan.json",
            "bin/<program>",
            "bin/<program>.version",
            "granted-source-roots.json",
            "granted-vault-roots.json",
            "harness-improve/<repository key>/dismissed.json",
            "harness-improve/<repository key>/findings.json",
            "harness-improve/<repository key>/ledger.json",
            "harness-improve/<repository key>/state.json",
            "harness-improve/<repository key>/versions/<time>-<number>-<name>",
            "models/bge-m3/download/open-run.json",
            "models/bge-m3/manifest.json",
            "public-pr-copies/copies.json",
            "public-pr-copies/lock",
            "source-briefing/.ontology-atlas/llm-audit.jsonl",
        ],
    ),
    ("S30", &[".ontology-atlas/connectors.json"]),
];

/// The build-per-folder case of the derived index: two builds keep two folders, so neither meets
/// the other's file.
const INDEX_CASE: &str = "a_second_build_keeps_the_first_builds_index";

/// T22: a line of a format of Atlas's own without its case, a case that is no test, and an allowance
/// nobody needs.
pub fn offences(
    lines: &[Line],
    allowed: &[(&str, &[&str])],
    tests: &BTreeSet<String>,
) -> Vec<String> {
    let mut waiting: BTreeSet<&str> = allowed
        .iter()
        .flat_map(|(_, paths)| *paths)
        .copied()
        .collect();
    let mut offences = Vec::new();
    for line in lines.iter().filter(|line| line.needs_a_newer_case()) {
        let path = shown(line);
        let kept = line.newer_case.as_ref().is_some_and(|case| {
            tests.contains(case)
                && (case == INDEX_CASE
                    || (case.starts_with("a_newer_") && case.ends_with("_is_kept_as_it_is")))
        });
        let allowance = waiting.remove(path.as_str());
        if !kept && (!allowance || line.newer_case.is_some()) {
            offences.push(format!(
                "[T22] `{path}` is a {}: a newer file is kept as it is; see persistence.md 2.1. Name its \
                 `a_newer_<file>_is_kept_as_it_is` test, which runs and is not ignored, in \
                 `newer_case`",
                line.kind
            ));
        } else if kept && allowance {
            offences.push(format!(
                "[T22] `{path}` has its case: remove it from `NO_CASE_YET`"
            ));
        }
    }
    offences.extend(waiting.iter().map(|path| {
        format!("[T22] `{path}` of `NO_CASE_YET` is no line that needs a case: remove it")
    }));
    offences
}

/// The names of the tests in the crates the app ships that keep a newer file.
pub fn tests_of(source: &ShippedSource) -> BTreeSet<String> {
    let mut found = BTreeSet::new();
    let mut folders: Vec<PathBuf> = source
        .crates
        .values()
        .flat_map(|folder| [folder.join("src"), folder.join("tests")])
        .collect();
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(&folder).into_iter().flatten().flatten() {
            let path = entry.path();
            if path.is_dir() {
                folders.push(path);
            } else if path.extension().is_some_and(|extension| extension == "rs") {
                found.extend(tests_in(&fs::read_to_string(&path).expect("a source file")));
            }
        }
    }
    found
}

/// The cases among the tests of `text` that a test run runs: each is a function with a body, marked
/// `#[test]` and not `#[ignore]`.
pub fn tests_in(text: &str) -> BTreeSet<String> {
    let mut found = Tests(BTreeSet::new());
    if text.contains("fn a_newer_") || text.contains(INDEX_CASE) {
        found.visit_file(&syn::parse_file(text).expect("a source file parses"));
    }
    found.0
}

struct Tests(BTreeSet<String>);

impl<'ast> Visit<'ast> for Tests {
    fn visit_item_fn(&mut self, function: &'ast syn::ItemFn) {
        let marked = |name: &str| {
            function
                .attrs
                .iter()
                .any(|attribute| attribute.path().is_ident(name))
        };
        let name = function.sig.ident.to_string();
        if (name.starts_with("a_newer_") || name == INDEX_CASE)
            && marked("test")
            && !marked("ignore")
            && !function.block.stmts.is_empty()
        {
            self.0.insert(name);
        }
        visit::visit_item_fn(self, function);
    }
}
