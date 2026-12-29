//! A worktree cleared away and brought back, over real repositories.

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
            vec![
                self.text("새 폴더/새 것.md"),
                self.text(NOTE),
                self.text("dist/out.js"),
            ],
        )
    }

    fn holds(&self) -> Held {
        Held::make(&a_turn(), &self.folder, &self.seen(), WHOSE).unwrap()
    }

    /// What is there, with the one ignored file.
    fn seen(&self) -> Holdable {
        Holdable {
            ignored: vec!["dist/out.js".into()],
            ..Holdable::read(&self.folder).unwrap()
        }
    }

    fn removed(&self, held: &Held) -> Removed {
        remove_folder(&a_turn(), &self.repo.work, &self.folder, held, &|_| true)
    }

    fn back(&self, held: &Held) -> Room {
        let back = ToMakeAgain {
            branch: "work/first",
            head: &held.of.head,
            points_at: held.points_at(),
        };
        make_room(&a_turn(), &self.repo.work, &self.folder, &back)
    }

    fn tidied(&self) -> Held {
        let held = self.holds();
        assert_eq!(self.removed(&held), Removed::Gone);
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
        let given = give_back(&a_turn(), &self.folder, &held.name, changes, Into::Standing);
        if given == GivenBack::Whole {
            let_go(&a_turn(), &self.repo.work, &held.name, changes);
        }
        given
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
    fs::remove_dir_all(own.folder.join("dist")).unwrap();
    let tip = own.git(&["rev-parse", "HEAD"]);
    let seen = Holdable::read(&own.folder).unwrap();
    let held = Held::make(&a_turn(), &own.folder, &seen, WHOSE).unwrap();
    assert_eq!(own.removed(&held), Removed::Gone);
    assert_eq!((&held.changes, held.points_at()), (&None, tip.as_str()));
    own.repo.git(&["branch", "-qD", "work/first"]);
    own.repo
        .git(&["-c", "gc.reflogExpire=now", "gc", "-q", "--prune=now"]);
    let turn = a_turn();
    let top = &own.repo.work;
    assert!(!branch_stands(&turn, top, "-x", &tip));
    assert!(branch_stands(&turn, top, "work/first", &tip));
    let again = own.repo.git(&["rev-parse", "refs/heads/work/first"]);
    assert_eq!(again, tip);
}

#[test]
fn what_is_written_after_the_hold_keeps_the_folder() {
    let own = worktree("hold-late");
    let held = own.holds();
    own.write("새 폴더/늦은 것.md", "late\n");
    let before = own.changes();
    assert_eq!(own.removed(&held), Removed::NotBegun);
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
    assert_eq!(own.removed(&held), Removed::NotBegun);
    assert_eq!(
        (own.changes(), own.beside()),
        (before, vec!["첫 일".into()])
    );

    let seen = Holdable::read(&own.repo.work).unwrap();
    let held = Held::make(&a_turn(), &own.repo.work, &seen, WHOSE).unwrap();
    let removed = remove_folder(&a_turn(), &own.repo.work, &own.repo.work, &held, &|_| true);
    assert_eq!(removed, Removed::NotBegun);
    assert_eq!(own.repo.text("b.md"), "b\n");
}

/// Atlas may end after the changes are held and before the folder goes, and the person goes on.
#[test]
fn changes_that_never_left_the_folder_are_let_go_of_there() {
    let own = worktree("hold-cut");
    let before = own.changes();
    let held = own.holds();
    own.write("later.md", "written since\n");
    assert_eq!(own.give_back(&held), GivenBack::Whole);
    assert_eq!(own.names(), "");
    assert_eq!(
        own.give_back(&held),
        GivenBack::Whole,
        "a line may say so still"
    );
    fs::remove_file(own.folder.join("later.md")).unwrap();
    assert_eq!(own.changes(), before);

    let held = own.holds();
    own.git(&["add", "-A"]);
    own.git(&["commit", "-qm", "all of it"]);
    // The text that was staged alone is in no commit.
    assert_eq!(own.give_back(&held), GivenBack::StillHeld);
    own.write(NOTE, "staged\n");
    assert_eq!(own.give_back(&held), GivenBack::Whole);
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

    own.write("b.md", "hidden\n");
    for (mark, unmark) in [
        ("--assume-unchanged", "--no-assume-unchanged"),
        ("--skip-worktree", "--no-skip-worktree"),
    ] {
        own.git(&["update-index", mark, "b.md"]);
        let refused = Holdable::read(&own.folder);
        assert_eq!(refused, Err(NotHeld::Files(vec!["b.md".into()])), "{mark}");
        own.git(&["update-index", unmark, "b.md"]);
    }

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
    let seen = own.seen();
    let what = |earlier| ToClear {
        main: &own.repo.work,
        folder: &own.folder,
        seen: &seen,
        whose: WHOSE,
        earlier,
    };
    let turn = a_turn();
    let press = |earlier, noted, goes| clear_away(&turn, &what(earlier), &|_| noted, &|_| goes);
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
    assert_eq!(own.back(&earlier), Room::Free);
    own.add_again();
    assert_eq!(own.give_back(&earlier), GivenBack::Whole);
    assert_eq!(own.changes(), before);
}

/// Atlas ends after the folder took its other name and before it is compared, or another program takes the
/// place at once: what was written since the hold is nowhere else.
#[test]
fn a_folder_that_was_not_compared_gets_its_name_back() {
    let own = worktree("hold-half");
    let held = own.holds();
    let at = own.folder.clone();
    let removed = remove_folder(&a_turn(), &own.repo.work, &own.folder, &held, &|moved| {
        fs::write(moved.join("late.md"), "written after the hold\n").unwrap();
        fs::create_dir_all(at.join("cache")).is_ok()
    });
    assert!(matches!(removed, Removed::Left(_)), "{removed:?}");
    assert_eq!(own.back(&held), Room::No, "something stands there");
    fs::remove_dir_all(&own.folder).unwrap();
    assert_eq!(own.back(&held), Room::Back);
    let late = own.text("late.md");
    assert_eq!(late.as_deref(), Some("written after the hold\n"));
    let before = own.changes();
    assert_eq!(own.beside(), ["첫 일"]);
    assert_eq!(own.give_back(&held), GivenBack::Whole);
    assert_eq!(own.changes(), before);
}

/// The hook of the repository may write into a new worktree what the person had there.
#[test]
fn files_a_hook_made_in_the_new_folder_give_way() {
    let own = worktree("hold-hook");
    let before = own.changes();
    let held = own.tidied();
    own.add_again();
    own.write("dist/out.js", "made by the hook\n");
    own.write("dist/more.js", "made by the hook\n");
    let changes = held.changes.as_deref().unwrap();
    let given = |into| give_back(&a_turn(), &own.folder, &held.name, changes, into);
    assert_eq!(given(Into::Standing), GivenBack::StillHeld);
    assert_eq!(
        own.text("dist/out.js").as_deref(),
        Some("made by the hook\n")
    );
    assert_eq!(given(Into::New), GivenBack::Whole);
    assert_eq!(own.changes(), before);
    assert!(own.text("dist/more.js").is_some());
}

/// A hook wrote the ignored file again and linked a folder, and a person went on in one of the files
/// before they pressed again.
#[test]
fn a_folder_left_half_made_takes_the_files_and_loses_none() {
    let own = worktree("hold-half-made");
    let shared = own.repo.dir.join("shared");
    fs::create_dir_all(&shared).unwrap();
    let link = || std::os::unix::fs::symlink(&shared, own.folder.join("venv")).unwrap();
    link();
    let before = own.changes();
    let held = own.tidied();
    own.add_again();
    link();
    own.write("dist/out.js", "written since\n");
    let changes = held.changes.as_deref().unwrap();
    let given = |into| give_back(&a_turn(), &own.folder, &held.name, changes, into);
    assert_eq!(given(Into::Standing), GivenBack::StillHeld);
    assert_eq!(given(Into::HalfMade), GivenBack::Whole);
    assert_eq!(own.changes(), before);
    assert!(own.folder.join("venv").is_symlink());
    let beside = format!("dist/out.js.before-{}", &changes[..12]);
    assert_eq!(own.text(&beside).as_deref(), Some("written since\n"));
}

#[test]
fn a_link_the_hook_makes_where_a_file_was_gives_way_in_a_new_folder() {
    let own = worktree("hold-hook-link");
    let shared = own.repo.dir.join("shared");
    fs::create_dir_all(&shared).unwrap();
    fs::write(shared.join("out.js"), "of all worktrees\n").unwrap();
    let before = own.changes();
    let held = own.tidied();
    own.add_again();
    std::os::unix::fs::symlink(&shared, own.folder.join("dist")).unwrap();
    let changes = held.changes.as_deref().unwrap();
    let given = give_back(&a_turn(), &own.folder, &held.name, changes, Into::New);
    assert_eq!(given, GivenBack::Whole);
    assert_eq!(own.changes(), before);
    let kept = fs::read_to_string(shared.join("out.js")).unwrap();
    assert_eq!(
        kept, "of all worktrees\n",
        "nothing is changed through a link"
    );
}

#[test]
fn an_ignored_file_is_held_however_its_name_is_spelled() {
    let own = worktree("hold-spelled");
    let info = own.repo.work.join(".git/info");
    fs::create_dir_all(&info).unwrap();
    fs::write(info.join("exclude"), "*.log\n").unwrap();
    own.write("\u{1112}\u{1161}\u{11ab}.log", "x\n");
    let listed = own.git(&["status", "--porcelain", "--ignored", "-z"]);
    let name = listed.split('\0').find(|it| it.ends_with(".log")).unwrap();
    let mut seen = own.seen();
    seen.ignored.push(name[3..].to_string());
    let held = Held::make(&a_turn(), &own.folder, &seen, WHOSE).unwrap();
    assert!(held.is_all_of(&own.folder));
    seen.ignored.push("never there.log".into());
    let refused = Held::make(&a_turn(), &own.folder, &seen, WHOSE);
    assert!(refused.is_err(), "{refused:?}");
}

#[test]
fn a_program_that_lost_its_mode_is_not_all_there() {
    use std::os::unix::fs::PermissionsExt;
    let own = worktree("hold-mode");
    let script = own.folder.join("run.sh");
    own.write("run.sh", "#!/bin/sh\n");
    fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
    let held = own.holds();
    assert_eq!(own.give_back(&held), GivenBack::Whole);
    fs::set_permissions(&script, fs::Permissions::from_mode(0o644)).unwrap();
    assert_eq!(own.give_back(&held), GivenBack::StillHeld);
}

/// A tracked edit is in the way as well, which no room is made for.
#[test]
fn what_cannot_come_back_moves_nothing() {
    let own = worktree("hold-undone");
    let held = own.tidied();
    own.add_again();
    own.write("dist/out.js", "written since\n");
    own.write("b.md", "edited since\n");
    own.write(NOTE, "another note\n");
    let (before, status) = (
        own.changes(),
        own.git(&["status", "--porcelain", "--ignored"]),
    );
    let changes = held.changes.as_deref().unwrap();
    for into in [Into::HalfMade, Into::New, Into::HalfMade] {
        let given = give_back(&a_turn(), &own.folder, &held.name, changes, into);
        assert_eq!(given, GivenBack::StillHeld);
        assert_eq!(own.changes(), before);
        let now = own.git(&["status", "--porcelain", "--ignored"]);
        assert_eq!(now, status, "nothing is left beside");
    }
}
