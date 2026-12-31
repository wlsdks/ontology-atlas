use std::sync::atomic::{AtomicUsize, Ordering};

use hardened_git::Repository;

use super::*;
use shown_changes::test_support::Scratch;

fn strings(paths: &[&str]) -> Vec<String> {
    paths.iter().map(ToString::to_string).collect()
}

/// The repository the folder is in; what it is called does not matter to a read.
pub(super) fn around() -> CodeSource {
    CodeSource {
        root: String::new(),
        connected: false,
        reached: true,
        cited: false,
    }
}

fn read(kept: &KeptDates, root: &Path, documents: &[&str], cited: &[&str]) -> FolderHistory {
    FolderHistory::read(
        kept,
        root,
        &strings(documents),
        vec![(around(), strings(cited))],
    )
    .unwrap()
    .expect("history stood still")
}

/// A vault in `docs/` with a committed note, and the code it cites.
fn project(name: &str) -> (Scratch, PathBuf) {
    let scratch = Scratch::new(name);
    let vault = scratch.work.join("docs");
    std::fs::create_dir_all(&vault).unwrap();
    std::fs::create_dir_all(scratch.work.join("src")).unwrap();
    scratch.commit("docs/pay.md", "pay");
    scratch.commit("src/pay.ts", "export const pay = 1;\n");
    (scratch, vault)
}

#[test]
fn one_read_dates_notes_under_the_folder_and_code_under_the_repository() {
    let (scratch, vault) = project("folder-history");
    std::fs::write(vault.join("new.md"), "new").unwrap();
    std::fs::write(vault.join("pay.md"), "changed").unwrap();
    std::fs::write(scratch.work.join("loose.md"), "outside the folder").unwrap();
    let history = read(
        &KeptDates::default(),
        &vault,
        &["pay.md", "new.md"],
        &["src/pay.ts", "src/gone.ts", "src"],
    );
    let facts = &history.facts;
    assert_eq!(
        facts.code[0].cited["src/pay.ts"].last_commit.as_deref(),
        Some(scratch.git(&["rev-parse", "HEAD"]).as_str())
    );
    assert!(facts.documents["pay.md"].exists);
    assert_eq!(facts.documents["new.md"].last_changed_at, None);
    assert!(!facts.code[0].cited["src/gone.ts"].exists);
    assert!(facts.code[0].cited["src"].is_dir);
    let uncommitted = facts.uncommitted.as_ref().unwrap();
    assert_eq!(
        *uncommitted,
        HashSet::from(["new.md".to_string(), "pay.md".to_string()])
    );
}

#[test]
fn a_second_read_walks_only_for_paths_not_dated_under_the_same_history() {
    let (scratch, vault) = project("folder-history-again");
    let kept = KeptDates::default();
    let walked = AtomicUsize::new(0);
    let ask = |documents: &[&str]| {
        let walk = |repository: &Repository, from: &_, wanted: &[WantedPath]| {
            walked.fetch_add(wanted.len(), Ordering::Relaxed);
            read_path_dates(repository, Some(from), wanted, DATING_WINDOW_COMMITS)
        };
        folder_history_by(
            &kept,
            &vault,
            &strings(documents),
            (around(), &strings(&["src/pay.ts"])),
            &walk,
        )
        .unwrap()
        .expect("history stood still");
        walked.swap(0, Ordering::Relaxed)
    };
    assert_eq!(ask(&["pay.md"]), 2);
    assert_eq!(ask(&["pay.md"]), 0);
    assert_eq!(ask(&["pay.md", "new.md"]), 1);
    scratch.commit("docs/pay.md", "second");
    let after = ask(&["pay.md", "new.md"]);
    assert_eq!(after, 0, "a commit says itself what it changed");
}

#[test]
fn history_that_moves_under_every_walk_gives_no_answer() {
    let (scratch, vault) = project("folder-history-moving");
    let walk = |repository: &Repository, from: &_, wanted: &[WantedPath]| {
        scratch.git(&["commit", "-q", "--allow-empty", "-m", "moved"]);
        read_path_dates(repository, Some(from), wanted, DATING_WINDOW_COMMITS)
    };
    let read = folder_history_by(
        &KeptDates::default(),
        &vault,
        &strings(&["pay.md"]),
        (around(), &[]),
        &walk,
    );
    assert!(read.unwrap().is_none());
}

#[test]
fn a_folder_in_no_repository_is_an_error_and_one_with_no_commit_dates_nothing() {
    let loose = test_folder::TestFolder::new("folder-history-loose");
    let kept = KeptDates::default();
    assert!(
        FolderHistory::read(
            &kept,
            &loose,
            &strings(&["a.md"]),
            vec![(around(), Vec::new())]
        )
        .is_err()
    );

    let empty = test_folder::TestFolder::new("folder-history-empty");
    let init = std::process::Command::new("git")
        .args(["init", "-q"])
        .current_dir(&*empty)
        .output()
        .unwrap();
    assert!(init.status.success());
    std::fs::write(empty.join("a.md"), "a").unwrap();
    let history = read(&kept, &empty, &["a.md"], &[]);
    assert_eq!(history.facts.documents["a.md"].last_changed_at, None);
    assert!(history.facts.uncommitted.as_ref().unwrap().contains("a.md"));
}

/// The commit a shallow clone ends at is no real change of the files it holds, so what is older
/// than the clone is undated, never dated by it.
#[test]
fn a_shallow_clone_dates_what_its_history_holds() {
    let (scratch, _) = project("folder-history-shallow");
    scratch.commit("docs/late.md", "late");
    let clones = test_folder::TestFolder::new("folder-history-clone");
    let clone = clones.join("clone");
    let output = std::process::Command::new("git")
        .args(["clone", "-q", "--depth", "2"])
        .arg(format!("file://{}", scratch.work.display()))
        .arg(&clone)
        .output()
        .unwrap();
    assert!(output.status.success());
    let history = read(
        &KeptDates::default(),
        &clone.join("docs"),
        &["pay.md", "late.md"],
        &[],
    );
    assert!(history.facts.documents["late.md"].last_changed_at.is_some());
    assert_eq!(history.facts.documents["pay.md"].last_changed_at, None);
    assert!(history.facts.code[0].is_cut_short);
    let whole = read(
        &KeptDates::default(),
        &scratch.work.join("docs"),
        &["pay.md"],
        &[],
    );
    assert!(!whole.facts.code[0].is_cut_short);
}

#[test]
fn only_a_moved_file_that_differs_in_comments_imports_or_layout_is_unchanged() {
    let (scratch, vault) = project("folder-history-unchanged");
    let then = scratch.git(&["rev-parse", "HEAD"]);
    let pair = (then, "src/pay.ts".to_string());
    let kept = KeptDates::default();
    let judge = || {
        read(&kept, &vault, &["pay.md"], &["src/pay.ts"]).unchanged(&kept, vec![vec![pair.clone()]])
            [0]
        .contains(&pair)
    };
    scratch.commit("src/pay.ts", "// The price.\nexport const pay = 1;\n");
    assert!(judge());
    scratch.commit("src/pay.ts", "export const pay = 2;\n");
    assert!(!judge());
    // Written again under the same history: the verdict kept for the older file is not used.
    std::fs::write(
        scratch.work.join("src/pay.ts"),
        "export const pay = 1; // price\n",
    )
    .unwrap();
    assert!(judge());
    let gone = (pair.0.clone(), "src/gone.ts".to_string());
    let history = read(&kept, &vault, &["pay.md"], &[]);
    assert!(history.unchanged(&kept, vec![vec![gone]])[0].is_empty());
}

#[test]
fn a_cited_file_is_told_of_where_it_stands_now_and_one_that_only_moved_is_unchanged() {
    let (scratch, vault) = project("folder-history-moved");
    let written = scratch.git(&["rev-parse", "HEAD"]);
    std::fs::create_dir_all(scratch.work.join("lib")).unwrap();
    scratch.git(&["mv", "src/pay.ts", "lib/pay.ts"]);
    scratch.git(&["commit", "-q", "-m", "moved"]);
    let kept = KeptDates::default();
    let ask = || read(&kept, &vault, &["pay.md"], &["src/pay.ts", "src/never.ts"]);
    let told = |history: &FolderHistory| history.facts.code[0].cited["src/pay.ts"].clone();
    let unchanged = |history: &FolderHistory| {
        let pair = (written.clone(), "src/pay.ts".to_string());
        !history.unchanged(&kept, vec![vec![pair]])[0].is_empty()
    };

    let moved = ask();
    let change = told(&moved);
    assert_eq!(change.moved_to(), Some("lib/pay.ts"));
    assert_eq!(
        change.last_commit,
        Some(scratch.git(&["rev-parse", "HEAD"]))
    );
    assert!(change.exists && unchanged(&moved));
    assert!(!moved.facts.code[0].cited["src/never.ts"].exists);

    scratch.commit("lib/pay.ts", "export const pay = 2;\n");
    let changed = ask();
    assert_eq!(told(&changed).moved_to(), Some("lib/pay.ts"));
    assert!(!unchanged(&changed));

    scratch.git(&["rm", "-q", "lib/pay.ts"]);
    scratch.git(&["commit", "-q", "-m", "gone"]);
    let gone = told(&ask());
    assert_eq!((gone.exists, gone.moved_to()), (false, None));
}
