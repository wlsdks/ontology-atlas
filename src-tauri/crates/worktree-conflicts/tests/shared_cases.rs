//! The case table the repository's own command runs too
//! (`scripts/lib/landing/conflicts/shared-cases.test.mjs`), against the real `git merge` in a fresh
//! clone: Atlas says two branches collide exactly when that merge stops.
#![expect(
    clippy::disallowed_methods,
    clippy::panic,
    reason = "a test writes its fixture and runs the plain git"
)]

mod support;

use serde::Deserialize;
use serde_json::{Value, json};
use support::{COMMITTED_S, Repository, as_git_prints, git, plain};
use worktree_conflicts::{Conflicts, UntriedReason};

type Files = std::collections::BTreeMap<String, Option<String>>;

#[derive(Deserialize)]
struct Table {
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    name: String,
    base: Files,
    #[serde(default)]
    a: Files,
    #[serde(default)]
    b: Files,
    #[serde(default)]
    steps: Vec<Step>,
    compare: Option<[String; 2]>,
    #[serde(default)]
    uncommitted: std::collections::BTreeMap<String, Files>,
    collides: bool,
    files: Vec<Value>,
}

#[derive(Deserialize)]
struct Step {
    on: String,
    #[serde(default)]
    files: Files,
    merge: Option<String>,
    tag: Option<String>,
}

fn write(repository: &Repository, branch: &str, files: &Files) {
    for (path, text) in files {
        match text {
            Some(text) => repository.write(branch, &[(path.as_str(), text.as_str())]),
            None => std::fs::remove_file(repository.at(branch).join(path)).expect("removed"),
        }
    }
}

fn build(case: &Case) -> Repository {
    let base: Vec<(&str, &str)> = case
        .base
        .iter()
        .filter_map(|(path, text)| Some((path.as_str(), text.as_deref()?)))
        .collect();
    let repository = Repository::new(&base);
    repository.open("a", "main");
    repository.open("b", "main");
    let commit = |on: &str, files: &Files| {
        write(&repository, on, files);
        repository.commit_all(on, &format!("{on} changes files"), COMMITTED_S);
    };
    if case.steps.is_empty() {
        commit("a", &case.a);
        commit("b", &case.b);
    }
    for step in &case.steps {
        match &step.merge {
            Some(branch) if step.files.is_empty() => repository.merge(&step.on, branch),
            Some(branch) => {
                // The merge stops, and the files are how the branch settled it.
                let folder = repository.at(&step.on);
                let merge = ["merge", "-q", "--no-commit", branch];
                plain(&folder, COMMITTED_S, &merge, b"");
                commit(&step.on, &step.files);
            }
            None => commit(&step.on, &step.files),
        }
        if let Some(tag) = &step.tag {
            git(&repository.root(), &["tag", tag, &step.on]);
        }
    }
    for (branch, files) in &case.uncommitted {
        write(&repository, branch, files);
    }
    repository
}

/// Whether the real merge of `theirs` into `ours` stops, in a clone nobody works in.
fn real_merge_stops(repository: &Repository, ours: &str, theirs: &str) -> bool {
    let clone = repository.beside("throwaway clone");
    let root = repository.root();
    let (root, folder) = (as_git_prints(&root), as_git_prints(&clone));
    git(
        &repository.root(),
        &["clone", "-q", "--no-local", &root, &folder],
    );
    for (name, value) in [
        ("user.name", "Fixture"),
        ("user.email", "fixture@example.invalid"),
    ] {
        git(&clone, &["config", name, value]);
    }
    git(
        &clone,
        &["checkout", "-q", "--detach", &format!("origin/{ours}")],
    );
    let theirs = format!("origin/{theirs}");
    let merged = plain(&clone, COMMITTED_S, &["merge", "--no-edit", &theirs], b"");
    let unmerged = git(&clone, &["ls-files", "--unmerged"]);
    assert_eq!(merged.status.success(), unmerged.is_empty(), "{merged:?}");
    !merged.status.success()
}

/// A shown file as the table writes it.
fn as_in_the_table(file: &Value) -> Value {
    let hunks: Vec<Value> = file["hunks"]
        .as_array()
        .expect("hunks")
        .iter()
        .map(|hunk| {
            json!({
                "lineA": hunk["lineA"], "lineB": hunk["lineB"],
                "a": hunk["a"], "b": hunk["b"], "before": hunk["before"],
            })
        })
        .collect();
    json!({ "path": file["path"], "kind": file["kind"], "hunks": hunks })
}

#[test]
fn atlas_says_collides_exactly_when_the_real_merge_stops() {
    let table = include_str!("../../../../tests/fixtures/worktree-conflict-cases.json");
    let table: Table = serde_json::from_str(table).expect("the table");
    assert!(table.cases.len() > 10, "the table holds its cases");
    // Each case is a repository of its own. All of them at once held a small computer's Git past the
    // time a read is given.
    let at_once = std::thread::available_parallelism().map_or(1, |cores| cores.get().div_ceil(2));
    for cases in table.cases.chunks(at_once) {
        std::thread::scope(|scope| {
            for case in cases {
                scope.spawn(move || check(case));
            }
        });
    }
}

fn check(case: &Case) {
    let name = &case.name;
    let mut repository = build(case);
    let [ours, theirs] = case
        .compare
        .clone()
        .unwrap_or_else(|| ["a".to_string(), "b".to_string()]);
    assert_eq!(
        real_merge_stops(&repository, &ours, &theirs),
        case.collides,
        "git: {name}"
    );
    let id = format!("{ours}...{theirs}");
    let Conflicts::Read {
        pairs,
        clean,
        untried,
        ..
    } = repository.read().conflicts
    else {
        panic!("no read: {name}");
    };
    let pair = pairs.iter().find(|pair| pair.id == id);
    assert_eq!(pair.is_some(), case.collides, "atlas: {name}");
    let files: Vec<Value> = pair
        .iter()
        .flat_map(|pair| &pair.files)
        .map(|file| as_in_the_table(&serde_json::to_value(file).expect("json")))
        .collect();
    assert_eq!(files, case.files, "{name}");
    // A pair not known to collide is never left without a word when it shares a file.
    let pending = untried.iter().find(|row| row.id == id);
    if let Some(branch) = case.uncommitted.keys().next() {
        let row = pending.expect(name);
        assert_eq!(row.reason, UntriedReason::Uncommitted, "{name}");
        assert_eq!(row.branch.as_ref(), Some(branch), "{name}");
    } else {
        assert!(pending.is_none(), "{name}");
        let is_clean = clean.iter().any(|row| row.id == id);
        assert_eq!(is_clean, !case.collides, "{name}");
    }
}
