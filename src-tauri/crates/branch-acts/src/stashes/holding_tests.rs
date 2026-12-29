//! A worktree cleared away and brought back, over real repositories.

#![expect(
    clippy::disallowed_methods,
    reason = "it makes and reads a repository with the plain Git"
)]

use std::fs;
use std::path::PathBuf;

use git_calls::test_git::a_turn;

use super::*;
use crate::test_support::{Planted, git_in, write_in};

const WHOSE: &str = "5f0c8b1e-1111-4222-8333-444455556666";
const NOTE: &str = "문서/새 노트.md";

struct Beside {
    repo: Planted,
    folder: PathBuf,
}

/// A worktree beside the repository with every kind of change there is.
fn worktree(label: &str) -> Beside {
    let files = [
        (NOTE, "one\n"),
        ("b.md", "b\n"),
        ("지울 것.md", "x\n"),
        (".gitignore", "dist/\n"),
    ];
    let repo = Planted::new(label, &files);
    let folder = repo.dir.join("내 작업 work-worktrees/첫 일");
    let at = folder.to_string_lossy().into_owned();
    repo.git(&["worktree", "add", "-q", "-b", "work/first", &at]);
    let beside = Beside { repo, folder };
    beside.write("b.md", "committed\n");
    beside.git(&["commit", "-qam", "two"]);
    beside.write(NOTE, "staged\n");
    beside.git(&["add", NOTE]);
    beside.write(NOTE, "staged and edited\n");
    beside.git(&["rm", "-q", "지울 것.md"]);
    beside.write("새 폴더/새 것.md", "new\n");
    beside.write("dist/out.js", "built\n");
    beside
}

impl Beside {
    fn git(&self, args: &[&str]) -> String {
        git_in(&self.folder, args)
    }

    fn write(&self, name: &str, text: &str) {
        write_in(&self.folder, name, text);
    }

    fn text(&self, name: &str) -> Option<String> {
        fs::read_to_string(self.folder.join(name)).ok()
    }

    /// What Git says of the files, staged and not, with the text of each that is new or edited.
    fn changes(&self) -> (String, String, String, Vec<Option<String>>) {
        (
            self.git(&["status", "--porcelain", "-uall"]),
            self.git(&["diff", "--cached"]),
            self.git(&["diff"]),
            vec![self.text("새 폴더/새 것.md"), self.text(NOTE)],
        )
    }

    fn holds(&self) -> Held {
        let seen = Holdable::read(&self.folder).unwrap();
        Held::make(&a_turn(), &self.folder, &seen, WHOSE).unwrap()
    }

    fn tidied(&self) -> Held {
        let held = self.holds();
        let removed = remove_folder(&a_turn(), &self.repo.work, &self.folder, &held);
        assert_eq!(removed, Removed::Gone);
        held
    }

    fn names(&self) -> String {
        self.repo.git(&["for-each-ref", "refs/atlas"])
    }

    /// What stands beside the folder, hidden or not.
    fn beside(&self) -> Vec<String> {
        let names = fs::read_dir(self.folder.parent().unwrap()).unwrap();
        names
            .map(|name| name.unwrap().file_name().to_string_lossy().into_owned())
            .collect()
    }

    fn add_again(&self) {
        let at = self.folder.to_string_lossy().into_owned();
        self.repo.git(&["worktree", "add", "-q", &at, "work/first"]);
    }

    fn give_back(&self, held: &Held) -> GivenBack {
        let changes = held.changes.as_deref().unwrap();
        give_back(&a_turn(), &self.folder, &held.name, changes)
    }
}

#[test]
fn a_worktree_goes_whole_and_comes_back_staged_as_it_was_twice() {
    let own = worktree("hold-round");
    let before = own.changes();
    for _ in 0..2 {
        let held = own.tidied();
        assert_eq!(held.of.files.len(), 3);
        assert!(own.beside().is_empty(), "{:?}", own.beside());
        assert_eq!(own.repo.git(&["worktree", "list"]).lines().count(), 1);
        assert!(own.repo.stashes().is_empty(), "it is on nobody's list");
        assert!(own.names().contains(&held.name));

        own.add_again();
        assert_eq!(own.give_back(&held), GivenBack::Whole);
        assert_eq!(own.changes(), before);
        assert_eq!(own.names(), "", "nothing is held any more");
    }
}

#[test]
fn commits_outlive_their_branch_and_the_branch_comes_back() {
    let own = worktree("hold-branch");
    own.git(&["add", "-A"]);
    own.git(&["commit", "-qm", "three"]);
    let head = own.git(&["rev-parse", "HEAD"]);
    let held = own.tidied();
    assert_eq!((&held.changes, held.points_at()), (&None, head.as_str()));
    own.repo.git(&["branch", "-qD", "work/first"]);
    own.repo
        .git(&["-c", "gc.reflogExpire=now", "gc", "-q", "--prune=now"]);
    let turn = a_turn();
    let top = &own.repo.work;
    assert!(!branch_stands(&turn, top, "-x", &head));
    assert!(branch_stands(&turn, top, "work/first", &head));
    let again = own.repo.git(&["rev-parse", "refs/heads/work/first"]);
    assert_eq!(again, head);
}

#[test]
fn what_is_written_after_the_hold_keeps_the_folder() {
    let own = worktree("hold-late");
    let held = own.holds();
    own.write("새 폴더/늦은 것.md", "late\n");
    let before = own.changes();
    let removed = remove_folder(&a_turn(), &own.repo.work, &own.folder, &held);
    assert_eq!(removed, Removed::NotBegun);
    assert_eq!(own.changes(), before);
    assert_eq!(own.text("새 폴더/늦은 것.md").as_deref(), Some("late\n"));
    assert_eq!(own.beside(), ["첫 일"]);
    held.let_go(&a_turn(), &own.repo.work);
    assert_eq!(own.names(), "");
}

#[test]
fn neither_the_project_s_own_folder_nor_a_locked_one_goes() {
    let own = worktree("hold-locked");
    let at = own.folder.to_string_lossy().into_owned();
    own.repo.git(&["worktree", "lock", &at]);
    let held = own.holds();
    let before = own.changes();
    let removed = remove_folder(&a_turn(), &own.repo.work, &own.folder, &held);
    assert_eq!(removed, Removed::NotBegun);
    assert_eq!(
        (own.changes(), own.beside()),
        (before, vec!["첫 일".into()])
    );

    let seen = Holdable::read(&own.repo.work).unwrap();
    let held = Held::make(&a_turn(), &own.repo.work, &seen, WHOSE).unwrap();
    let removed = remove_folder(&a_turn(), &own.repo.work, &own.repo.work, &held);
    assert_eq!(removed, Removed::NotBegun);
    assert_eq!(own.repo.text("b.md"), "b\n");
}

/// Atlas may end after the changes are held and before the folder goes.
#[test]
fn changes_that_never_left_the_folder_are_let_go_of_there() {
    let own = worktree("hold-cut");
    let before = own.changes();
    let held = own.holds();
    let again = own.holds();
    assert!(again.is_same_as(&own.folder, held.changes.as_deref().unwrap()));
    assert_eq!(own.give_back(&held), GivenBack::Whole);
    assert_eq!(own.changes(), before);
}

#[test]
fn other_changes_in_the_way_keep_them_held() {
    let own = worktree("hold-clash");
    let held = own.tidied();
    own.add_again();
    own.write(NOTE, "somebody else\n");
    assert_eq!(own.give_back(&held), GivenBack::StillHeld);
    assert_eq!(own.text(NOTE).as_deref(), Some("somebody else\n"));
    assert_eq!(own.text("새 폴더/새 것.md"), None);
    let other = own.holds();
    assert!(!other.is_same_as(&own.folder, held.changes.as_deref().unwrap()));
    own.git(&["checkout", "-q", "--", "."]);
    assert_eq!(own.give_back(&held), GivenBack::Whole);
}

#[test]
fn a_folder_nobody_could_bring_back_whole_is_not_held() {
    let own = worktree("hold-not");
    let head = own.git(&["rev-parse", "HEAD"]);
    let own_repository = own.folder.join("안의 저장소");
    test_git_settings::repository(&own_repository, &test_git_settings::TESTER);
    let refused = Holdable::read(&own.folder);
    assert_eq!(refused, Err(NotHeld::Files(vec!["안의 저장소/".into()])));
    fs::remove_dir_all(own_repository).unwrap();

    own.git(&["update-index", "--assume-unchanged", "b.md"]);
    own.write("b.md", "hidden\n");
    let refused = Holdable::read(&own.folder);
    assert_eq!(refused, Err(NotHeld::Files(vec!["b.md".into()])));
    own.git(&["update-index", "--no-assume-unchanged", "b.md"]);

    own.git(&["stash", "-q", "-u"]);
    own.git(&["checkout", "-q", "--detach", &head]);
    assert_eq!(Holdable::read(&own.folder), Err(NotHeld::NoBranch));
    assert_eq!(own.names(), "");
}

/// The name and the commit may come from a file somebody else wrote.
#[test]
fn no_name_but_its_own_is_ever_taken_away() {
    let own = worktree("hold-names");
    let head = own.repo.head();
    let turn = a_turn();
    for name in ["refs/heads/main", "refs/atlas/tidied/../../heads/main"] {
        let_go(&turn, &own.repo.work, name, &head);
        let within = format!("{name}/{head}");
        let_go(&turn, &own.repo.work, &within, &head);
    }
    assert_eq!(own.repo.head(), head);
}

#[test]
fn a_press_that_cannot_be_written_down_or_is_called_off_leaves_all_as_it_was() {
    let own = worktree("hold-press");
    let before = own.changes();
    let seen = Holdable::read(&own.folder).unwrap();
    let what = |earlier| ToClear {
        main: &own.repo.work,
        folder: &own.folder,
        seen: &seen,
        whose: WHOSE,
        earlier,
    };
    let turn = a_turn();
    let press = |earlier, noted, goes| clear_away(&turn, &what(earlier), &|_| noted, &|| goes);
    assert_eq!(press(None, false, true), Err(NotHeld::NotNoted));
    assert_eq!(press(None, true, false), Ok(Removed::NotBegun));
    let head = own.git(&["rev-parse", "HEAD"]);
    assert_eq!(press(Some(&head), true, true), Err(NotHeld::HoldsOthers));
    assert_eq!(
        (own.names(), own.changes()),
        (String::new(), before.clone())
    );

    let earlier = own.holds();
    let commit = earlier.changes.clone().unwrap();
    assert_eq!(press(Some(&commit), true, true), Ok(Removed::Gone));
    let back = ToMakeAgain {
        branch: "work/first",
        head: &head,
        points_at: &commit,
    };
    assert!(make_room(&turn, &own.repo.work, &own.folder, &back));
    own.add_again();
    assert_eq!(own.give_back(&earlier), GivenBack::Whole);
    assert_eq!(own.changes(), before);
}

/// Atlas ends after the folder took its other name and before Git forgot the worktree.
#[test]
fn a_press_cut_off_half_way_makes_room_for_the_same_place() {
    let own = worktree("hold-half");
    let before = own.changes();
    let held = own.holds();
    let moved = moved_place(&own.folder, held.points_at()).unwrap();
    rename(&own.folder, &moved).unwrap();
    let back = ToMakeAgain {
        branch: "work/first",
        head: &held.of.head,
        points_at: held.points_at(),
    };
    assert!(make_room(&a_turn(), &own.repo.work, &own.folder, &back));
    assert!(own.beside().is_empty(), "{:?}", own.beside());
    own.add_again();
    assert_eq!(own.give_back(&held), GivenBack::Whole);
    assert_eq!(own.changes(), before);
}
