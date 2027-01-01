//! What is left of each branch after a press, and after its Undo.

use act_door::Became;
use git_calls::test_git::a_turn;

use super::restoring::{BranchesRestored, NotBack, NotRestored};
use super::{BranchTip, Branches, BranchesDeleted, LeftBranch, NotDeleted};
use crate::test_support::{Ended, Planted, names};

const NOTE: &str = "a 가.md";

fn planted(label: &str) -> Planted {
    Planted::new(label, &[(NOTE, "a\n")])
}

impl Planted {
    /// A branch where `HEAD` stands.
    fn merged(&self, name: &str) -> BranchTip {
        self.git(&["branch", "--no-track", name]);
        self.tip(name)
    }

    fn tip(&self, name: &str) -> BranchTip {
        BranchTip {
            name: name.into(),
            hash: self.git(&["rev-parse", &format!("refs/heads/{name}")]),
        }
    }

    fn branches(&self) -> String {
        self.git(&["for-each-ref", "--format=%(refname:short)", "refs/heads/"])
    }

    fn these(&self, tips: &[BranchTip]) -> Branches {
        Branches::new(self.vault(), tips.to_vec())
    }

    fn delete(&self, tips: &[BranchTip]) -> Ended<BranchesDeleted> {
        let these = self.these(tips);
        these.delete(&a_turn(), &these.judge().unwrap())
    }

    fn bring_back(&self, tips: &[BranchTip]) -> Ended<BranchesRestored> {
        let these = self.these(tips);
        these.restore(&a_turn(), &these.restorable().unwrap())
    }

    /// Why the one of `tips` stays, with nothing changed.
    fn stays(&self, tip: &BranchTip) -> NotDeleted {
        let before = self.everything();
        let Became::Done(BranchesDeleted::Deleted { deleted, mut left }) =
            self.delete(std::slice::from_ref(tip))
        else {
            panic!("it was refused");
        };
        assert_eq!((deleted, left.len()), (Vec::new(), 1));
        assert_eq!(self.everything(), before);
        left.remove(0).because
    }
}

fn gone(tips: &[BranchTip], left: Vec<LeftBranch>) -> Ended<BranchesDeleted> {
    let deleted = tips.to_vec();
    Became::Done(BranchesDeleted::Deleted { deleted, left })
}

fn back(restored: &[&str], left: &[(&str, NotRestored)]) -> Ended<BranchesRestored> {
    let left = left.iter().map(|(name, because)| NotBack {
        name: (*name).into(),
        because: *because,
    });
    Became::Done(BranchesRestored::Restored {
        restored: names(restored),
        left: left.collect(),
    })
}

#[test]
fn deleted_branches_come_back_where_they_stood_with_what_they_followed() {
    let repo = planted("branches-round");
    let tips = [repo.merged("기능/하나"), repo.merged("기능/둘")];
    repo.git(&["config", "branch.기능/하나.remote", "origin"]);
    repo.git(&["config", "branch.기능/하나.merge", "refs/heads/one"]);
    repo.write(NOTE, "mine\n");
    let before = repo.everything();
    assert_eq!(repo.delete(&tips), gone(&tips, Vec::new()));
    assert_eq!(repo.branches(), "main");
    assert_eq!(repo.bring_back(&tips), back(&["기능/하나", "기능/둘"], &[]));
    assert_eq!(repo.everything(), before);
}

#[test]
fn what_is_not_as_the_person_saw_it_stays_and_says_why() {
    let repo = planted("branches-stay");
    let done = repo.merged("done");
    repo.branch_with("ahead", &[("b.md", "b\n")]);
    assert_eq!(repo.stays(&repo.tip("ahead")), NotDeleted::NotMerged);

    let seen = repo.merged("moved");
    let on = repo.commit(&[(NOTE, "on\n")]);
    repo.git(&["update-ref", "refs/heads/moved", &on]);
    assert_eq!(repo.stays(&seen), NotDeleted::Moved);

    let main = repo.tip("main");
    assert!(matches!(repo.stays(&main), NotDeleted::OpenIn { .. }));
    repo.git(&["switch", "-q", "--detach"]);
    assert_eq!(repo.stays(&main), NotDeleted::Reserved);
    repo.git(&["symbolic-ref", "refs/heads/alias", "refs/heads/done"]);
    assert_eq!(repo.stays(&repo.tip("alias")), NotDeleted::Reserved);

    let never = BranchTip {
        name: "never".into(),
        hash: on,
    };
    assert_eq!(repo.stays(&never), NotDeleted::Gone);

    let all = [done.clone(), seen];
    let left = vec![LeftBranch {
        name: "moved".into(),
        because: NotDeleted::Moved,
    }];
    repo.git(&["symbolic-ref", "-d", "refs/heads/alias"]);
    assert_eq!(repo.delete(&all), gone(&[done], left));
}

/// A branch that a rebase rewrites is checked out nowhere until the rebase ends.
#[test]
fn a_branch_another_worktree_has_or_rebases_stays_and_names_the_folder() {
    let repo = planted("branches-elsewhere");
    let tip = repo.merged("held");
    let folder = repo.dir.join("다른 곳");
    let other = folder.to_str().unwrap();
    repo.git(&["worktree", "add", "-q", other, "held"]);
    let named = |because: NotDeleted| match because {
        NotDeleted::OpenIn { folder } => folder.ends_with("다른 곳"),
        _ => false,
    };
    assert!(named(repo.stays(&tip)));
    repo.git(&["-C", other, "switch", "-q", "--detach"]);
    let git_dir = repo.git(&["-C", other, "rev-parse", "--absolute-git-dir"]);
    let rebase = std::path::Path::new(&git_dir).join("rebase-merge");
    std::fs::create_dir(&rebase).unwrap();
    std::fs::write(rebase.join("head-name"), "refs/heads/held\n").unwrap();
    assert!(named(repo.stays(&tip)));
}

/// What the remote has decides, not the local branch of the same name.
#[test]
fn a_branch_is_measured_against_what_was_fetched() {
    let repo = planted("branches-remote");
    let first = repo.head();
    repo.git(&["remote", "add", "origin", "https://example.invalid/a.git"]);
    repo.git(&["update-ref", "refs/remotes/origin/main", &first]);
    repo.git(&[
        "symbolic-ref",
        "refs/remotes/origin/HEAD",
        "refs/remotes/origin/main",
    ]);
    let theirs = repo.branch_with("pushed", &[("b.md", "b\n")]);
    repo.git(&["update-ref", "refs/remotes/origin/main", &theirs]);
    let tip = repo.tip("pushed");
    assert_eq!(
        repo.delete(std::slice::from_ref(&tip)),
        gone(&[tip], Vec::new())
    );
}

#[cfg(unix)]
#[test]
fn a_branch_that_moves_or_is_checked_out_under_the_press_stays_and_the_others_go() {
    let repo = planted("branches-race");
    let tips = [repo.merged("one"), repo.merged("two")];
    let ahead = repo.branch_with("ahead", &[("b.md", "b\n")]);
    let work = repo.work.display();
    let moves = format!("git -C '{work}' update-ref refs/heads/two {ahead}");
    let left = vec![LeftBranch {
        name: "two".into(),
        because: NotDeleted::Moved,
    }];
    let ended = repo.beside("update-ref", &moves, || repo.delete(&tips));
    assert_eq!(ended, gone(&tips[..1], left));
    assert_eq!(repo.tip("two").hash, ahead);

    let tips = [repo.merged("one"), repo.merged("three")];
    let folder = repo.dir.join("taken");
    let takes = format!(
        "git -C '{work}' worktree add -q '{}' three",
        folder.display()
    );
    let ended = repo.beside("update-ref", &takes, || repo.delete(&tips));
    let Became::Done(BranchesDeleted::Deleted { deleted, left }) = ended else {
        panic!("{ended:?}");
    };
    assert_eq!(deleted, tips[..1]);
    assert!(
        matches!(
            &left[..],
            [LeftBranch {
                because: NotDeleted::OpenIn { .. },
                ..
            }]
        ),
        "{left:?}"
    );
    assert_eq!(repo.tip("three"), tips[1]);
}

#[test]
fn a_name_taken_since_keeps_its_new_branch() {
    let repo = planted("branches-taken");
    let tips = [repo.merged("one"), repo.merged("two"), repo.merged("three")];
    repo.delete(&tips);
    let new = repo.branch_with("one", &[("b.md", "b\n")]);
    repo.git(&["branch", "--no-track", "two/below"]);
    assert_eq!(
        repo.bring_back(&tips),
        back(
            &["three"],
            &[
                ("one", NotRestored::NameTaken),
                ("two", NotRestored::NameTaken)
            ]
        )
    );
    assert_eq!(repo.tip("one").hash, new);
}

/// Whether this disk keeps `a` and `A` in one file.
fn folds_case(repo: &Planted) -> bool {
    repo.work.join(".GIT").exists()
}

fn is_open_in(because: &NotDeleted, end: &str) -> bool {
    matches!(because, NotDeleted::OpenIn { folder } if folder.ends_with(end))
}

/// `git switch Feature` opens the branch `feature` there, and `HEAD` keeps the letters that were typed.
#[test]
fn a_branch_checked_out_in_other_letters_stays() {
    let repo = planted("branches-letters");
    if !folds_case(&repo) {
        return;
    }
    let tips = [repo.merged("feature"), repo.merged("held")];
    repo.git(&["checkout", "-q", "Feature"]);
    assert!(is_open_in(&repo.stays(&tips[0]), "work"));
    let other = repo.dir.join("other");
    repo.git(&["worktree", "add", "-q", other.to_str().unwrap(), "Held"]);
    assert!(is_open_in(&repo.stays(&tips[1]), "other"));

    repo.git(&["switch", "-q", "--detach"]);
    let heads = repo.work.join(".git/refs/heads");
    std::fs::rename(heads.join("main"), heads.join("Main")).unwrap();
    assert_eq!(repo.stays(&repo.tip("Main")), NotDeleted::Reserved);
}

#[cfg(unix)]
#[test]
fn a_branch_checked_out_in_other_letters_under_the_press_comes_back() {
    let repo = planted("branches-letters-race");
    if !folds_case(&repo) {
        return;
    }
    let tip = repo.merged("feature");
    let takes = format!("git -C '{}' checkout -q Feature", repo.work.display());
    let ended = repo.beside("update-ref", &takes, || {
        repo.delete(std::slice::from_ref(&tip))
    });
    let Became::Done(BranchesDeleted::Deleted { deleted, left }) = ended else {
        panic!("{ended:?}");
    };
    assert_eq!((deleted, left.len()), (Vec::new(), 1));
    assert_eq!(repo.tip("feature"), tip);
}

/// One file holds both, so either name would take the other along.
#[test]
fn two_names_in_one_file_both_stay() {
    let repo = planted("branches-twins");
    if !folds_case(&repo) {
        return;
    }
    let packed = repo.merged("feature");
    repo.git(&["pack-refs", "--all"]);
    repo.git(&["update-ref", "refs/heads/Feature", &packed.hash]);
    assert_eq!(repo.branches(), "Feature\nfeature\nmain");
    for name in ["feature", "Feature"] {
        assert_eq!(repo.stays(&repo.tip(name)), NotDeleted::Reserved);
    }
}

/// A drive that is unplugged takes the folder away and not what Git wrote about it.
#[test]
fn a_branch_that_a_worktree_rebases_stays_while_its_folder_is_away() {
    let repo = planted("branches-away");
    let tip = repo.merged("held");
    let folder = repo.dir.join("away");
    let other = folder.to_str().unwrap();
    repo.git(&["worktree", "add", "-q", "--detach", other]);
    let git_dir = repo.git(&["-C", other, "rev-parse", "--absolute-git-dir"]);
    let rebase = std::path::Path::new(&git_dir).join("rebase-merge");
    std::fs::create_dir(&rebase).unwrap();
    std::fs::write(rebase.join("head-name"), "refs/heads/held\n").unwrap();
    std::fs::rename(&folder, repo.dir.join("moved")).unwrap();
    assert!(is_open_in(&repo.stays(&tip), "away"));
}

#[test]
fn a_name_that_holds_no_commit_stays_and_holds_back_no_other() {
    let repo = planted("branches-no-commit");
    let good = repo.merged("good");
    repo.git(&["tag", "-a", "-m", "v1", "v1"]);
    let tag = repo.git(&["rev-parse", "refs/tags/v1"]);
    std::fs::write(repo.work.join(".git/refs/heads/tagged"), format!("{tag}\n")).unwrap();
    let none = "1".repeat(40);
    std::fs::write(repo.work.join(".git/refs/heads/none"), format!("{none}\n")).unwrap();
    let tip = |name: &str, hash: &str| BranchTip {
        name: name.into(),
        hash: hash.into(),
    };
    let reserved = |name: &str| LeftBranch {
        name: name.into(),
        because: NotDeleted::Reserved,
    };
    let asked = [good.clone(), tip("tagged", &tag), tip("none", &none)];
    assert_eq!(
        repo.delete(&asked),
        gone(&[good], vec![reserved("tagged"), reserved("none")])
    );
}

/// Git would read another commit in place of the one that is there.
#[test]
fn neither_a_replacement_nor_a_graft_makes_a_branch_merged() {
    let repo = planted("branches-replaced");
    let ahead = repo.branch_with("ahead", &[("b.md", "b\n")]);
    let empty = repo.git(&[
        "commit-tree",
        "-m",
        "both",
        "HEAD^{tree}",
        "-p",
        "HEAD",
        "-p",
        &ahead,
    ]);
    let main = repo.commit(&[(NOTE, "on\n")]);
    repo.git(&["replace", &main, &empty]);
    assert_eq!(repo.stays(&repo.tip("ahead")), NotDeleted::NotMerged);
    repo.git(&["replace", "-d", &main]);
    let graft = format!("{main} {ahead}\n");
    std::fs::create_dir_all(repo.work.join(".git/info")).unwrap();
    std::fs::write(repo.work.join(".git/info/grafts"), graft).unwrap();
    assert_eq!(repo.stays(&repo.tip("ahead")), NotDeleted::NotMerged);
}

#[test]
fn one_lost_commit_holds_back_no_other_undo() {
    let repo = planted("branches-lost");
    let one = repo.merged("one");
    let lost = BranchTip {
        name: "lost".into(),
        hash: "2".repeat(40),
    };
    repo.delete(std::slice::from_ref(&one));
    assert_eq!(
        repo.bring_back(&[lost, one]),
        back(&["one"], &[("lost", NotRestored::CommitGone)])
    );
}

#[cfg(unix)]
#[test]
fn a_default_branch_that_moves_under_the_press_is_judged_again() {
    let repo = planted("branches-default-moves");
    let work = repo.work.display().to_string();
    let first = repo.head();
    repo.commit(&[(NOTE, "on\n")]);
    let tip = repo.merged("one");
    repo.git(&["switch", "-q", "--detach"]);
    let forced = format!("git -C '{work}' update-ref refs/heads/main {first}");
    let ended = repo.beside("update-ref", &forced, || {
        repo.delete(std::slice::from_ref(&tip))
    });
    let left = vec![LeftBranch {
        name: "one".into(),
        because: NotDeleted::NotMerged,
    }];
    assert_eq!(ended, gone(&[], left));
    assert_eq!(repo.tip("one"), tip);

    repo.git(&["update-ref", "refs/heads/main", &tip.hash]);
    let on = repo.git(&["commit-tree", "-m", "on", "HEAD^{tree}", "-p", &tip.hash]);
    let forward = format!("git -C '{work}' update-ref refs/heads/main {on}");
    let ended = repo.beside("update-ref", &forward, || {
        repo.delete(std::slice::from_ref(&tip))
    });
    assert_eq!(ended, gone(&[tip], Vec::new()));
}

#[test]
fn a_locked_branch_stays_and_the_others_go() {
    let repo = planted("branches-locked");
    let tips = [repo.merged("one"), repo.merged("two")];
    std::fs::write(repo.work.join(".git/refs/heads/one.lock"), "").unwrap();
    let left = vec![LeftBranch {
        name: "one".into(),
        because: NotDeleted::Locked,
    }];
    assert_eq!(repo.delete(&tips), gone(&tips[1..], left));
}
