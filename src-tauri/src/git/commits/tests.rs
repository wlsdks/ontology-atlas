use super::*;
use crate::git::test_support::Scratch;
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

/// An empty result here would draw every step as outside the concepts, silently.
#[test]
fn history_change_entry_reads_status_code_and_path() {
    let repo = PathBuf::from("/repo");
    let vault = PathBuf::from("/repo/docs");
    let added = history_change_entry(
        "A\tdocs/elements/foo.md",
        &repo,
        &vault,
        &mut HashMap::new(),
    )
    .unwrap();
    assert_eq!(added.status, "added");
    assert_eq!(added.path, "docs/elements/foo.md");
    assert_eq!(added.slug, "elements/foo");
    assert_eq!(added.kind, None);

    assert_eq!(
        history_change_entry("D\tdocs/gone.md", &repo, &vault, &mut HashMap::new())
            .unwrap()
            .status,
        "deleted"
    );
    assert_eq!(
        history_change_entry("M\tdocs/x.md", &repo, &vault, &mut HashMap::new())
            .unwrap()
            .status,
        "modified"
    );
    assert_eq!(
        history_change_entry("R100\tdocs/y.md", &repo, &vault, &mut HashMap::new())
            .unwrap()
            .status,
        "renamed"
    );
}

#[test]
fn history_change_entry_rejects_lines_without_a_tab() {
    let repo = PathBuf::from("/repo");
    let vault = PathBuf::from("/repo/docs");
    assert!(history_change_entry("", &repo, &vault, &mut HashMap::new()).is_none());
    assert!(history_change_entry("no tab here", &repo, &vault, &mut HashMap::new()).is_none());
    assert!(history_change_entry("M\t", &repo, &vault, &mut HashMap::new()).is_none());
}

#[test]
fn history_rows_of_one_path_reuse_the_first_read() {
    let dir = std::env::temp_dir().join(format!("atlas-git-rows-{}", std::process::id()));
    let _ = fs::create_dir_all(dir.join("docs"));
    fs::write(dir.join("docs/a.md"), "---\nkind: capability\n---\n").unwrap();
    let vault = dir.join("docs");
    let mut kinds = HashMap::new();
    let first = history_change_entry("M\tdocs/a.md", &dir, &vault, &mut kinds).unwrap();
    fs::write(dir.join("docs/a.md"), "---\nkind: element\n---\n").unwrap();
    let second = history_change_entry("A\tdocs/a.md", &dir, &vault, &mut kinds).unwrap();
    assert_eq!(first.kind.as_deref(), Some("capability"));
    assert_eq!(
        second.kind, first.kind,
        "the second row must not open the file again"
    );
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn the_file_list_alone_carries_no_patch() {
    let scratch = Scratch::new("diff-list");
    fs::write(scratch.work.join("one.md"), "changed\n").unwrap();

    let list = git_diff(scratch.vault(), Some(false)).unwrap();
    assert_eq!(list.files.len(), 1);
    assert!(list.diff.is_empty());

    let full = git_diff(scratch.vault(), None).unwrap();
    assert!(full.diff.contains("+changed"));
}

#[test]
fn a_tree_diff_past_the_cap_is_dropped_whole_and_says_so() {
    let small = diff_result(Vec::new(), "+small\n".to_string());
    assert_eq!((small.diff.as_str(), small.too_large), ("+small\n", false));
    let huge = diff_result(Vec::new(), "+line\n".repeat(MAX_TREE_DIFF_BYTES / 6 + 1));
    assert_eq!((huge.diff.as_str(), huge.too_large), ("", true));
}

/// A merge lists the files it brought onto the first-parent line, the same change its diff
/// shows, so selecting one never reads "0 concepts, 0 files". A clean merge's default combined
/// diff is empty, so the list must not rely on it.
#[test]
fn a_merge_lists_and_diffs_what_it_brought_in() {
    let scratch = Scratch::new("merge-first-parent");
    let (vault, merge_hash) = scratch.merged_side_branch();
    let combined = scratch.git(&["show", "--format=", &merge_hash, "--", "docs"]);
    assert_eq!(
        combined, "",
        "the premise: a clean merge's combined diff is empty"
    );

    let history = git_history(vault.clone(), Some(10), None).unwrap();
    let merge = &history[0];
    assert_eq!(merge.hash, merge_hash);
    assert!(merge.is_merge);
    let paths: Vec<&str> = merge.files.iter().map(|file| file.path.as_str()).collect();
    assert_eq!(paths, vec!["docs/two.md"]);
    assert_eq!(merge.files[0].status, "added");
    assert_eq!(merge.files[0].slug, "two");

    let diff = git_commit_diff(vault, merge.hash.clone()).unwrap();
    assert!(diff.diff.contains("+two"), "{}", diff.diff);
}

/// Reading merges against their first parent must not change which commits are listed: in the
/// list's own walk it turns off git's history simplification, which adds every merge in the
/// vault's history, those that brought it nothing included.
#[test]
fn reading_merges_lists_the_same_commits() {
    let scratch = Scratch::new("merge-same-list");
    let (vault, _) = scratch.merged_side_branch();

    let history = git_history(vault, Some(10), None).unwrap();
    let subjects: Vec<&str> = history
        .iter()
        .map(|commit| commit.subject.as_str())
        .collect();
    assert_eq!(subjects, vec!["Merge side", "three", "two", "base"]);
    let merges = history.iter().filter(|commit| commit.is_merge).count();
    assert_eq!(merges, 1);
    let paths_of = |subject: &str| -> Vec<&str> {
        let commit = history
            .iter()
            .find(|commit| commit.subject == subject)
            .unwrap();
        commit.files.iter().map(|file| file.path.as_str()).collect()
    };
    assert_eq!(paths_of("two"), vec!["docs/two.md"]);
    assert_eq!(paths_of("three"), vec!["docs/three.md"]);
}

/// A single document's history reads a merge's change to that document the same way.
#[test]
fn a_document_history_lists_what_a_merge_brought_to_it() {
    let scratch = Scratch::new("merge-document");
    let vault = scratch.work.join("docs");
    fs::create_dir_all(&vault).unwrap();
    scratch.commit("docs/shared.md", "a\nb\nc\n");
    scratch.git(&["switch", "-q", "-c", "side"]);
    fs::write(vault.join("shared.md"), "a\nb\nside\n").unwrap();
    scratch.git(&["commit", "-qam", "side edit"]);
    scratch.git(&["switch", "-q", "main"]);
    fs::write(vault.join("shared.md"), "main\nb\nc\n").unwrap();
    scratch.git(&["commit", "-qam", "main edit"]);
    scratch.git(&["merge", "-q", "--no-ff", "-m", "Merge side", "side"]);

    let vault = vault.to_string_lossy().into_owned();
    let history = git_history(vault, Some(10), Some("docs/shared.md".into())).unwrap();
    let merge = &history[0];
    assert!(merge.is_merge);
    let paths: Vec<&str> = merge.files.iter().map(|file| file.path.as_str()).collect();
    assert_eq!(paths, vec!["docs/shared.md"]);
}
