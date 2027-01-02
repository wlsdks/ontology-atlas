//! What a branch is called after a press, and that what it stood for went along.

use act_door::Became;
use git_calls::test_git::a_turn;

use super::{BranchRenamed, ToRename};
use crate::refusal::{BranchRefusal, Halted, UnfinishedAct};
use crate::test_support::{Ended, Planted};

const NOTE: &str = "a 가.md";

fn planted(label: &str) -> Planted {
    Planted::new(label, &[(NOTE, "a\n")])
}

impl Planted {
    fn rename(&self, branch: &str, name: &str) -> Ended<BranchRenamed> {
        self.rename_to_follow(branch, name, None)
    }

    fn rename_to_follow(&self, branch: &str, name: &str, on: Option<&str>) -> Ended<BranchRenamed> {
        let asked = ToRename::new(self.vault(), branch, name, on);
        match asked.read() {
            Ok(renameable) => asked.rename(&a_turn(), &renameable),
            Err(Halted::Refused(why)) => Became::Done(BranchRenamed::Refused { why }),
            Err(Halted::Failed(failure)) => Became::NotDone(failure),
        }
    }

    /// Why `branch` keeps its name, with nothing changed.
    fn keeps(&self, branch: &str, name: &str) -> BranchRefusal {
        let before = self.everything();
        let Became::Done(BranchRenamed::Refused { why }) = self.rename(branch, name) else {
            panic!("it was not refused");
        };
        assert_eq!(self.everything(), before);
        why
    }

    fn names(&self) -> Vec<String> {
        let listed = self.git(&["for-each-ref", "--format=%(refname:short)", "refs/heads/"]);
        listed.lines().map(String::from).collect()
    }

    fn setting(&self, key: &str) -> String {
        self.git(&["config", "--local", "--get-all", key])
    }
}

fn renamed(before: &str, branch: &str) -> Ended<BranchRenamed> {
    Became::Done(BranchRenamed::Renamed {
        branch: branch.into(),
        before: before.into(),
        unfollowed: None,
    })
}

fn taken(branch: &str) -> BranchRefusal {
    BranchRefusal::NameTaken {
        branch: branch.into(),
    }
}

#[test]
fn a_branch_takes_its_commits_what_it_follows_and_its_log_along_and_comes_back() {
    let repo = planted("rename-round");
    let tip = repo.branch_with("기능/하나", &[("b.md", "b\n")]);
    repo.git(&["config", "branch.기능/하나.remote", "origin"]);
    repo.git(&["config", "branch.기능/하나.merge", "refs/heads/one"]);
    repo.write(NOTE, "mine\n");
    let before = repo.everything();
    assert_eq!(
        repo.rename("기능/하나", "기능/둘"),
        renamed("기능/하나", "기능/둘")
    );
    assert_eq!(repo.names(), ["main", "기능/둘"]);
    assert_eq!(repo.git(&["rev-parse", "refs/heads/기능/둘"]), tip);
    assert_eq!(repo.setting("branch.기능/둘.merge"), "refs/heads/one");
    assert!(repo.git(&["reflog", "기능/둘"]).contains("커밋 one"));
    assert_eq!(
        repo.rename("기능/둘", "기능/하나"),
        renamed("기능/둘", "기능/하나")
    );
    assert_eq!(repo.everything(), before);
}

#[test]
fn the_checked_out_branch_stays_checked_out_with_its_changes() {
    let repo = planted("rename-here");
    let head = repo.head();
    repo.write(NOTE, "mine\n");
    repo.write("new.md", "new\n");
    let files = repo.git(&["status", "--porcelain", "-z"]);
    assert_eq!(repo.rename("main", "trunk"), renamed("main", "trunk"));
    assert_eq!(repo.here().name(), "trunk");
    assert_eq!(repo.head(), head);
    assert_eq!(repo.git(&["status", "--porcelain", "-z"]), files);
}

#[test]
fn letters_in_another_case_and_a_folder_of_its_own_name_are_room_enough() {
    let repo = planted("rename-case");
    repo.branch_with("Feature", &[]);
    repo.git(&["config", "branch.Feature.remote", "origin"]);
    assert_eq!(
        repo.rename("Feature", "feature"),
        renamed("Feature", "feature")
    );
    assert_eq!(repo.names(), ["feature", "main"]);
    assert_eq!(repo.setting("branch.feature.remote"), "origin");
    assert_eq!(
        repo.rename("feature", "feature/one"),
        renamed("feature", "feature/one")
    );
    assert_eq!(
        repo.rename("feature/one", "feature"),
        renamed("feature/one", "feature")
    );
    assert_eq!(repo.names(), ["feature", "main"]);
}

#[test]
fn what_an_earlier_branch_of_the_new_name_followed_does_not_come_back() {
    let repo = planted("rename-left-settings");
    repo.branch_with("one", &[]);
    repo.git(&["config", "branch.one.merge", "refs/heads/one"]);
    repo.git(&["config", "branch.two.merge", "refs/heads/old"]);
    assert_eq!(repo.rename("one", "two"), renamed("one", "two"));
    assert_eq!(repo.setting("branch.two.merge"), "refs/heads/one");
}

#[test]
fn a_name_in_use_or_that_git_cannot_write_is_refused() {
    let repo = planted("rename-names");
    repo.branch_with("one", &[]);
    repo.branch_with("two/three", &[]);
    assert_eq!(repo.keeps("one", "main"), taken("main"));
    assert_eq!(repo.keeps("one", "one"), taken("one"));
    assert_eq!(repo.keeps("one", "two"), taken("two/three"));
    for name in ["a b", "-m", "a..b"] {
        let name = name.to_string();
        let why = repo.keeps("one", &name);
        assert_eq!(why, BranchRefusal::NameNotAllowed { name });
    }
    let branch = "none".to_string();
    assert_eq!(
        repo.keeps("none", "new"),
        BranchRefusal::BranchGone { branch }
    );
}

#[test]
fn a_branch_of_another_worktree_keeps_its_name() {
    let repo = planted("rename-elsewhere");
    let other = repo.dir.join("다른 곳");
    repo.git(&[
        "worktree",
        "add",
        "-q",
        "-b",
        "theirs",
        other.to_str().unwrap(),
    ]);
    let BranchRefusal::OpenElsewhere { branch, folder } = repo.keeps("theirs", "ours") else {
        panic!("another reason");
    };
    assert_eq!(branch, "theirs");
    assert!(folder.ends_with("다른 곳"), "{folder}");
}

#[test]
fn a_branch_in_the_middle_of_a_rebase_keeps_its_name() {
    let repo = planted("rename-rebase");
    repo.branch_with("기능", &[(NOTE, "theirs\n")]);
    repo.commit(&[(NOTE, "ours\n")]);
    repo.git(&["switch", "-q", "기능"]);
    let stops = crate::test_support::run_in(&repo.work, &["rebase", "main"]);
    assert!(!stops.status.success());
    let operation = UnfinishedAct::Rebase;
    assert_eq!(
        repo.keeps("기능", "다른것"),
        BranchRefusal::Unfinished { operation }
    );
}

/// Git would give it the name and leave what it follows behind.
#[test]
fn locked_settings_hold_the_name_back() {
    let repo = planted("rename-locked");
    repo.branch_with("one", &[]);
    repo.write(".git/config.lock", "");
    let BranchRefusal::Locked { file } = repo.keeps("one", "two") else {
        panic!("another reason");
    };
    assert!(file.ends_with("config.lock"), "{file}");
}

/// Push sends only to a branch of the same name, so one that went on following the old name could
/// never be sent again from here.
#[test]
fn the_remote_branch_of_the_old_name_is_let_go_and_followed_again_on_the_way_back() {
    let repo = planted("rename-follows");
    repo.branch_with("one", &[]);
    repo.git(&["remote", "add", "origin", "/nowhere"]);
    repo.git(&["config", "branch.one.remote", "origin"]);
    repo.git(&["config", "branch.one.merge", "refs/heads/one"]);
    repo.git(&["config", "branch.one.description", "kept"]);
    assert_eq!(
        repo.rename("one", "two"),
        Became::Done(BranchRenamed::Renamed {
            branch: "two".into(),
            before: "one".into(),
            unfollowed: Some("origin".into()),
        })
    );
    let settings = || repo.git(&["config", "--local", "--get-regexp", "^branch\\."]);
    assert_eq!(settings(), "branch.two.description kept");
    assert_eq!(
        repo.rename_to_follow("two", "one", Some("origin")),
        renamed("two", "one")
    );
    assert_eq!(repo.setting("branch.one.remote"), "origin");
    assert_eq!(repo.setting("branch.one.merge"), "refs/heads/one");
}

#[test]
fn a_branch_is_never_set_to_follow_an_address_the_page_names() {
    let repo = planted("rename-address");
    repo.branch_with("one", &[]);
    let address = Some("https://example.com/x.git");
    assert_eq!(
        repo.rename_to_follow("one", "two", address),
        renamed("one", "two")
    );
    let listed = repo.git(&["config", "--local", "--list"]);
    assert!(!listed.contains("branch.two"), "{listed}");
}

/// Whether the disk of the tests folds letters, as on a Mac and on Windows.
fn folds_letters(repo: &Planted) -> bool {
    repo.git(&["config", "--get", "core.ignorecase"]) == "true"
}

/// Git compares the name `HEAD` was given with the branch's letter by letter, and would leave a checkout on
/// a branch that is gone, with every file as new.
#[test]
fn a_branch_switched_to_in_other_letters_takes_the_checkout_along() {
    let repo = planted("rename-letters");
    if !folds_letters(&repo) {
        return;
    }
    repo.branch_with("Feature", &[("b.md", "b\n")]);
    repo.git(&["switch", "-q", "feature"]);
    assert_eq!(repo.rename("Feature", "done"), renamed("Feature", "done"));
    assert_eq!(repo.git(&["symbolic-ref", "HEAD"]), "refs/heads/done");
    assert_eq!(repo.git(&["status", "--porcelain"]), "");
}

#[test]
fn a_branch_open_elsewhere_in_other_letters_keeps_its_name() {
    let repo = planted("rename-letters-held");
    if !folds_letters(&repo) {
        return;
    }
    repo.branch_with("Feature", &[]);
    repo.git(&["worktree", "add", "-q", "../held-letters", "feature"]);
    assert!(matches!(
        repo.keeps("Feature", "done"),
        BranchRefusal::OpenElsewhere { .. }
    ));
}

/// Git keeps the spelling of a folder another branch lies in, and writes the settings under the asked one.
#[test]
fn a_folder_another_branch_spells_in_other_letters_is_refused() {
    let repo = planted("rename-folder-letters");
    if !folds_letters(&repo) {
        return;
    }
    repo.branch_with("Feat/x", &[]);
    repo.branch_with("Feat/z", &[]);
    assert_eq!(repo.keeps("Feat/x", "feat/x"), taken("Feat/z"));
    assert_eq!(repo.keeps("Feat/x", "feat/y"), taken("Feat/z"));
    repo.git(&["branch", "-D", "Feat/z"]);
    assert_eq!(repo.rename("Feat/x", "feat/x"), renamed("Feat/x", "feat/x"));
    assert!(repo.names().contains(&"feat/x".to_string()));
}

#[test]
fn a_remote_branch_it_was_given_since_stays() {
    let repo = planted("rename-follows-since");
    repo.branch_with("two", &[]);
    repo.git(&["remote", "add", "origin", "/nowhere"]);
    repo.git(&["config", "branch.two.remote", "other"]);
    repo.git(&["config", "branch.two.merge", "refs/heads/main"]);
    let back = repo.rename_to_follow("two", "one", Some("origin"));
    assert_eq!(back, renamed("two", "one"));
    assert_eq!(repo.setting("branch.one.remote"), "other");
    assert_eq!(repo.setting("branch.one.merge"), "refs/heads/main");
}
