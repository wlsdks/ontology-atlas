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

mod lists {
    use std::process::Command;
    use std::time::{Duration, Instant};

    use super::*;
    use crate::work_status::tracked_files::lists::{Asked, Lists, names_printed, names_up_to};

    const TEN_SECONDS: Duration = Duration::from_secs(10);

    fn asked(worktrees: &[(&str, &str)]) -> Vec<Asked> {
        worktrees
            .iter()
            .map(|(id, stamp)| {
                (
                    PathBuf::from("/trees").join(id),
                    (*id).into(),
                    (*stamp).into(),
                )
            })
            .collect()
    }

    fn held_names(lists: &Lists) -> Vec<String> {
        let mut held: Vec<_> = lists.files().names().map(ToString::to_string).collect();
        held.sort();
        held
    }

    /// Lists as Git would, naming one file after the folder, and says which folders it was asked.
    fn listed(lists: Lists, worktrees: &[(&str, &str)], at: Instant) -> (Lists, Vec<String>) {
        let mut runs = Vec::new();
        let lists = lists.listing(asked(worktrees), at, |folder| {
            let id = folder.file_name()?.to_string_lossy().into_owned();
            runs.push(id.clone());
            Some(vec![format!("{id}.ts"), "shared.ts".into()])
        });
        (lists, runs)
    }

    #[test]
    fn git_lists_a_worktree_once_then_when_its_stamp_moves_and_ten_seconds_passed() {
        let start = Instant::now();
        let (lists, runs) = listed(Lists::default(), &[("main", "1"), ("csv", "1")], start);
        assert_eq!(runs, ["main", "csv"]);

        let (lists, runs) = listed(
            lists,
            &[("main", "1"), ("csv", "1")],
            start + 9 * TEN_SECONDS,
        );
        assert!(runs.is_empty(), "no stamp moved: {runs:?}");

        let (lists, runs) = listed(
            lists,
            &[("main", "2"), ("csv", "1")],
            start + 9 * TEN_SECONDS,
        );
        assert_eq!(runs, ["main"]);

        let soon = start + 9 * TEN_SECONDS + TEN_SECONDS / 2;
        let (lists, runs) = listed(lists, &[("main", "3"), ("csv", "1")], soon);
        assert!(runs.is_empty(), "read 5 s ago: {runs:?}");
        let (lists, runs) = listed(lists, &[("main", "3"), ("csv", "1")], soon + TEN_SECONDS);
        assert_eq!(runs, ["main"], "the stamp that moved meanwhile is not lost");
        assert_eq!(held_names(&lists), ["csv.ts", "main.ts", "shared.ts"]);
    }

    #[test]
    fn a_worktree_that_left_takes_only_its_own_names_with_it() {
        let start = Instant::now();
        let (lists, _) = listed(Lists::default(), &[("main", "1"), ("csv", "1")], start);
        let (lists, runs) = listed(lists, &[("csv", "1")], start);
        assert!(runs.is_empty());
        assert_eq!(held_names(&lists), ["csv.ts", "shared.ts"]);
        let files = lists.files();
        assert!(files.resolve(Path::new("/trees/csv/shared.ts")).is_some());
        assert!(files.resolve(Path::new("/trees/csv/main.ts")).is_none());
        assert!(files.resolve(Path::new("/trees/main/shared.ts")).is_none());
    }

    #[test]
    fn a_worktree_git_did_not_list_is_named_and_still_hides_its_folder_from_the_one_around_it() {
        let worktrees = vec![
            (PathBuf::from(ROOT), "main".into(), "1".into()),
            (PathBuf::from(NESTED), "csv".into(), "1".into()),
        ];
        let inner = ".claude/worktrees/csv/a.ts";
        let lists = Lists::default().listing(worktrees, Instant::now(), |folder| {
            (folder == Path::new(ROOT)).then(|| names(&["a.ts", inner]))
        });
        assert!(lists.any_read());
        assert_eq!(lists.left_out(), ["csv"]);
        assert_eq!(lists.files().resolve(&Path::new(ROOT).join(inner)), None);
    }

    #[test]
    fn at_most_64_worktrees_are_listed() {
        let ids: Vec<String> = (0..70).map(|index| format!("tree-{index}")).collect();
        let worktrees: Vec<_> = ids.iter().map(|id| (id.as_str(), "1")).collect();
        let (lists, runs) = listed(Lists::default(), &worktrees, Instant::now());
        assert_eq!(runs.len(), 64);
        assert_eq!(lists.worktree_ids().count(), 64);
        let last = Path::new("/trees/tree-63/shared.ts");
        assert!(lists.files().resolve(last).is_some());
    }

    #[test]
    fn names_split_at_nul_and_reading_stops_past_the_most() {
        /// Counts what was taken from it, as Git's pipe would.
        struct Endless<'a>(&'a mut usize);
        impl std::io::Read for Endless<'_> {
            fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
                for (byte, printed) in buffer.iter_mut().zip([b'a', 0].iter().cycle()) {
                    *byte = *printed;
                }
                *self.0 += buffer.len();
                Ok(buffer.len())
            }
        }
        let mut taken = 0;
        assert_eq!(names_up_to(Endless(&mut taken), 100), None);
        assert!(taken <= 8 * 1024, "{taken} bytes read for 100 names");

        assert_eq!(
            names_up_to(&b"a b.ts\0src/\xff\n.ts\0"[..], 2),
            Some(names(&["a b.ts", "src/\u{fffd}\n.ts"])),
            "a name that is not UTF-8 is still a file"
        );
        assert_eq!(names_up_to(&b""[..], 2), Some(vec![]));
    }

    #[test]
    fn a_program_that_fails_or_runs_too_long_gives_no_names() {
        let mut fails = Command::new("git");
        fails.arg("no-such-command");
        assert_eq!(names_printed(fails, 10, TEN_SECONDS), None);
        #[cfg(unix)]
        {
            let mut hangs = Command::new("sleep");
            hangs.arg("600");
            assert_eq!(names_printed(hangs, 10, Duration::from_millis(1)), None);
        }
    }
}
