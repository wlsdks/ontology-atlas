use std::fs;
use std::os::unix::fs::symlink;

use super::*;

fn rules() -> Rules {
    let files = serde_json::json!({
        "CLAUDE.md": "@docs/a.md",
        "docs/a.md": "a",
        ".claude/rules/web/b.md": "b",
    });
    serde_json::from_value(files).unwrap()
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
    let laid = lay(worktree.path(), &rules()).unwrap();
    for (path, text) in rules().files() {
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
    fs::create_dir_all(place.join("old")).unwrap();
    fs::write(place.join("old/rule.md"), "old").unwrap();
    let laid = lay(worktree.path(), &rules()).unwrap();
    assert!(!place.join("old").exists());
    // As a crash leaves it: no lock, and nobody who removes it.
    laid.locked.unlock().unwrap();
    std::mem::forget(laid);
    clear_left(worktree.path()).unwrap();
    clear_left(worktree.path()).unwrap();
    assert!(!place.exists());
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
        assert_eq!(lay(&worktree, &rules()).unwrap_err(), NotLaid::ThroughLink);
        assert_eq!(clear_left(&worktree), Err(NotLaid::ThroughLink));
        assert_eq!(fs::read_to_string(&kept).unwrap(), "kept");
        assert_eq!(fs::read_dir(&outside).unwrap().count(), 2);
    }
}

#[test]
fn a_file_in_the_place_is_refused() {
    let worktree = tempfile::tempdir().unwrap();
    fs::write(worktree.path().join(".claude"), "a file").unwrap();
    assert_eq!(
        lay(worktree.path(), &rules()).unwrap_err(),
        NotLaid::Refused
    );
}

#[test]
fn a_copy_an_agent_reads_is_removed_by_nobody_else() {
    let worktree = tempfile::tempdir().unwrap();
    let laid = lay(worktree.path(), &rules()).unwrap();
    assert_eq!(clear_left(worktree.path()), Err(NotLaid::InUse));
    assert_eq!(lay(worktree.path(), &rules()).unwrap_err(), NotLaid::InUse);
    assert!(copy_in(worktree.path()).join("CLAUDE.md").exists());
    drop(laid);
}

#[test]
fn the_next_start_waits_for_the_one_before_and_keeps_its_own_copy() {
    let worktree = tempfile::tempdir().unwrap();
    let before = lay(worktree.path(), &rules()).unwrap();
    let late = thread::spawn(move || {
        thread::sleep(Duration::from_millis(200));
        drop(before);
    });
    let _next = lay(worktree.path(), &rules()).unwrap();
    late.join().unwrap();
    assert!(copy_in(worktree.path()).join("docs/a.md").exists());
}
