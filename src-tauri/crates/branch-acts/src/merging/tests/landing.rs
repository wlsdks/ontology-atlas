//! Another program commits, or goes to another branch, in the moment before Git begins.

use super::*;

const OTHER: &str = "다른/가지";

fn in_folder(repo: &Planted, body: &str) -> String {
    format!("(cd '{}'; {body}) > /dev/null 2>&1", repo.work.display())
}

fn at_other(repo: &Planted) -> Here {
    Here {
        branch: Some(OTHER.into()),
        head: Some(repo.head()),
    }
}

#[test]
fn a_merge_that_lands_on_another_branch_names_it() {
    for forwards in [false, true] {
        let repo = two_sides("merge-elsewhere");
        if forwards {
            repo.git(&["reset", "-q", "--hard", "HEAD~1"]);
        }
        let main = repo.head();
        repo.git(&["branch", OTHER]);
        if !forwards {
            repo.git(&["switch", "-q", OTHER]);
            repo.commit(&[("다른 것.md", "other\n")]);
            repo.git(&["switch", "-q", "main"]);
        }
        let other = repo.git(&["rev-parse", OTHER]);
        let body = in_folder(&repo, &format!("git switch -q '{OTHER}'"));
        let went = repo.beside(AT_THE_MERGE, &body, || merge(&repo, AtConflict::Refuse));
        let Became::Done(BranchMerged::Merged {
            before,
            elsewhere,
            files,
            ..
        }) = &went
        else {
            panic!("{went:?}");
        };
        assert_eq!(before, &other);
        assert_eq!(elsewhere, &Some(at_other(&repo)));
        assert_eq!(files, &Some(Count::of(2)));
        assert_eq!(repo.git(&["rev-parse", "main"]), main);
    }
}

#[test]
fn a_conflict_on_another_branch_names_it() {
    let repo = clash("merge-clash-elsewhere");
    repo.git(&["branch", OTHER]);
    let body = in_folder(&repo, &format!("git switch -q '{OTHER}'"));
    let went = repo.beside(AT_THE_MERGE, &body, || merge(&repo, AtConflict::StopThere));
    let stopped = BranchMerged::Stopped {
        because: MergeStopped::Conflicts {
            files: names(&["b.md"]),
        },
        elsewhere: Some(at_other(&repo)),
    };
    assert_eq!(went, Became::Done(stopped));
}

/// Such a branch has the merge of old, and nothing lands there now.
#[test]
fn a_branch_that_has_it_already_is_not_told_as_the_place() {
    let repo = two_sides("merge-had-it");
    repo.git(&["switch", "-q", "-c", OTHER]);
    repo.git(&["merge", "-q", "--no-edit", FEATURE]);
    repo.git(&["switch", "-q", "main"]);
    let body = in_folder(&repo, &format!("git switch -q '{OTHER}'"));
    let went = repo.beside(AT_THE_MERGE, &body, || merge(&repo, AtConflict::Refuse));
    assert_eq!(went, Became::Unknown);
}

#[test]
fn a_commit_made_as_git_begins_is_not_counted_among_what_came_in() {
    let repo = two_sides("merge-commit-between");
    let start = repo.head();
    let commit =
        "for at in 1 2 3; do echo x > late-$at.md; done; git add late-*.md; git commit -q -m late";
    let body = in_folder(&repo, commit);
    let went = repo.beside(AT_THE_MERGE, &body, || merge(&repo, AtConflict::Refuse));
    let Became::Done(BranchMerged::Merged {
        before,
        commit,
        elsewhere,
        files,
        ..
    }) = &went
    else {
        panic!("{went:?}");
    };
    assert_ne!(before, &start);
    assert_eq!(before, &repo.git(&["rev-parse", "HEAD^1"]));
    assert_eq!((commit, elsewhere), (&repo.head(), &None));
    assert_eq!(files, &Some(Count::of(2)));
}

/// As after a switch: only the changed files can be ones that Git did not write.
#[cfg(unix)]
#[test]
fn no_folder_is_read_for_new_files_after_git_merged() {
    let repo = Planted::new("merge-asked", &[("a.md", "a\n"), ("b.md", "b\n")]);
    repo.branch_with(FEATURE, &[("b.md", "theirs\n")]);
    repo.commit(&[("c.md", "c\n")]);
    repo.write("a.md", "mine\n");
    repo.write("새 것.md", "new\n");
    let (went, asked) = repo.asked(|| merge(&repo, AtConflict::Refuse));
    assert!(matches!(went, Became::Done(BranchMerged::Merged { .. })));
    let merges = asked.iter().rposition(|it| it.contains(" merge "));
    let after = &asked[merges.expect("Git merges")..];
    let is_diff = |it: &String| it.contains(" diff ");
    assert!(after.iter().any(is_diff), "{after:#?}");
    let is_listing = |it: &String| it.contains(" --others ");
    assert!(!after.iter().any(is_listing), "{after:#?}");
}
