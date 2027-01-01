//! What is left of each branch after a press, and after its Undo.

use act_door::Became;
use git_calls::test_git::a_turn;

use super::restoring::BranchesRestored;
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

fn back(restored: &[&str], left: &[&str]) -> Ended<BranchesRestored> {
    Became::Done(BranchesRestored::Restored {
        restored: names(restored),
        left: names(left),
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
    assert_eq!(repo.bring_back(&tips), back(&["three"], &["one", "two"]));
    assert_eq!(repo.tip("one").hash, new);
}
