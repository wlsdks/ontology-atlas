use std::path::{Path, PathBuf};

use super::{TrackedFiles, TrackedPath};

const ROOT: &str = "/repo";
const NESTED: &str = "/repo/.claude/worktrees/csv";

fn names(names: &[&str]) -> Vec<String> {
    names.iter().map(ToString::to_string).collect()
}

fn tracked() -> TrackedFiles {
    TrackedFiles::from_names(vec![
        (
            PathBuf::from(ROOT),
            "main".into(),
            names(&["a.ts", "src/b.ts"]),
        ),
        (PathBuf::from(NESTED), "csv".into(), names(&["src/b.ts"])),
    ])
}

fn resolved(path: &str) -> Option<TrackedPath> {
    tracked().resolve(Path::new(path))
}

fn named(worktree_id: &str, path: &str) -> TrackedPath {
    TrackedPath {
        worktree_id: worktree_id.into(),
        path: path.into(),
    }
}

#[test]
fn a_tracked_path_names_its_deepest_worktree() {
    assert_eq!(resolved("/repo/src/b.ts"), Some(named("main", "src/b.ts")));
    assert_eq!(
        resolved("/repo/./src//b.ts"),
        Some(named("main", "src/b.ts"))
    );
    assert_eq!(
        resolved(&format!("{NESTED}/src/b.ts")),
        Some(named("csv", "src/b.ts"))
    );
}

#[test]
fn a_path_no_listed_worktree_tracks_names_nothing() {
    for path in [
        // The worktree around the nested one tracks a file of this name; the nested one does not.
        &format!("{NESTED}/a.ts"),
        "/repo/src",
        "/repo",
        "/repo/new.ts",
        "/repository/a.ts",
        "/elsewhere/a.ts",
        "a.ts",
    ] {
        assert_eq!(resolved(path), None, "{path}");
    }
}

#[test]
fn a_climbing_path_names_nothing() {
    assert_eq!(resolved("/repo/src/../a.ts"), None);
    assert_eq!(resolved(&format!("{NESTED}/../../../a.ts")), None);
}
