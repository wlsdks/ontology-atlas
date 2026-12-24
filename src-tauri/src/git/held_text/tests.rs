use std::fs;
use std::io;

use super::*;
use crate::git::repository_files::test_support::Planted;

fn planted(label: &str) -> Planted {
    Planted::new(label, &[("a.txt", "one\n"), ("notes/b.txt", "one\n")])
}

/// The repository as the commands name it, which is how the store knows whose a text is. On Windows
/// it is spelled `\\?\C:\…`, unlike the plain folder that Git is given here.
fn root(planted: &Planted) -> PathBuf {
    crate::verbatim::canonicalize(&planted.work).unwrap()
}

/// Replaces each of `files` with `new` and holds what stood there, as one act.
fn replaced(planted: &Planted, act: Act, files: &[&str], new: &str) -> u32 {
    let mut taking = Taking::begin(act, &root(planted));
    for path in files {
        let was = Standing::read(&planted.work, path).expect("it can be held");
        assert!(taking.hold(path, was, false));
        planted.write(path, new);
    }
    let left = |path: &str| Left::read(&planted.work, path);
    taking.finish(left).expect("something is held")
}

fn text(planted: &Planted, path: &str) -> String {
    fs::read_to_string(planted.work.join(path)).unwrap()
}

fn back(planted: &Planted, number: u32) -> GitPutBackAnswer {
    git_put_back(planted.vault(), number).unwrap().unwrap()
}

fn held(planted: &Planted) -> Vec<GitHeldAct> {
    git_held_texts(planted.vault()).unwrap().unwrap()
}

fn entries(folder: &Path) -> Vec<String> {
    let entries = fs::read_dir(folder).unwrap().flatten();
    let mut names: Vec<String> = entries
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

/// The tests of one process share the store, and each needs room of its own.
fn alone() -> MutexGuard<'static, ()> {
    static ROOM: Mutex<()> = Mutex::new(());
    let alone = ROOM.lock().unwrap_or_else(PoisonError::into_inner);
    let mut store = store();
    store.acts.clear();
    store.bytes = 0;
    alone
}

#[test]
fn a_file_comes_back_with_its_bytes_and_its_permissions() {
    let _alone = alone();
    let planted = planted("held-back");
    let bytes = b"two\r\n\0\xff".to_vec();
    planted.write("a.txt", &bytes);
    #[cfg(unix)]
    let private = {
        use std::os::unix::fs::PermissionsExt;
        // Not the mode a file is made with before it has its own.
        let private = fs::Permissions::from_mode(0o640);
        fs::set_permissions(planted.work.join("a.txt"), private.clone()).unwrap();
        private
    };
    let number = replaced(&planted, Act::Discard, &["a.txt"], "one\n");
    assert_eq!(back(&planted, number), GitPutBackAnswer::Back);
    assert_eq!(fs::read(planted.work.join("a.txt")).unwrap(), bytes);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let found = fs::metadata(planted.work.join("a.txt")).unwrap();
        assert_eq!(found.permissions().mode() & 0o777, private.mode() & 0o777);
    }
    assert_eq!(entries(&planted.work), [".git", "a.txt", "notes"]);
    assert_eq!(back(&planted, number), GitPutBackAnswer::Gone);
}

#[test]
fn nothing_is_written_over_a_file_that_changed_since_and_its_text_can_be_copied() {
    let _alone = alone();
    let planted = planted("held-changed");
    planted.write("a.txt", "mine\n");
    let number = replaced(&planted, Act::Discard, &["a.txt"], "one\n");
    planted.write("a.txt", "newer\n");
    let refused = GitPutBackAnswer::ChangedSince {
        paths: vec!["a.txt".into()],
        withheld: false,
        can_copy: true,
    };
    assert_eq!(back(&planted, number), refused);
    assert_eq!(text(&planted, "a.txt"), "newer\n");
    let kept = git_held_text(planted.vault(), number).unwrap();
    assert_eq!(kept.as_deref(), Some("mine\n"));
    planted.remove("a.txt");
    assert_eq!(back(&planted, number), GitPutBackAnswer::Back);
    assert_eq!(text(&planted, "a.txt"), "mine\n");
}

/// The same bytes with another mode are not what the act left either.
#[cfg(unix)]
#[test]
fn a_file_made_runnable_since_has_changed() {
    use std::os::unix::fs::PermissionsExt;
    let _alone = alone();
    let planted = planted("held-mode");
    planted.write("a.txt", "mine\n");
    let number = replaced(&planted, Act::Discard, &["a.txt"], "one\n");
    let runnable = fs::Permissions::from_mode(0o755);
    fs::set_permissions(planted.work.join("a.txt"), runnable).unwrap();
    assert!(matches!(
        back(&planted, number),
        GitPutBackAnswer::ChangedSince { .. }
    ));
    assert_eq!(text(&planted, "a.txt"), "one\n");
}

/// What the act left could not be read, so whatever stands there is somebody's.
#[test]
fn nothing_is_written_over_what_nobody_can_tell_the_act_left() {
    let _alone = alone();
    let planted = planted("held-unknown");
    let mut taking = Taking::begin(Act::Discard, &root(&planted));
    let was = Standing::read(&planted.work, "a.txt").unwrap();
    assert!(taking.hold("a.txt", was, false));
    let number = taking.finish(|_| Left::Unknown).unwrap();
    assert!(matches!(
        back(&planted, number),
        GitPutBackAnswer::ChangedSince { .. }
    ));
}

#[test]
fn a_folder_or_a_file_in_the_way_stands() {
    let _alone = alone();
    let planted = planted("held-in-the-way");
    let folder = replaced(&planted, Act::Discard, &["a.txt"], "x\n");
    planted.remove("a.txt");
    planted.write("a.txt/precious.txt", "kept\n");
    assert!(matches!(
        back(&planted, folder),
        GitPutBackAnswer::ChangedSince { .. }
    ));
    assert_eq!(text(&planted, "a.txt/precious.txt"), "kept\n");
    let parent = replaced(&planted, Act::Discard, &["notes/b.txt"], "x\n");
    fs::remove_dir_all(planted.work.join("notes")).unwrap();
    planted.write("notes", "kept\n");
    assert!(matches!(
        back(&planted, parent),
        GitPutBackAnswer::ChangedSince { .. }
    ));
    assert_eq!(text(&planted, "notes"), "kept\n");
    planted.remove("notes");
    assert_eq!(back(&planted, parent), GitPutBackAnswer::Back);
    assert_eq!(text(&planted, "notes/b.txt"), "one\n");
}

#[test]
fn the_files_of_one_act_come_back_together_and_one_by_one() {
    let _alone = alone();
    let planted = planted("held-act");
    let files = ["a.txt", "notes/b.txt"];
    let abort = replaced(&planted, Act::Abort, &files, "merged\n");
    assert_eq!(back(&planted, abort), GitPutBackAnswer::Back);
    let again = replaced(&planted, Act::Abort, &files, "merged\n");
    let rows = held(&planted);
    let one = rows[0].files[1].put_back;
    assert_eq!(back(&planted, one), GitPutBackAnswer::Back);
    assert_eq!(text(&planted, "a.txt"), "merged\n");
    assert_eq!(text(&planted, "notes/b.txt"), "one\n");
    planted.write("a.txt", "newer\n");
    let refused = back(&planted, again);
    assert!(
        matches!(refused, GitPutBackAnswer::ChangedSince { ref paths, .. } if paths == &["a.txt"])
    );
}

#[test]
fn each_text_stands_under_its_own_act_and_time_the_latest_first() {
    let _alone = alone();
    let planted = Planted::new("held-list", &[("a/n.md", "one\n"), ("b/n.md", "one\n")]);
    let before = milliseconds(SystemTime::now());
    replaced(&planted, Act::Discard, &["a/n.md"], "x\n");
    replaced(&planted, Act::Abort, &["b/n.md"], "x\n");
    replaced(&planted, Act::Side, &["b/n.md"], "y\n");
    let rows = held(&planted);
    let told: Vec<_> = rows
        .iter()
        .map(|row| (row.act, row.files[0].path.as_str()))
        .collect();
    let expected = [
        (Act::Side, "b/n.md"),
        (Act::Abort, "b/n.md"),
        (Act::Discard, "a/n.md"),
    ];
    assert_eq!(told, expected);
    assert!(before <= rows[2].taken_at && rows[2].taken_at <= rows[0].taken_at);
}

#[test]
fn another_repository_neither_lists_nor_puts_back_a_text() {
    let _alone = alone();
    let (here, there) = (planted("held-here"), planted("held-there"));
    let number = replaced(&here, Act::Discard, &["a.txt"], "x\n");
    assert!(held(&there).is_empty());
    assert_eq!(back(&there, number), GitPutBackAnswer::Gone);
    assert_eq!(git_held_text(there.vault(), number).unwrap(), None);
    assert_eq!(back(&here, number), GitPutBackAnswer::Back);
}

#[test]
fn nothing_held_is_dropped_for_a_new_text_and_room_comes_back() {
    let _alone = alone();
    let planted = planted("held-room");
    let large = "x".repeat(MOST_HELD - 4);
    planted.write("a.txt", &large);
    let first = replaced(&planted, Act::Discard, &["a.txt"], "one\n");
    assert!(has_room(4) && !has_room(5));
    let mut taking = Taking::begin(Act::Discard, &root(&planted));
    let five = Standing::File {
        bytes: b"five\n".to_vec(),
        permissions: fs::metadata(planted.work.join("a.txt"))
            .unwrap()
            .permissions(),
    };
    assert!(!taking.hold("notes/b.txt", five, false));
    assert!(taking.finish(|_| Left::Nothing).is_none());
    assert_eq!(back(&planted, first), GitPutBackAnswer::Back);
    assert_eq!(text(&planted, "a.txt"), large);
    assert!(has_room(MOST_HELD));
}

#[test]
fn an_act_that_is_not_finished_holds_nothing_and_gives_its_room_back() {
    let _alone = alone();
    let planted = planted("held-dropped");
    let mut taking = Taking::begin(Act::Discard, &root(&planted));
    let was = Standing::read(&planted.work, "a.txt").unwrap();
    assert!(taking.hold("a.txt", was, false));
    assert!(!has_room(MOST_HELD));
    drop(taking);
    assert!(has_room(MOST_HELD));
    assert!(held(&planted).is_empty());
}

#[test]
fn a_withheld_text_is_not_copied_and_comes_back_once_the_newer_file_is_moved_away() {
    let _alone = alone();
    let planted = Planted::new("held-secret", &[(".env", "TOKEN=hunter2\n")]);
    let mut taking = Taking::begin(Act::Discard, &root(&planted));
    let was = Standing::read(&planted.work, ".env").unwrap();
    assert!(!format!("{was:?}").contains("hunter2"));
    assert!(taking.hold(".env", was, true));
    planted.write(".env", "TOKEN=\n");
    let number = taking
        .finish(|path| Left::read(&planted.work, path))
        .unwrap();
    planted.write(".env", "TOKEN=newer\n");
    let refused = GitPutBackAnswer::ChangedSince {
        paths: vec![".env".into()],
        withheld: true,
        can_copy: false,
    };
    assert_eq!(back(&planted, number), refused);
    assert_eq!(git_held_text(planted.vault(), number).unwrap(), None);
    let row = &held(&planted)[0].files[0];
    assert!(row.withheld && !row.can_copy);
    fs::rename(planted.work.join(".env"), planted.work.join("moved")).unwrap();
    assert_eq!(back(&planted, number), GitPutBackAnswer::Back);
    assert_eq!(text(&planted, ".env"), "TOKEN=hunter2\n");
    assert_eq!(text(&planted, "moved"), "TOKEN=newer\n");
}

/// A file that is taken aside goes back where it stood, and never over another.
#[test]
fn a_file_taken_aside_and_left_there_goes_back_unless_another_took_its_place() {
    let planted = planted("held-aside");
    drop(Aside::take(&planted.work, "notes/b.txt", Act::Discard).unwrap());
    assert_eq!(text(&planted, "notes/b.txt"), "one\n");
    assert_eq!(entries(&planted.work.join("notes")), ["b.txt"]);
    let aside = Aside::take(&planted.work, "notes/b.txt", Act::Discard).unwrap();
    let kept = aside.top().join("notes/b.txt");
    planted.write("notes/b.txt", "newer\n");
    let error = aside.give_back().unwrap_err();
    assert!(error.contains("git-file-aside"), "{error}");
    assert_eq!(text(&planted, "notes/b.txt"), "newer\n");
    assert_eq!(fs::read_to_string(kept).unwrap(), "one\n");
}

#[cfg(unix)]
#[test]
fn a_link_comes_back_as_a_link() {
    let _alone = alone();
    let planted = planted("held-link");
    let link = planted.work.join("link");
    std::os::unix::fs::symlink("a.txt", &link).unwrap();
    let mut taking = Taking::begin(Act::Discard, &root(&planted));
    assert!(taking.hold(
        "link",
        Standing::read(&planted.work, "link").unwrap(),
        false
    ));
    fs::remove_file(&link).unwrap();
    std::os::unix::fs::symlink("notes/b.txt", &link).unwrap();
    let number = taking
        .finish(|path| Left::read(&planted.work, path))
        .unwrap();
    assert_eq!(back(&planted, number), GitPutBackAnswer::Back);
    assert_eq!(fs::read_link(&link).unwrap(), Path::new("a.txt"));
}

#[test]
fn a_git_folder_on_another_disk_is_told_from_any_other_failure() {
    let told = |kind: io::ErrorKind| on_another_disk(&kind.into());
    let expected = Some("git-other-disk".to_string());
    assert_eq!(told(io::ErrorKind::CrossesDevices), expected);
    assert_eq!(told(io::ErrorKind::PermissionDenied), None);
}
