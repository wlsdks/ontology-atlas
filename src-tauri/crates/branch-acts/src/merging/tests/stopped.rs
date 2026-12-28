//! A merge that Git gives up or that is ended on the way. No text is lost, and the answer says what is.

use std::collections::BTreeSet;
use std::os::unix::fs::PermissionsExt;

use super::hooks::hook;
use super::*;

/// Two sides, with an edit, a new file and an ignored one that the merge leaves alone.
fn with_edits(label: &str) -> Planted {
    let repo = two_sides(label);
    repo.write("b.md", "mine\n");
    repo.write("새 것.md", "new\n");
    repo.write(".env", "SECRET");
    repo
}

fn lost(before: &BTreeSet<Vec<u8>>, repo: &Planted) -> Vec<String> {
    let now = repo.texts();
    let lost = before.difference(&now);
    lost.map(|text| String::from_utf8_lossy(text).into_owned())
        .collect()
}

/// The person's own texts.
fn mine(repo: &Planted) -> [String; 3] {
    ["b.md", "새 것.md", ".env"].map(|name| repo.text(name))
}

const MINE: [&str; 3] = ["mine\n", "new\n", "SECRET"];

#[test]
fn a_git_that_never_began_changed_nothing() {
    let repo = with_edits("merge-refuses");
    let before = repo.everything();
    let went = repo.beside("merge", "exit 1", || merge(&repo, AtConflict::Refuse));
    assert_eq!(went, Became::NotDone(BranchActFailure::GitStopped));
    assert_eq!(repo.everything(), before);
}

/// Ended before it noted that a merge is under way, with all of it staged.
#[test]
fn a_git_ended_in_the_first_hook_is_taken_back() {
    let repo = with_edits("merge-killed");
    let before = repo.everything();
    hook(&repo, "pre-merge-commit", "kill -9 $PPID");
    let went = merge(&repo, AtConflict::Refuse);
    assert_eq!(went, Became::Done(BranchMerged::TakenBack));
    assert_eq!(repo.everything(), before);
}

#[test]
fn a_git_ended_after_the_commit_is_told_as_merged() {
    let repo = with_edits("merge-after");
    hook(&repo, "post-merge", "kill -9 $PPID");
    let went = merge(&repo, AtConflict::Refuse);
    assert!(
        matches!(
            &went,
            Became::Done(BranchMerged::Merged {
                how: MergeWay::Merge,
                ..
            })
        ),
        "{went:?}"
    );
    assert_eq!(mine(&repo), MINE);
}

/// Git cannot write there: it gives the merge up, takes every tracked file back and puts the edits over.
#[test]
fn a_folder_that_takes_no_file_costs_no_text() {
    let repo = Planted::new("merge-fixed", &[("b.md", "b\n"), ("문서/a.md", "a\n")]);
    repo.branch_with(FEATURE, &[("문서/그쪽 것.md", "theirs\n"), ("c.md", "c\n")]);
    repo.commit(&[("d.md", "d\n")]);
    repo.write("b.md", "mine\n");
    repo.write("새 것.md", "new\n");
    repo.write(".env", "SECRET");
    // An edit Git was told not to show.
    repo.git(&["update-index", "--assume-unchanged", "d.md"]);
    repo.write("d.md", "hidden\n");
    let before = repo.texts();
    let mode = |mode| {
        fs::set_permissions(repo.work.join("문서"), fs::Permissions::from_mode(mode)).unwrap();
    };
    mode(0o555);
    let went = merge(&repo, AtConflict::Refuse);
    mode(0o755);
    assert_eq!(lost(&before, &repo), Vec::<String>::new(), "{went:?}");
    assert_eq!(mine(&repo), MINE, "{went:?}");
    assert_eq!(repo.here().branch.as_deref(), Some("main"));
    assert_eq!(repo.text("d.md"), "hidden\n");
    let marks = repo.git(&["ls-files", "-v", "d.md"]);
    assert_eq!(marks, "h d.md");

    // With the folder open, and without what Git left of the first try, the same merge goes well.
    fs::remove_file(repo.work.join("c.md")).unwrap();
    let went = merge(&repo, AtConflict::Refuse);
    let is_merged = matches!(went, Became::Done(BranchMerged::Merged { .. }));
    assert!(is_merged, "{went:?}");
    assert_eq!(repo.text("d.md"), "hidden\n");
}

/// Another program writes a file of the merge as Git begins.
#[test]
fn a_file_written_since_the_look_is_not_written_over() {
    for name in ["그쪽 것.md", NOTE] {
        let repo = with_edits("merge-meanwhile");
        let body = format!("printf later > '{}/{name}'", repo.work.display());
        let went = repo.beside("merge", &body, || merge(&repo, AtConflict::Refuse));
        assert_eq!(repo.text(name), "later", "{went:?}");
        assert_eq!(mine(&repo), MINE, "{went:?}");
        assert!(
            matches!(
                &went,
                Became::Unknown | Became::Done(BranchMerged::Refused { .. })
            ),
            "{went:?}"
        );
    }
}
