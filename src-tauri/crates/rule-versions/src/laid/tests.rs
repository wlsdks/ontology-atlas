#![cfg(unix)]

use super::*;

fn rules() -> Rules {
    let files = serde_json::json!({
        "CLAUDE.md": "@docs/a.md",
        "docs/a.md": "a",
        ".claude/rules/web/b.md": "b",
    });
    serde_json::from_value(files).unwrap()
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
    assert!(
        worktree
            .path()
            .join(PLACE.join("/"))
            .join("docs/a.md")
            .exists()
    );
}
