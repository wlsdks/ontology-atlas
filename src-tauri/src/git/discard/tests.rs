use std::cell::Cell;
use std::fs;
use std::path::Path;
use std::time::SystemTime;

use serde_json::{Value, json};

use super::case::{Open, Reason, Refusal};
use super::*;
use crate::app_shell::trash::Trash;
use crate::app_shell::trash::stand_in::{StandIn, install};
use crate::git::PageIndexes;
use crate::git::held_text::{Act, Aside, MOST_HELD, Standing, Taking};
use crate::git::repository_changes::repository_changes;
use crate::git::repository_files::test_support::{Planted, numbered};
use crate::git::test_support::presses::{
    a_turn, git_discard, git_discard_ask, git_held_texts, git_put_back,
};

mod at_once;
#[cfg(target_os = "macos")]
mod recorded;
mod refusals;
mod spellings;
mod unfinished;

/// Everything that a press may not change, but what it says it does.
#[derive(Debug, PartialEq, Eq)]
struct World {
    /// Every file by name, with its bytes, its kind and its time.
    disk: Vec<(String, Vec<u8>, SystemTime)>,
    index: String,
}

fn repository(files: &[(&str, &str)]) -> Planted {
    let planted = Planted::new("discard", files);
    install(StandIn::Folder(planted.beside("trash")));
    planted
}

fn files_in(folder: &Path, from: &str, found: &mut Vec<(String, Vec<u8>, SystemTime)>) {
    for entry in fs::read_dir(folder).unwrap().flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name == ".git" {
            continue;
        }
        let path = format!("{from}{name}");
        let about = entry.metadata().unwrap();
        if about.is_dir() {
            files_in(&entry.path(), &format!("{path}/"), found);
            continue;
        }
        let bytes = if about.is_symlink() {
            let to = fs::read_link(entry.path()).unwrap();
            to.to_string_lossy().into_owned().into_bytes()
        } else {
            fs::read(entry.path()).unwrap()
        };
        found.push((path, bytes, about.modified().unwrap()));
    }
}

impl Planted {
    /// Out of the repository.
    fn beside(&self, name: &str) -> PathBuf {
        self.work.parent().unwrap().join(name)
    }

    fn world(&self) -> World {
        let mut disk = Vec::new();
        files_in(&self.work, "", &mut disk);
        disk.sort();
        World {
            disk,
            index: self.git(&["ls-files", "-s", "-t"]),
        }
    }

    fn text(&self, path: &str) -> String {
        fs::read_to_string(self.work.join(path)).unwrap()
    }

    fn exists(&self, path: &str) -> bool {
        fs::symlink_metadata(self.work.join(path)).is_ok()
    }

    /// Without the first space, which `git` here cuts off.
    fn git_status(&self) -> String {
        self.git(&["status", "--porcelain"])
    }

    /// In the Trash of this test.
    fn trashed(&self, name: &str) -> String {
        fs::read_to_string(self.beside("trash").join(name)).unwrap()
    }

    fn offered_row(&self, path: &str) -> Value {
        let changes = repository_changes(&self.vault(), &PageIndexes::default()).unwrap();
        let changes = serde_json::to_value(changes).unwrap();
        let rows = changes["rows"].as_array().unwrap();
        let row = rows.iter().find(|row| row["path"] == path);
        row.unwrap_or_else(|| panic!("no row {path} in {changes}"))
            .clone()
    }

    fn asked(&self, path: &str) -> Asked {
        let row = self.offered_row(path);
        Asked {
            path: path.into(),
            old_path: row["oldPath"].as_str().map(str::to_string),
            stamp: row["stamp"].as_str().unwrap().into(),
        }
    }

    fn question(&self, path: &str) -> GitDiscardQuestion {
        let asked = self.asked(path);
        git_discard_ask(self.vault(), asked.path, asked.old_path, asked.stamp)
            .unwrap()
            .unwrap()
    }

    /// The press after the question, as the page sends it.
    fn press_discard(&self, path: &str) -> Result<GitDiscardAnswer, String> {
        let GitDiscardQuestion::Asks { held, instead, .. } = self.question(path) else {
            panic!("{path} is not asked about: {:?}", self.question(path));
        };
        let asked = self.asked(path);
        git_discard(
            self.vault(),
            asked.path,
            asked.old_path,
            asked.stamp,
            held,
            instead,
        )
        .map(Option::unwrap)
    }

    /// The press that is only held; answers the number for Put back.
    fn discarded(&self, path: &str) -> u32 {
        match self.press_discard(path).unwrap() {
            GitDiscardAnswer::Done {
                put_back: Some(number),
                trashed: None,
                still_staged,
            } if still_staged.is_empty() => number,
            other => panic!("{path}: {other:?}"),
        }
    }

    fn put_back(&self, number: u32) -> Value {
        json!(git_put_back(self.vault(), number).unwrap())
    }

    fn open(&self, path: &str) -> Open {
        match Case::read(&self.work, &self.asked(path), true).unwrap() {
            Case::Open(open) => *open,
            Case::Changed => panic!("changed"),
            Case::Refused(why) => panic!("{why:?}"),
        }
    }
}

fn asks(goes: Goes, changes: Option<usize>, held: bool) -> GitDiscardQuestion {
    GitDiscardQuestion::Asks {
        goes,
        changes,
        held,
        instead: None,
    }
}

#[test]
fn a_changed_file_goes_back_to_the_last_commit_and_its_text_can_be_put_back() {
    let committed = numbered(30);
    let planted = repository(&[("src/a.txt", &committed), ("b.txt", "one\n")]);
    planted.write("b.txt", "two\n");
    let mine = committed
        .replace("line 3\n", "line three\n")
        .replace("line 25\n", "");
    planted.write("src/a.txt", &mine);
    let question = planted.question("src/a.txt");
    assert_eq!(question, asks(Goes::LastCommit, Some(2), true));
    let number = planted.discarded("src/a.txt");
    assert_eq!(planted.text("src/a.txt"), committed);
    assert_eq!(planted.git_status(), "M b.txt");
    assert_eq!(planted.put_back(number)["state"], "back");
    assert_eq!(planted.text("src/a.txt"), mine);
    assert_eq!(planted.git_status(), "M b.txt\n M src/a.txt");
}

#[test]
fn asking_changes_nothing() {
    let planted = repository(&[("a.txt", "one\n"), ("old.txt", "one\ntwo\nthree\n")]);
    planted.write("a.txt", "two\n");
    planted.write("new.txt", "new\n");
    planted.git(&["mv", "old.txt", "moved.txt"]);
    let before = planted.world();
    for path in ["a.txt", "new.txt", "moved.txt"] {
        assert!(matches!(
            planted.question(path),
            GitDiscardQuestion::Asks { .. }
        ));
    }
    assert_eq!(planted.world(), before);
}

/// Staged whole, so that the index loses nothing that is not on disk.
#[test]
fn a_file_staged_whole_leaves_the_index_with_the_last_commit() {
    let planted = repository(&[("a.txt", "one\n")]);
    planted.write("a.txt", "two\n");
    planted.git(&["add", "a.txt"]);
    let number = planted.discarded("a.txt");
    assert_eq!(planted.text("a.txt"), "one\n");
    assert_eq!(planted.git_status(), "");
    assert_eq!(planted.put_back(number)["state"], "back");
    assert_eq!(planted.text("a.txt"), "two\n");
}

#[test]
fn a_deleted_file_comes_back_and_put_back_deletes_it_again() {
    let planted = repository(&[("a.txt", "one\n"), ("b/c.txt", "two\n")]);
    planted.remove("a.txt");
    planted.git(&["rm", "-q", "b/c.txt"]);
    assert_eq!(
        planted.question("a.txt"),
        asks(Goes::LastCommit, Some(1), true)
    );
    let (unstaged, staged) = (planted.discarded("a.txt"), planted.discarded("b/c.txt"));
    assert_eq!(planted.text("a.txt"), "one\n");
    assert_eq!(planted.text("b/c.txt"), "two\n");
    assert_eq!(planted.git_status(), "");
    assert_eq!(planted.put_back(unstaged)["state"], "back");
    assert!(!planted.exists("a.txt"));
    planted.write("b/c.txt", "newer\n");
    assert_eq!(planted.put_back(staged)["state"], "changedSince");
    assert_eq!(planted.text("b/c.txt"), "newer\n");
}

#[test]
fn a_new_file_goes_to_the_trash_and_leaves_the_index() {
    let planted = repository(&[("a.txt", "one\n")]);
    for (path, act) in [("new.txt", None), ("added.txt", Some("add"))] {
        planted.write(path, "mine\n");
        if let Some(act) = act {
            planted.git(&[act, path]);
        }
        assert_eq!(planted.question(path), asks(Goes::Trash, None, false));
        let answer = planted.press_discard(path).unwrap();
        let GitDiscardAnswer::Done {
            put_back: None,
            trashed: Some(number),
            still_staged,
        } = answer
        else {
            panic!("{answer:?}");
        };
        assert!(still_staged.is_empty());
        assert_eq!(
            trashed_place(number),
            Some(planted.beside("trash").join(path))
        );
        assert_eq!(planted.trashed(path), "mine\n");
        assert!(!planted.exists(path));
        assert_eq!(planted.git_status(), "");
    }
}

/// It is moved and not copied, whatever its name.
#[test]
fn a_new_secret_file_goes_to_the_trash_and_the_question_tells_nothing_of_it() {
    let planted = repository(&[("a.txt", "one\n")]);
    planted.write(".env", "TOKEN=hunter2\n");
    assert_eq!(planted.question(".env"), asks(Goes::Trash, None, false));
    planted.press_discard(".env").unwrap();
    assert_eq!(planted.trashed(".env"), "TOKEN=hunter2\n");
}

#[test]
fn a_new_file_before_the_first_commit_goes_to_the_trash() {
    let planted = Planted::unborn("discard-unborn");
    install(StandIn::Folder(planted.beside("trash")));
    planted.write("a.txt", "mine\n");
    planted.git(&["add", "a.txt"]);
    planted.press_discard("a.txt").unwrap();
    assert_eq!(planted.trashed("a.txt"), "mine\n");
    assert_eq!(planted.git_status(), "");
}

#[test]
fn a_renamed_file_goes_to_the_trash_and_its_old_name_comes_back() {
    let committed = numbered(12);
    for is_edited in [false, true] {
        let planted = repository(&[("old.txt", &committed)]);
        planted.git(&["mv", "old.txt", "new.txt"]);
        let mut mine = committed.clone();
        if is_edited {
            mine = mine.replace("line 3\n", "line three\n");
            planted.write("new.txt", &mine);
        }
        let changes = is_edited.then_some(1);
        assert_eq!(
            planted.question("new.txt"),
            asks(Goes::Both, changes, false)
        );
        let answer = planted.press_discard("new.txt").unwrap();
        assert!(
            matches!(answer, GitDiscardAnswer::Done { put_back: None, trashed: Some(_), ref still_staged } if still_staged.is_empty())
        );
        assert_eq!(planted.text("old.txt"), committed);
        assert_eq!(planted.trashed("new.txt"), mine);
        assert_eq!(planted.git_status(), "");
    }
}

#[cfg(unix)]
#[test]
fn a_link_and_a_mode_go_back_and_come_back() {
    use std::os::unix::fs::{PermissionsExt, symlink};
    let planted = repository(&[("run.sh", "one\n"), ("real.txt", "kept\n")]);
    symlink("real.txt", planted.work.join("link")).unwrap();
    planted.commit_all("a link");
    fs::remove_file(planted.work.join("link")).unwrap();
    symlink("run.sh", planted.work.join("link")).unwrap();
    let script = planted.work.join("run.sh");
    fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
    let runs = |script: &Path| fs::metadata(script).unwrap().permissions().mode() & 0o100 != 0;
    assert_eq!(
        planted.question("run.sh"),
        asks(Goes::LastCommit, None, true)
    );
    let (mode, link) = (planted.discarded("run.sh"), planted.discarded("link"));
    assert!(!runs(&script));
    let end = || fs::read_link(planted.work.join("link")).unwrap();
    assert_eq!(end(), Path::new("real.txt"));
    assert_eq!(planted.git_status(), "");
    assert_eq!(planted.put_back(mode)["state"], "back");
    assert_eq!(planted.put_back(link)["state"], "back");
    assert!(runs(&script));
    assert_eq!(end(), Path::new("run.sh"));
    assert_eq!(planted.text("real.txt"), "kept\n");
}

/// Git writes other line ends than the commit has, and that is what the press leaves.
#[test]
fn a_file_that_git_writes_with_other_line_ends_can_still_be_put_back() {
    let planted = repository(&[
        (".gitattributes", "*.txt text eol=crlf\n"),
        ("a.txt", "one\n"),
    ]);
    planted.write("a.txt", "two\r\n");
    let number = planted.discarded("a.txt");
    assert_eq!(planted.text("a.txt"), "one\r\n");
    assert_eq!(planted.put_back(number)["state"], "back");
    assert_eq!(planted.text("a.txt"), "two\r\n");
}

#[test]
fn putting_a_staged_text_back_says_that_it_is_unstaged() {
    let planted = repository(&[("a.txt", "one\n")]);
    planted.write("a.txt", "mine\n");
    planted.git(&["add", "a.txt"]);
    let number = planted.discarded("a.txt");
    let back = json!({ "state": "back", "unstaged": true });
    assert_eq!(planted.put_back(number), back);
    assert_eq!(planted.text("a.txt"), "mine\n");
}

#[test]
fn a_binary_file_is_not_counted_and_comes_back_byte_for_byte() {
    let planted = Planted::unborn("discard-binary");
    planted.write("a.bin", b"\0one\xff");
    planted.commit_all("binary");
    planted.write("a.bin", b"\0two\xfe\r\n");
    assert_eq!(
        planted.question("a.bin"),
        asks(Goes::LastCommit, None, true)
    );
    let number = planted.discarded("a.bin");
    assert_eq!(fs::read(planted.work.join("a.bin")).unwrap(), b"\0one\xff");
    assert_eq!(planted.put_back(number)["state"], "back");
    assert_eq!(
        fs::read(planted.work.join("a.bin")).unwrap(),
        b"\0two\xfe\r\n"
    );
}

/// Discarded and then changed again: the held text is never shown, and the newer file stands until
/// somebody moves it away.
#[test]
fn a_secret_file_is_held_and_never_copied_or_counted() {
    let planted = repository(&[(".env", "TOKEN=\n")]);
    planted.write(".env", "TOKEN=hunter2\n");
    assert_eq!(planted.question(".env"), asks(Goes::LastCommit, None, true));
    let number = planted.discarded(".env");
    planted.write(".env", "TOKEN=newer\n");
    let refused = planted.put_back(number);
    let expected =
        json!({ "state": "changedSince", "paths": [".env"], "withheld": true, "canCopy": false });
    assert_eq!(refused, expected);
    assert_eq!(planted.text(".env"), "TOKEN=newer\n");
    fs::rename(planted.work.join(".env"), planted.beside("moved")).unwrap();
    assert_eq!(planted.put_back(number)["state"], "back");
    assert_eq!(planted.text(".env"), "TOKEN=hunter2\n");
}

#[test]
fn two_files_of_one_name_come_back_each_to_its_own_folder() {
    let planted = repository(&[("a/n.md", "one\n"), ("b/n.md", "two\n")]);
    planted.write("a/n.md", "mine a\n");
    planted.write("b/n.md", "mine b\n");
    let (a, b) = (planted.discarded("a/n.md"), planted.discarded("b/n.md"));
    assert_eq!(planted.put_back(b)["state"], "back");
    assert_eq!(planted.text("a/n.md"), "one\n");
    assert_eq!(planted.text("b/n.md"), "mine b\n");
    assert_eq!(planted.put_back(a)["state"], "back");
    assert_eq!(planted.text("a/n.md"), "mine a\n");
}

/// More than the store takes at all, so it is what a full store does.
fn too_much(planted: &Planted, path: &str) -> String {
    let text = format!("{}\n", "x".repeat(MOST_HELD));
    planted.write(path, &text);
    text
}

#[test]
fn a_text_there_is_no_room_for_goes_to_the_trash_first() {
    let planted = repository(&[("a.txt", "one\n")]);
    let mine = too_much(&planted, "a.txt");
    let GitDiscardQuestion::Asks { held, instead, .. } = planted.question("a.txt") else {
        panic!("it is asked");
    };
    assert_eq!((held, instead), (false, Some(Instead::Trash)));
    let answer = planted.press_discard("a.txt").unwrap();
    assert!(matches!(
        answer,
        GitDiscardAnswer::Done {
            put_back: None,
            trashed: Some(_),
            ..
        }
    ));
    assert_eq!(planted.trashed("a.txt"), mine);
    assert_eq!(planted.text("a.txt"), "one\n");
    assert_eq!(planted.git_status(), "");
}

/// Long enough to be known again under another name.
const OLD: &str = "one\ntwo\nthree\nfour\n";

/// The file is gone from its place, so nothing else would be true.
#[test]
fn a_trash_that_does_not_tell_the_place_is_done_without_it() {
    let planted = repository(&[("a.txt", "one\n"), ("old.txt", OLD)]);
    install(StandIn::Silent(planted.beside("trash")));
    let done = Ok(GitDiscardAnswer::Done {
        put_back: None,
        trashed: None,
        still_staged: Vec::new(),
    });
    planted.write("new.txt", "new\n");
    planted.git(&["mv", "old.txt", "moved.txt"]);
    let large = too_much(&planted, "a.txt");
    for path in ["new.txt", "moved.txt", "a.txt"] {
        assert_eq!(planted.press_discard(path), done, "{path}");
    }
    assert_eq!(planted.git_status(), "");
    assert_eq!(planted.trashed("new.txt"), "new\n");
    assert_eq!(planted.trashed("moved.txt"), OLD);
    assert_eq!(planted.trashed("a.txt"), large);
}

#[test]
fn a_store_that_filled_up_since_the_question_changes_nothing() {
    let planted = repository(&[("a.txt", "one\n"), ("b.txt", "one\n")]);
    planted.write("a.txt", "mine\n");
    let asked = planted.asked("a.txt");
    let mut filling = Taking::begin(Act::Abort, &planted.work);
    let large = too_much(&planted, "b.txt");
    planted.write("b.txt", &large[2..]);
    while let Some(was) = Standing::read(&planted.work, "b.txt")
        && filling.hold("b.txt", was, false)
    {}
    let before = planted.world();
    let answer = git_discard(planted.vault(), asked.path, None, asked.stamp, true, None);
    assert_eq!(answer, Ok(Some(GitDiscardAnswer::Changed)));
    assert_eq!(planted.world(), before);
}

/// Nothing keeps it, and the question says so by both fields.
#[test]
fn a_secret_file_there_is_no_room_for_is_never_copied_to_the_trash() {
    let planted = repository(&[(".env", "TOKEN=\n")]);
    too_much(&planted, ".env");
    assert_eq!(
        planted.question(".env"),
        asks(Goes::LastCommit, None, false)
    );
    let done = GitDiscardAnswer::Done {
        put_back: None,
        trashed: None,
        still_staged: Vec::new(),
    };
    assert_eq!(planted.press_discard(".env"), Ok(done));
    assert_eq!(planted.text(".env"), "TOKEN=\n");
    assert!(!planted.beside("trash").exists());
}

#[test]
fn a_trash_that_refuses_changes_nothing() {
    let planted = repository(&[("old.txt", &numbered(9)), ("large.txt", "one\n")]);
    planted.write("new.txt", "new\n");
    planted.write("added.txt", "added\n");
    planted.git(&["add", "added.txt"]);
    planted.git(&["mv", "old.txt", "moved.txt"]);
    too_much(&planted, "large.txt");
    install(StandIn::Refuses);
    let before = planted.world();
    for path in ["new.txt", "added.txt", "moved.txt", "large.txt"] {
        let refused = GitDiscardAnswer::TrashFailed {
            reason: "the Trash refuses".into(),
        };
        assert_eq!(planted.press_discard(path), Ok(refused), "{path}");
        assert_eq!(planted.world(), before, "{path}");
    }
}

#[test]
fn a_system_without_a_trash_keeps_new_files_and_says_what_cannot_be_recovered() {
    let planted = repository(&[("old.txt", &numbered(9)), ("large.txt", "one\n")]);
    planted.write("new.txt", "new\n");
    planted.git(&["mv", "old.txt", "moved.txt"]);
    too_much(&planted, "large.txt");
    install(StandIn::Missing);
    let before = planted.world();
    for path in ["new.txt", "moved.txt"] {
        assert_eq!(
            planted.press_discard(path),
            Ok(GitDiscardAnswer::Unsupported)
        );
        assert_eq!(planted.world(), before, "{path}");
    }
    let GitDiscardQuestion::Asks { held, instead, .. } = planted.question("large.txt") else {
        panic!("it is asked");
    };
    assert_eq!((held, instead), (false, None));
}

#[test]
fn a_file_that_is_not_what_the_page_shows_is_left_alone() {
    let planted = repository(&[("a.txt", "one\n"), ("old.txt", &numbered(9))]);
    planted.write("a.txt", "mine\n");
    planted.git(&["mv", "old.txt", "moved.txt"]);
    let asked = planted.asked("a.txt");
    let moved = planted.asked("moved.txt");
    planted.write("a.txt", "newer\n");
    let before = planted.world();
    let press = |path: &str, old: Option<String>, stamp: String, held, instead| {
        git_discard(planted.vault(), path.into(), old, stamp, held, instead)
            .unwrap()
            .unwrap()
    };
    let stamp = planted.asked("a.txt").stamp;
    for answer in [
        press("a.txt", None, asked.stamp.clone(), true, None),
        press("a.txt", None, stamp.clone(), false, None),
        press("a.txt", None, stamp.clone(), true, Some(Instead::Trash)),
        press("a.txt", Some("old.txt".into()), stamp, true, None),
        press("moved.txt", None, moved.stamp, false, None),
        press("nowhere.txt", None, asked.stamp.clone(), true, None),
    ] {
        assert_eq!(answer, GitDiscardAnswer::Changed);
    }
    assert_eq!(planted.world(), before);
    let question = git_discard_ask(planted.vault(), "a.txt".into(), None, asked.stamp);
    assert_eq!(question, Ok(Some(GitDiscardQuestion::Changed)));
}

#[test]
fn a_second_press_does_nothing() {
    let planted = repository(&[("a.txt", "one\n")]);
    planted.write("a.txt", "mine\n");
    let asked = planted.asked("a.txt");
    planted.discarded("a.txt");
    let again = git_discard(planted.vault(), asked.path, None, asked.stamp, true, None);
    assert_eq!(again, Ok(Some(GitDiscardAnswer::Changed)));
}

/// Written between the check and the act, which no stamp before the act can see.
#[test]
fn a_text_written_while_the_act_starts_is_not_lost() {
    let planted = repository(&[("a.txt", "one\n"), ("gone.txt", "one\n")]);
    planted.write("a.txt", "mine\n");
    planted.remove("gone.txt");
    let (changed, gone) = (planted.open("a.txt"), planted.open("gone.txt"));
    planted.write("a.txt", "newer\n");
    planted.write("gone.txt", "newer\n");
    let before = planted.world();
    for open in [changed, gone] {
        let answer = act::discard(&a_turn(), &planted.work, open, &StandIn::Refuses);
        assert_eq!(answer, Ok(GitDiscardAnswer::Changed));
        assert_eq!(planted.world(), before);
    }
}

/// The last commit's text is lost from the repository, so Git fails when the file is out already.
#[test]
fn a_git_that_fails_leaves_the_file_the_index_and_the_store_as_they_were() {
    for is_staged in [false, true] {
        let planted = repository(&[("a.txt", "one\n"), ("large.txt", "two\n")]);
        planted.write("a.txt", "mine\n");
        let large = too_much(&planted, "large.txt");
        if is_staged {
            planted.git(&["add", "a.txt", "large.txt"]);
        }
        let opened = [planted.open("a.txt"), planted.open("large.txt")];
        for path in ["a.txt", "large.txt"] {
            let id = planted.git(&["rev-parse", &format!("HEAD:{path}")]);
            let id = id.trim();
            let object = planted.work.join(".git/objects").join(&id[..2]);
            let object = object.join(&id[2..]);
            fs::rename(&object, planted.beside(&format!("object-{path}"))).unwrap();
        }
        let before = planted.world();
        let trash = StandIn::Folder(planted.beside("trash"));
        for open in opened {
            let failed = act::discard(&a_turn(), &planted.work, open, &trash).unwrap_err();
            assert!(failed.contains("git-discard-failed"), "{failed}");
            assert_eq!(planted.world(), before);
        }
        assert_eq!(planted.text("large.txt"), large);
        let held = git_held_texts(planted.vault()).unwrap().unwrap();
        assert!(held.is_empty());
    }
}

#[test]
fn a_lock_that_stands_is_named_and_left_and_nothing_changes() {
    let planted = repository(&[("a.txt", "one\n")]);
    planted.write("a.txt", "mine\n");
    planted.write("new.txt", "new\n");
    planted.write(".git/index.lock", "");
    let before = planted.world();
    for path in ["a.txt", "new.txt"] {
        let answer = planted.press_discard(path).unwrap();
        let GitDiscardAnswer::Locked { file } = answer else {
            panic!("{answer:?}");
        };
        assert!(file.ends_with("index.lock"), "{file}");
        assert_eq!(planted.world(), before);
    }
    assert!(planted.exists(".git/index.lock"));
}

/// Another Git takes the index at the moment the file is in the Trash already.
struct LocksTheIndex<'a> {
    planted: &'a Planted,
    trash: StandIn,
    taken: Cell<u32>,
}

impl Trash for LocksTheIndex<'_> {
    fn is_here(&self) -> bool {
        true
    }

    fn take(&self, file: &Path) -> Result<Option<PathBuf>, String> {
        self.planted.write(".git/index.lock", "");
        self.taken.set(self.taken.get() + 1);
        self.trash.take(file)
    }
}

#[test]
fn an_index_that_is_locked_once_the_file_is_gone_is_told() {
    let planted = repository(&[("a.txt", "one\n")]);
    planted.write("new.txt", "new\n");
    planted.git(&["add", "new.txt"]);
    let trash = LocksTheIndex {
        planted: &planted,
        trash: StandIn::Folder(planted.beside("trash")),
        taken: Cell::new(0),
    };
    let open = planted.open("new.txt");
    let answer = act::discard(&a_turn(), &planted.work, open, &trash).unwrap();
    assert!(
        matches!(answer, GitDiscardAnswer::Done { trashed: Some(_), still_staged, .. } if still_staged == ["new.txt"])
    );
    assert_eq!(trash.taken.get(), 1);
    assert_eq!(planted.trashed("new.txt"), "new\n");
    assert!(planted.exists(".git/index.lock"));
}

/// Git cannot write the last commit's version any more, and only a Trash that told the place gives
/// the file back.
#[test]
fn a_file_that_the_trash_keeps_is_said_to_be_there() {
    for is_told in [true, false] {
        let planted = repository(&[("a.txt", "one\n")]);
        let mine = too_much(&planted, "a.txt");
        planted.git(&["add", "a.txt"]);
        let folder = planted.beside("trash");
        let trash = LocksTheIndex {
            planted: &planted,
            trash: if is_told {
                StandIn::Folder(folder)
            } else {
                StandIn::Silent(folder)
            },
            taken: Cell::new(0),
        };
        let open = planted.open("a.txt");
        let error = act::discard(&a_turn(), &planted.work, open, &trash).unwrap_err();
        if is_told {
            assert_ne!(error, "git-discard-in-trash: a.txt");
            assert_eq!(planted.text("a.txt"), mine);
        } else {
            assert_eq!(error, "git-discard-in-trash: a.txt");
            assert_eq!(planted.trashed("a.txt"), mine);
        }
    }
}

/// Another Git takes the index between the last commit's text on the disk and the one in the index.
#[cfg(unix)]
#[test]
fn an_index_locked_half_way_leaves_nothing_of_the_last_commit() {
    let planted = repository(&[("a.txt", "one\n")]);
    let mine = too_much(&planted, "a.txt");
    planted.git(&["add", "a.txt"]);
    let programs = planted.beside("programs");
    fs::create_dir_all(&programs).unwrap();
    crate::test_program::write_stand_in(
        &programs.join("git"),
        &format!(
            "PATH='{}'; export PATH\ncase \" $* \" in *' cat-file --filters '*) git \"$@\"; code=$?; \
             : > '{}'; exit $code;; esac\nexec git \"$@\"",
            std::env::var("PATH").unwrap(),
            planted.work.join(".git/index.lock").display(),
        ),
    );
    let trash = StandIn::Folder(planted.beside("trash"));
    let open = planted.open("a.txt");
    let _other = crate::test_git::stand_in::install(&programs, std::time::Duration::from_secs(60));
    let error = act::discard(&a_turn(), &planted.work, open, &trash).unwrap_err();
    assert_ne!(error, "git-discard-in-trash: a.txt");
    assert_eq!(planted.text("a.txt"), mine, "the file is back at its place");
}

#[test]
fn a_file_that_is_no_longer_in_the_trash_is_an_error() {
    let planted = repository(&[("a.txt", "one\n")]);
    let failed = git_show_trashed(planted.vault(), u32::MAX).unwrap_err();
    assert!(failed.contains("reveal-failed"), "{failed}");
}

#[test]
fn outside_a_repository_there_is_nothing_to_discard() {
    let folder = crate::test_folder::TestFolder::plain("discard-outside");
    let vault = folder.to_string_lossy().into_owned();
    let stamp = String::from("any");
    let question = git_discard_ask(vault.clone(), "a.txt".into(), None, stamp.clone());
    assert_eq!(question, Ok(None));
    let answer = git_discard(vault, "a.txt".into(), None, stamp, true, None);
    assert_eq!(answer, Ok(None));
}

/// Git on a Mac composes the letters of a name it is given, and finds no such name then.
#[cfg(target_os = "macos")]
#[test]
fn a_name_committed_with_its_letters_apart_goes_back_to_the_last_commit() {
    let apart = "\u{110c}\u{1175}\u{1103}\u{1169}.txt";
    let planted = Planted::unborn("discard-letters-apart");
    install(StandIn::Folder(planted.beside("trash")));
    planted.git(&["config", "core.precomposeUnicode", "false"]);
    planted.write(apart, "one\n");
    planted.commit_all("first");
    planted.git(&["config", "core.precomposeUnicode", "true"]);
    for is_staged in [false, true] {
        planted.write(apart, "two\n");
        if is_staged {
            planted.git(&["-c", "core.precomposeUnicode=false", "add", "--", apart]);
        }
        planted.discarded(apart);
        assert_eq!(planted.text(apart), "one\n");
        assert_eq!(planted.git(&["diff", "--name-only", "HEAD"]), "");
    }
}
