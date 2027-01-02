use std::fs;
use std::os::unix::fs::symlink;

use super::*;

const PLACE: &[&str] = &[".claude", "rules", "atlas-version"];
const TEXTS: [(&str, &str); 3] = [
    ("CLAUDE.md", "@docs/a.md"),
    ("docs/a.md", "a"),
    (".claude/rules/web/b.md", "b"),
];

fn lay(root: &Path) -> Result<LaidFolder, NotLaid> {
    lay_folder(root, PLACE, TEXTS)
}

fn clear(root: &Path) -> Result<(), NotLaid> {
    clear_laid(root, PLACE)
}

fn copy_in(worktree: &Path) -> PathBuf {
    PLACE
        .iter()
        .fold(worktree.to_owned(), |at, part| at.join(part))
}

#[test]
fn a_copy_keeps_its_tree_and_goes_with_its_holder() {
    let worktree = tempfile::tempdir().unwrap();
    let rule = worktree.path().join(".claude/rules/own.md");
    fs::create_dir_all(rule.parent().unwrap()).unwrap();
    fs::write(&rule, "own").unwrap();
    let place = copy_in(worktree.path());
    let laid = lay(worktree.path()).unwrap();
    for (path, text) in TEXTS {
        assert_eq!(fs::read_to_string(place.join(path)).unwrap(), text);
    }
    assert_eq!(fs::read_to_string(place.join(".gitignore")).unwrap(), "*\n");
    drop(laid);
    assert!(!place.exists());
    assert_eq!(fs::read_to_string(rule).unwrap(), "own");
}

#[test]
fn what_an_earlier_run_left_is_not_read_again() {
    let worktree = tempfile::tempdir().unwrap();
    let place = copy_in(worktree.path());
    let old = lay_folder(worktree.path(), PLACE, [("old/rule.md", "old")]).unwrap();
    old.locked.unlock().unwrap();
    std::mem::forget(old);
    let laid = lay(worktree.path()).unwrap();
    assert!(!place.join("old").exists());
    // As a crash leaves it: no lock, and nobody who removes it.
    laid.locked.unlock().unwrap();
    std::mem::forget(laid);
    clear(worktree.path()).unwrap();
    clear(worktree.path()).unwrap();
    assert!(!place.exists());
}

#[test]
fn one_that_was_only_begun_is_in_nobody_s_way() {
    for begun in [None, Some(""), Some("*")] {
        let worktree = tempfile::tempdir().unwrap();
        let place = copy_in(worktree.path());
        fs::create_dir_all(&place).unwrap();
        if let Some(text) = begun {
            fs::write(place.join(".gitignore"), text).unwrap();
        }
        drop(lay(worktree.path()).unwrap());
        assert!(!place.exists());
    }
}

#[test]
fn a_folder_that_was_not_laid_here_stays_with_all_it_holds() {
    for mark in [None, Some(""), Some("*.log\n"), Some("*\n!notes.md\n")] {
        let worktree = tempfile::tempdir().unwrap();
        let notes = copy_in(worktree.path()).join("notes.md");
        fs::create_dir_all(notes.parent().unwrap()).unwrap();
        fs::write(&notes, "mine").unwrap();
        if let Some(text) = mark {
            fs::write(notes.with_file_name(".gitignore"), text).unwrap();
        }
        assert_eq!(clear(worktree.path()), Err(NotLaid::NotOurs), "{mark:?}");
        assert_eq!(lay(worktree.path()).unwrap_err(), NotLaid::NotOurs);
        assert_eq!(fs::read_to_string(&notes).unwrap(), "mine");
    }
}

#[test]
fn a_removal_that_stops_half_way_leaves_the_mark() {
    use std::os::unix::fs::PermissionsExt as _;
    let worktree = tempfile::tempdir().unwrap();
    let laid = lay(worktree.path()).unwrap();
    let closed = copy_in(worktree.path()).join("docs");
    let mode = |mode| fs::set_permissions(&closed, fs::Permissions::from_mode(mode)).unwrap();
    mode(0o500);
    drop(laid);
    assert!(is_laid(worktree.path(), PLACE));
    mode(0o700);
    clear(worktree.path()).unwrap();
    assert!(!copy_in(worktree.path()).exists());
}

#[test]
fn a_link_on_the_way_is_refused_and_what_it_leads_to_stays() {
    for linked in [".claude", ".claude/rules", ".claude/rules/atlas-version"] {
        let around = tempfile::tempdir().unwrap();
        let (worktree, outside) = (around.path().join("w"), around.path().join("out"));
        let kept = outside.join("rules/atlas-version/kept.md");
        fs::create_dir_all(kept.parent().unwrap()).unwrap();
        fs::write(&kept, "kept").unwrap();
        fs::write(outside.join("kept.md"), "kept").unwrap();
        let link = worktree.join(linked);
        fs::create_dir_all(link.parent().unwrap()).unwrap();
        symlink(&outside, &link).unwrap();
        assert_eq!(lay(&worktree).unwrap_err(), NotLaid::ThroughLink);
        assert_eq!(clear(&worktree), Err(NotLaid::ThroughLink));
        assert_eq!(fs::read_to_string(&kept).unwrap(), "kept");
        assert_eq!(fs::read_dir(&outside).unwrap().count(), 2);
    }
}

#[test]
fn a_file_in_the_place_is_refused() {
    let worktree = tempfile::tempdir().unwrap();
    fs::write(worktree.path().join(".claude"), "a file").unwrap();
    assert_eq!(lay(worktree.path()).unwrap_err(), NotLaid::Refused);
}

#[test]
fn a_copy_an_agent_reads_is_removed_by_nobody_else() {
    let worktree = tempfile::tempdir().unwrap();
    let laid = lay(worktree.path()).unwrap();
    assert_eq!(clear(worktree.path()), Err(NotLaid::InUse));
    assert_eq!(lay(worktree.path()).unwrap_err(), NotLaid::InUse);
    assert!(copy_in(worktree.path()).join("CLAUDE.md").exists());
    assert!(is_laid(worktree.path(), PLACE));
    drop(laid);
    assert!(!is_laid(worktree.path(), PLACE));
    fs::create_dir_all(copy_in(worktree.path())).unwrap();
    fs::write(copy_in(worktree.path()).join(".gitignore"), "*.log\n").unwrap();
    assert!(
        !is_laid(worktree.path(), PLACE),
        "a folder of the project's own"
    );
}

#[test]
fn what_somebody_wrote_in_a_copy_stays() {
    type Write = fn(&Path);
    let writes: [(&str, Write); 5] = [
        ("changed", |copy| {
            fs::write(copy.join("docs/a.md"), "mine").unwrap();
        }),
        ("replaced", |copy| {
            fs::write(copy.join("new"), "a").unwrap();
            fs::rename(copy.join("new"), copy.join("docs/a.md")).unwrap();
        }),
        ("added", |copy| {
            fs::write(copy.join("docs/new.md"), "").unwrap();
        }),
        ("linked", |copy| {
            symlink("docs/a.md", copy.join("link.md")).unwrap();
        }),
        ("own folder", |copy| {
            fs::remove_dir_all(copy).unwrap();
            fs::create_dir(copy).unwrap();
            fs::write(copy.join(".gitignore"), "*\n").unwrap();
            fs::write(copy.join("notes.md"), "mine").unwrap();
        }),
    ];
    for (what, write) in writes {
        let worktree = tempfile::tempdir().unwrap();
        let place = copy_in(worktree.path());
        let laid = lay(worktree.path()).unwrap();
        write(&place);
        let holds = || walk(&place);
        let before = holds();
        drop(laid);
        assert_eq!(clear(worktree.path()), Err(NotLaid::WrittenIn), "{what}");
        assert_eq!(lay(worktree.path()).unwrap_err(), NotLaid::WrittenIn);
        assert_eq!(holds(), before, "{what}");
    }
}

#[test]
fn a_file_that_a_full_disk_cut_off_keeps_no_copy() {
    let worktree = tempfile::tempdir().unwrap();
    let laid = lay(worktree.path()).unwrap();
    fs::write(copy_in(worktree.path()).join("docs").join(BEGUN), "ha").unwrap();
    drop(laid);
    assert!(!copy_in(worktree.path()).exists());
}

#[test]
fn a_mark_that_another_start_replaced_is_not_taken_for_the_one_there() {
    let worktree = tempfile::tempdir().unwrap();
    drop(lay(worktree.path()).unwrap());
    let before = lay(worktree.path()).unwrap();
    let seen = before.locked.try_clone().unwrap();
    let is_there = || is_the_mark_there(&seen, &real_path(worktree.path()).unwrap(), PLACE);
    assert_eq!(is_there(), Ok(true));
    drop(before);
    assert_eq!(is_there(), Ok(false));
    let _next = lay(worktree.path()).unwrap();
    assert_eq!(is_there(), Ok(false));
}

fn walk(folder: &Path) -> Vec<(PathBuf, String)> {
    let mut found = Vec::new();
    for entry in fs::read_dir(folder).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            found.extend(walk(&path));
        } else {
            let text = fs::read_to_string(&path).unwrap();
            found.push((path, text));
        }
    }
    found.sort();
    found
}

#[test]
fn a_copy_whose_holder_is_gone_is_held_again_and_goes_with_the_new_one() {
    let worktree = tempfile::tempdir().unwrap();
    let place = copy_in(worktree.path());
    let again = || hold_laid(worktree.path(), PLACE);
    assert!(again().is_none(), "nothing lies there");
    let old = lay(worktree.path()).unwrap();
    assert!(again().is_none(), "somebody holds it");
    old.locked.unlock().unwrap();
    std::mem::forget(old);

    let held = again().unwrap();
    assert_eq!(clear(worktree.path()), Err(NotLaid::InUse));
    assert!(place.join("docs/a.md").exists());
    drop(held);
    assert!(!place.exists());

    fs::create_dir_all(&place).unwrap();
    assert!(again().is_none(), "the project's own folder is no copy");
    assert!(place.exists());
}
