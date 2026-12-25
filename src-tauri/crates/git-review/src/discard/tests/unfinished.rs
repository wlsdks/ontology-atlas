//! Atlas ends while a file is aside, and what the next run finds.

use std::process::Command;

use super::*;
use crate::discard::last_commit::write;
use crate::held_text::{Act, git_held_text};
use crate::repository_files::test_support::start;
use crate::test_support::presses::git_held_texts;
use confined_files::verbatim::canonicalize;

const PLANTED: &str = "ATLAS_TEST_ENDS_IN";

/// What another process of these tests does until it ends in the middle; nothing in an ordinary run.
#[test]
fn ends_in_the_middle() {
    let Ok(asked) = std::env::var(PLANTED) else {
        return;
    };
    let mut asked = asked.split('|');
    let (work, path) = (PathBuf::from(asked.next().unwrap()), asked.next().unwrap());
    let when = asked.next().unwrap();
    let (act, source) = match when {
        "restored" => (Act::Restore, "HEAD~1"),
        _ => (Act::Discard, "HEAD"),
    };
    let aside = Aside::take(&a_turn(), &work, path, act).unwrap();
    if when != "aside" {
        write(&a_turn(), &work, source, path, Some(&aside)).unwrap();
    }
    // Drops nothing, as a process that is killed.
    std::process::exit(0);
}

fn atlas_ends(planted: &Planted, path: &str, when: &str) {
    ends_with_a_file_aside(&planted.work, path, when);
    let aside = asides(planted);
    assert_eq!(aside.len(), 1, "it ended with the file aside");
}

fn ends_with_a_file_aside(work: &Path, path: &str, when: &str) {
    // Without the name of the crate, as the test program lists it.
    let (_, module) = module_path!().split_once("::").unwrap();
    let test = format!("{module}::ends_in_the_middle");
    let mut run = Command::new(std::env::current_exe().unwrap());
    run.args([test.as_str(), "--exact", "--nocapture"]);
    run.env(PLANTED, format!("{}|{path}|{when}", work.display()));
    assert!(run.output().unwrap().status.success());
}

/// The folders of files aside.
fn asides(planted: &Planted) -> Vec<PathBuf> {
    asides_in(&planted.work.join(".git"))
}

fn asides_in(git_dir: &Path) -> Vec<PathBuf> {
    let entries = fs::read_dir(git_dir).unwrap().flatten();
    entries
        .filter(|entry| entry.file_name().to_string_lossy().starts_with("atlas-"))
        .map(|entry| entry.path())
        .collect()
}

#[test]
fn a_file_that_was_aside_when_atlas_ended_is_in_its_place_at_the_next_question() {
    let planted = repository(&[("src/deep/a.txt", "one\n"), ("b.txt", "one\n")]);
    planted.write("src/deep/a.txt", "mine\n");
    planted.write("b.txt", "two\n");
    let before = planted.world();
    let held = || {
        git_held_texts(planted.vault()).unwrap();
    };
    let ask = || {
        planted.question("b.txt");
    };
    let next: [&dyn Fn(); 2] = [&held, &ask];
    for read in next {
        atlas_ends(&planted, "src/deep/a.txt", "aside");
        let kept = asides(&planted)[0].join("file/src/deep/a.txt");
        assert_eq!(fs::read_to_string(kept).unwrap(), "mine\n");
        assert!(!planted.exists("src/deep/a.txt"));
        read();
        assert_eq!(planted.world(), before);
        assert_eq!(planted.offered_row("src/deep/a.txt")["canDiscard"], true);
    }
}

#[test]
fn a_file_that_git_had_replaced_when_atlas_ended_can_be_put_back() {
    let planted = repository(&[("a.txt", "one\n"), (".env", "TOKEN=\n")]);
    for (path, mine) in [("a.txt", "mine\n"), (".env", "TOKEN=hunter2\n")] {
        planted.write(path, mine);
        atlas_ends(&planted, path, "written");
        let listed = json!(git_held_texts(planted.vault()).unwrap());
        assert!(asides(&planted).is_empty());
        let file = &listed[0]["files"][0];
        assert_eq!(file["path"], path);
        assert_eq!(file["withheld"], path == ".env");
        let number = number_of(&file["putBack"]);
        let text = git_held_text(planted.vault(), number).unwrap();
        assert_eq!(text.as_deref(), (path == "a.txt").then_some(mine));
        assert_eq!(planted.put_back(number)["state"], "back");
        assert_eq!(planted.text(path), mine);
    }
}

/// A staged edit that a restore of the first of two commits had replaced when Atlas ended.
fn restored_when_atlas_ended() -> Planted {
    // Git would store these line ends otherwise now, so it calls what Atlas wrote a change.
    let planted = repository(&[("a.txt", "one\r\nold\n"), (".gitattributes", "")]);
    planted.write(".gitattributes", "a.txt text eol=crlf\n");
    planted.write("a.txt", "two\n");
    planted.commit_all("second");
    planted.write("a.txt", "mine\n");
    planted.git(&["add", "a.txt"]);
    atlas_ends(&planted, "a.txt", "restored");
    assert_eq!(planted.text("a.txt"), "one\r\nold\r\n");
    planted
}

#[test]
fn a_file_whose_restore_was_not_over_when_atlas_ended_can_be_put_back() {
    let planted = restored_when_atlas_ended();
    let listed = json!(git_held_texts(planted.vault()).unwrap());
    assert_eq!(listed[0]["act"], "restore");
    assert_eq!(planted.git(&["diff", "--cached", "--name-only"]), "");
    let number = number_of(&listed[0]["files"][0]["putBack"]);
    let back = json!({ "state": "back", "unstaged": true });
    assert_eq!(planted.put_back(number), back);
    assert_eq!(planted.text("a.txt"), "mine\n");
}

/// Both texts stand, and the staged one stays staged.
fn is_not_replaced(planted: &Planted, theirs: &str) {
    let staged = planted.git(&["ls-files", "--stage"]);
    let listed = json!(git_held_texts(planted.vault()).unwrap());
    let number = number_of(&listed[0]["files"][0]["putBack"]);
    assert_eq!(planted.put_back(number)["state"], "changedSince");
    assert_eq!(planted.text("a.txt"), theirs);
    let kept = git_held_text(planted.vault(), number).unwrap();
    assert_eq!(kept.as_deref(), Some("mine\n"));
    assert_eq!(planted.git(&["ls-files", "--stage"]), staged);
}

#[test]
fn a_text_written_and_staged_since_atlas_ended_is_not_taken_for_the_version() {
    let planted = restored_when_atlas_ended();
    planted.write("a.txt", "newer\n");
    planted.git(&["add", "a.txt"]);
    is_not_replaced(&planted, "newer\n");
}

/// The same after a discard, whose version is the last commit's: they committed it even.
#[test]
fn a_text_committed_since_atlas_ended_is_not_taken_for_the_last_commits() {
    let planted = repository(&[("a.txt", "one\n")]);
    planted.write("a.txt", "mine\n");
    atlas_ends(&planted, "a.txt", "written");
    planted.write("a.txt", "newer\n");
    planted.commit_all("newer");
    is_not_replaced(&planted, "newer\n");
}

/// An older Atlas left it, which did not note what it was about to write.
#[test]
fn a_file_aside_without_a_note_is_never_put_over_what_stands_there() {
    let planted = restored_when_atlas_ended();
    fs::remove_file(asides(&planted)[0].join("written")).unwrap();
    is_not_replaced(&planted, "one\r\nold\r\n");
}

fn number_of(value: &Value) -> u32 {
    u32::try_from(value.as_u64().unwrap()).unwrap()
}

/// Somebody wrote the file since, and both texts stand.
#[test]
fn a_file_written_since_atlas_ended_is_not_replaced() {
    let planted = repository(&[("a.txt", "one\n")]);
    planted.write("a.txt", "mine\n");
    atlas_ends(&planted, "a.txt", "aside");
    planted.write("a.txt", "newer\n");
    let listed = json!(git_held_texts(planted.vault()).unwrap());
    let number = number_of(&listed[0]["putBack"]);
    assert_eq!(planted.put_back(number)["state"], "changedSince");
    assert_eq!(planted.text("a.txt"), "newer\n");
    let text = git_held_text(planted.vault(), number).unwrap();
    assert_eq!(text.as_deref(), Some("mine\n"));
}

#[test]
fn a_file_there_is_no_room_for_stays_aside_whole() {
    let planted = repository(&[(".env", "TOKEN=\n")]);
    let mine = too_much(&planted, ".env");
    atlas_ends(&planted, ".env", "written");
    let listed = json!(git_held_texts(planted.vault()).unwrap());
    assert_eq!(listed, json!([]));
    let kept = asides(&planted)[0].join("file/.env");
    assert_eq!(fs::read_to_string(kept).unwrap(), mine);
}

/// Another Atlas on this computer, in the middle of its act.
#[test]
fn a_file_that_a_running_atlas_has_aside_is_not_touched() {
    let planted = repository(&[("a.txt", "one\n")]);
    let aside = Aside::take(&a_turn(), &planted.work, "a.txt", Act::Discard).unwrap();
    assert!(Aside::unfinished(&planted.work).is_empty());
    assert!(aside.top().join("a.txt").exists());
    aside.give_back().unwrap();
    assert!(asides(&planted).is_empty());
}

/// The file is in the Git folder, where no `git add` looks.
#[test]
fn another_programs_git_add_takes_nothing_of_a_file_aside() {
    let planted = repository(&[(".env", "TOKEN=\n"), ("plain.txt", "one\n")]);
    for path in [".env", "plain.txt"] {
        let aside = Aside::take(&a_turn(), &planted.work, path, Act::Discard).unwrap();
        planted.git(&["add", "--all", "--force"]);
        let names = planted.git(&["ls-files"]);
        assert!(!names.contains("atlas"), "{path}: {names}");
        assert!(!names.lines().any(|name| name == path));
        aside.give_back().unwrap();
        planted.git(&["reset", "-q"]);
    }
}

/// A linked worktree has a Git folder of its own, and what is aside for one is not the other's.
#[test]
fn a_linked_worktree_has_its_own_files_aside() {
    let planted = repository(&[("a.txt", "one\n")]);
    let linked = planted.beside("linked");
    planted.git(&["worktree", "add", "-q", linked.to_str().unwrap()]);
    let aside = Aside::take(&a_turn(), &linked, "a.txt", Act::Discard).unwrap();
    assert!(!linked.join("a.txt").exists());
    assert!(asides(&planted).is_empty());
    let records = planted.work.join(".git/worktrees/linked");
    assert!(
        canonicalize(aside.top())
            .unwrap()
            .starts_with(canonicalize(&records).unwrap())
    );
    aside.give_back().unwrap();
    assert_eq!(fs::read_to_string(linked.join("a.txt")).unwrap(), "one\n");
}

/// The files that `Aside::unfinished` hands to the folder at `place`, which go back there.
fn taken_up(place: &Path) -> Vec<String> {
    let found = Aside::unfinished(place).into_iter();
    found.map(|aside| aside.was_at().to_string()).collect()
}

/// Another folder's `.git` file names the same Git folder, which no worktree of Git does.
#[test]
fn a_file_aside_goes_back_to_the_worktree_it_was_taken_from() {
    for (label, has_words) in [
        ("holds its Git folder", true),
        ("holds its Git folder", false),
        ("linked", true),
        ("linked", false),
        // Nothing but the words tells whose the file is.
        ("beside its Git folder", true),
    ] {
        let planted = repository(&[("a.txt", "one\n")]);
        let first = planted.beside("first");
        let to = first.to_str().unwrap();
        match label {
            "linked" => planted.git(&["worktree", "add", "-q", to]),
            "beside its Git folder" => {
                let git_dir = planted.beside("git-folder");
                planted.git(&[
                    "init",
                    "-q",
                    "--separate-git-dir",
                    git_dir.to_str().unwrap(),
                ]);
                fs::rename(&planted.work, &first).unwrap();
                String::new()
            }
            _ => {
                fs::rename(&planted.work, &first).unwrap();
                String::new()
            }
        };
        let git_dir = match label {
            "linked" => planted.work.join(".git/worktrees/first"),
            "beside its Git folder" => planted.beside("git-folder"),
            _ => first.join(".git"),
        };
        let second = planted.beside("second");
        fs::create_dir(&second).unwrap();
        fs::write(
            second.join(".git"),
            format!("gitdir: {}\n", git_dir.display()),
        )
        .unwrap();

        ends_with_a_file_aside(&first, "a.txt", "aside");
        if !has_words {
            fs::write(asides_in(&git_dir)[0].join("in-use"), "").unwrap();
        }
        let label = format!("{label}, with words: {has_words}");
        assert_eq!(taken_up(&second), Vec::<String>::new(), "{label}");
        assert!(!second.join("a.txt").exists(), "{label}");
        assert_eq!(taken_up(&first), ["a.txt"], "{label}");
        let text = fs::read_to_string(first.join("a.txt")).unwrap();
        assert_eq!(text, "one\n", "{label}");
    }
}

/// Whatever stands at the old place, it is no worktree of this Git folder.
#[test]
fn a_file_aside_goes_back_after_its_folder_was_moved() {
    for old_place in ["nothing", "a folder", "another repository"] {
        let planted = repository(&[("a.txt", "one\n")]);
        atlas_ends(&planted, "a.txt", "aside");
        let moved = planted.beside("moved");
        fs::rename(&planted.work, &moved).unwrap();
        match old_place {
            "a folder" => fs::create_dir(&planted.work).unwrap(),
            "another repository" => start(&planted.work),
            _ => {}
        }
        assert_eq!(taken_up(&moved), ["a.txt"], "{old_place}");
        assert_eq!(fs::read_to_string(moved.join("a.txt")).unwrap(), "one\n");
    }
}

/// As on a disk that the Git folder is not on.
#[cfg(unix)]
#[test]
fn a_git_folder_that_takes_no_file_leaves_everything_as_it_was() {
    use std::os::unix::fs::PermissionsExt;
    let planted = repository(&[("a.txt", "one\n")]);
    planted.write("a.txt", "mine\n");
    let before = planted.world();
    let git_dir = planted.work.join(".git");
    let set = |mode| fs::set_permissions(&git_dir, fs::Permissions::from_mode(mode)).unwrap();
    set(0o555);
    let answer = planted.press_discard("a.txt");
    set(0o755);
    assert!(answer.unwrap_err().starts_with("git-discard-failed: "));
    assert_eq!(planted.world(), before);
    assert_eq!(json!(git_held_texts(planted.vault()).unwrap()), json!([]));
}

/// What a folder brings along is nobody's unfinished act.
#[cfg(unix)]
mod brought {
    use std::os::unix::fs::symlink;

    use super::*;

    const NAME: &str = "atlas-aside-discard-0123456789abcdef0123456789abcdef";

    /// Every file below `top`, by its path, with its text or where it leads.
    fn all(top: &Path) -> Vec<(PathBuf, String)> {
        let mut found = Vec::new();
        let mut folders = vec![top.to_path_buf()];
        while let Some(folder) = folders.pop() {
            for entry in fs::read_dir(folder).unwrap().flatten() {
                let kind = entry.file_type().unwrap();
                if kind.is_dir() {
                    folders.push(entry.path());
                } else if kind.is_symlink() {
                    let target = fs::read_link(entry.path()).unwrap();
                    found.push((entry.path(), target.to_string_lossy().into_owned()));
                } else {
                    let text = fs::read(entry.path()).unwrap();
                    found.push((entry.path(), String::from_utf8_lossy(&text).into_owned()));
                }
            }
        }
        found.sort();
        found
    }

    /// Lists, asks and presses, and finds the folder, its Git folder and what is beside it as before.
    #[track_caller]
    fn assert_nothing_moves(planted: &Planted, what: &str) {
        planted.write("readme.txt", "edited\n");
        planted.git(&["status"]);
        let top = planted.work.parent().unwrap();
        let before = all(top);
        let listed = json!(git_held_texts(planted.vault()).unwrap());
        assert_eq!(listed, json!([]), "{what}");
        planted.question("readme.txt");
        assert_eq!(all(top), before, "{what}");
    }

    type Plant = fn(&Path);

    /// Under `folder`, as an act would have made it but for what it holds.
    const ROWS: [(&str, Plant); 7] = [
        ("a link to files outside", |folder| {
            fs::create_dir(folder).unwrap();
            symlink("../../private", folder.join("file")).unwrap();
            symlink("../../../private", folder.join("other")).unwrap();
        }),
        ("a link to the Git folder", |folder| {
            fs::create_dir(folder).unwrap();
            let git = if folder.parent().unwrap().ends_with(".git") {
                ".."
            } else {
                "../.git"
            };
            symlink(git, folder.join("file")).unwrap();
        }),
        ("the folder is a link", |folder| {
            let real = folder.with_file_name("real");
            fs::create_dir_all(real.join("file")).unwrap();
            fs::write(real.join("in-use"), "").unwrap();
            fs::write(real.join("file/planted.txt"), "planted\n").unwrap();
            symlink("real", folder).unwrap();
        }),
        ("a link further down", |folder| {
            fs::create_dir_all(folder.join("file")).unwrap();
            fs::write(folder.join("in-use"), "").unwrap();
            symlink("../../../../private", folder.join("file/notes")).unwrap();
            fs::write(folder.join("file/second.txt"), "planted\n").unwrap();
        }),
        ("a path into a Git folder", |folder| {
            fs::create_dir_all(folder.join("file/.GIT/hooks")).unwrap();
            fs::write(folder.join("in-use"), "").unwrap();
            fs::write(folder.join("file/.GIT/hooks/pre-commit"), "planted\n").unwrap();
        }),
        ("no lock of a run", |folder| {
            fs::create_dir_all(folder.join("file")).unwrap();
            fs::write(folder.join("file/planted.txt"), "planted\n").unwrap();
        }),
        ("a lock that is a link", |folder| {
            fs::create_dir_all(folder.join("file")).unwrap();
            // Empty words in a lock are taken for this folder's own.
            symlink("../../../private/empty.txt", folder.join("in-use")).unwrap();
            fs::write(folder.join("file/planted.txt"), "planted\n").unwrap();
        }),
    ];

    fn beside_something_private() -> Planted {
        let planted = repository(&[("readme.txt", "one\n")]);
        let private = planted.beside("private");
        fs::create_dir_all(private.join("keys")).unwrap();
        fs::write(private.join("keys/id.txt"), "private\n").unwrap();
        fs::write(private.join("empty.txt"), "").unwrap();
        planted
    }

    /// All that an act leaves behind, so only the place says that no act of Atlas made it.
    #[test]
    fn a_folder_that_a_clone_brings_is_left_alone() {
        let planted = repository(&[("readme.txt", "one\n")]);
        for name in ["in-use", "file/planted.txt"] {
            planted.write(&format!("{NAME}/{name}"), "");
        }
        planted.commit_all("brings it");
        assert_nothing_moves(&planted, "in the folder itself");
        // In the Git folder it is an act's, and goes back.
        fs::rename(
            planted.work.join(NAME),
            planted.work.join(".git").join(NAME),
        )
        .unwrap();
        git_held_texts(planted.vault()).unwrap();
        assert!(planted.work.join("planted.txt").exists());
    }

    /// The whole folder was copied, its Git folder too.
    #[test]
    fn a_folder_in_a_copied_git_folder_is_not_believed() {
        for (what, plant) in ROWS {
            let planted = beside_something_private();
            plant(&planted.work.join(".git").join(NAME));
            if what.starts_with("a link") {
                fs::write(planted.work.join(".git").join(NAME).join("in-use"), "").ok();
            }
            assert_nothing_moves(&planted, what);
        }
    }

    /// A folder of the repository became a link since: the file would land outside.
    #[test]
    fn a_file_goes_back_through_no_link() {
        let planted = beside_something_private();
        planted.write("notes/a.txt", "mine\n");
        let aside = Aside::take(&a_turn(), &planted.work, "notes/a.txt", Act::Discard).unwrap();
        fs::remove_dir(planted.work.join("notes")).unwrap();
        symlink("../private", planted.work.join("notes")).unwrap();
        assert!(aside.give_back().is_err());
        assert!(!planted.beside("private").join("a.txt").exists());
        assert_eq!(asides(&planted).len(), 1);
    }
}
