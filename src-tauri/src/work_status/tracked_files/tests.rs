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

    use atlas_contract::Late;

    use super::*;
    use crate::work_status::tracked_files::lists::{
        Asked, Listing, Lists, Unlisted, asked_worktrees, names_printed, names_up_to,
    };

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
            let id = folder
                .file_name()
                .expect("an id")
                .to_string_lossy()
                .into_owned();
            runs.push(id.clone());
            Ok(Ok(vec![format!("{id}.ts"), "shared.ts".into()]))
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
            if folder == Path::new(ROOT) {
                Ok(Ok(names(&["a.ts", inner])))
            } else {
                Ok(Err(Unlisted::Failed))
            }
        });
        assert!(lists.any_read());
        assert_eq!(lists.left_out(), ["csv"]);
        assert_eq!(lists.files().resolve(&Path::new(ROOT).join(inner)), None);
    }

    #[test]
    fn a_failed_list_is_tried_again_after_a_minute_and_one_too_long_is_not() {
        let start = Instant::now();
        let minute = 6 * TEN_SECONDS;
        for (unlisted, again) in [(Unlisted::Failed, 1), (Unlisted::TooMany, 0)] {
            let mut runs = 0;
            let mut ask = |lists: Lists, at: Instant| {
                lists.listing(asked(&[("main", "1")]), at, |_| {
                    runs += 1;
                    if runs == 1 {
                        Ok(Err(unlisted))
                    } else {
                        Ok(Ok(names(&["a.ts"])))
                    }
                })
            };
            let lists = ask(Lists::default(), start);
            assert_eq!(lists.left_out(), ["main"]);
            let lists = ask(lists, start + 5 * TEN_SECONDS);
            assert!(!lists.any_read(), "not every ten seconds");
            let lists = ask(lists, start + minute);
            assert_eq!(lists.any_read(), again == 1, "{unlisted:?}");
            assert_eq!(runs, 1 + again);
        }
    }

    #[test]
    fn a_late_ask_keeps_what_git_listed_and_the_next_one_lists_the_rest() {
        let start = Instant::now();
        let (lists, _) = listed(Lists::default(), &[("main", "1")], start);
        let moved = [("main", "2"), ("csv", "1"), ("xml", "1")];
        let later = start + TEN_SECONDS;
        let mut turns = [Err(Late), Ok(names(&["csv.ts"])), Err(Late)].into_iter();
        let lists = lists.listing(asked(&moved), later, |_| {
            turns.next().expect("a turn").map(Ok)
        });
        assert_eq!(lists.worktree_ids().collect::<Vec<_>>(), ["main", "csv"]);
        assert_eq!(held_names(&lists), ["csv.ts", "main.ts", "shared.ts"]);
        assert_eq!(
            lists.left_out(),
            ["xml"],
            "a worktree not asked of is named"
        );

        let (lists, runs) = listed(lists, &moved, later);
        assert_eq!(runs, ["main", "xml"]);
        assert_eq!(lists.worktree_ids().count(), 3);
        assert!(lists.left_out().is_empty());
    }

    /// A list that hangs takes one ask's time, then waits its ten seconds, so the worktrees after it
    /// are listed at the next ask.
    #[test]
    fn a_list_cut_short_gives_the_next_ask_to_the_worktrees_after_it() {
        let start = Instant::now();
        let (lists, _) = listed(Lists::default(), &[("csv", "1")], start);
        let worktrees = [("main", "1"), ("csv", "2"), ("xml", "1")];
        let later = start + TEN_SECONDS;
        let mut turns = [Ok(Err(Unlisted::Late)), Ok(Err(Unlisted::Late)), Err(Late)].into_iter();
        let lists = lists.listing(asked(&worktrees), later, |_| turns.next().expect("a turn"));
        assert_eq!(
            held_names(&lists),
            ["csv.ts", "shared.ts"],
            "held names stay"
        );
        assert_eq!(lists.left_out(), ["main", "xml"]);

        let (lists, runs) = listed(lists, &worktrees, later + Duration::from_secs(1));
        assert_eq!(runs, ["xml"]);
        let (lists, runs) = listed(lists, &worktrees, later + TEN_SECONDS);
        assert_eq!(runs, ["main", "csv"]);
        assert!(lists.left_out().is_empty());
    }

    /// Git's records of 70 worktrees beside a main checkout, without the files in them.
    fn plant_worktrees(root: &Path) -> Vec<String> {
        use std::fs::{create_dir_all, write};
        for folder in [".git/objects", ".git/refs"] {
            create_dir_all(root.join(folder)).expect("the folder is made");
        }
        write(root.join(".git/HEAD"), "ref: refs/heads/main").expect("written");
        (0..70)
            .map(|index| {
                let id = format!("tree-{index:02}");
                let (record, tree) = (root.join(".git/worktrees").join(&id), root.join(&id));
                create_dir_all(&record).expect("the folder is made");
                create_dir_all(&tree).expect("the folder is made");
                let link = tree.join(".git");
                write(record.join("gitdir"), link.to_string_lossy().as_bytes()).expect("written");
                write(link, format!("gitdir: {}", record.display())).expect("written");
                id
            })
            .collect()
    }

    #[test]
    fn past_64_worktrees_the_same_ones_are_listed_each_time_and_the_rest_named() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        let root = crate::verbatim::canonicalize(folder.path()).expect("a real folder");
        let ids = plant_worktrees(&root);
        let mut runs = 0;
        let mut ask = |lists: Lists, at: Instant| {
            let asked = asked_worktrees(&root, &ids).expect("a repository");
            assert_eq!(asked.len(), 71);
            lists.listing(asked, at, |_| {
                runs += 1;
                Ok(Ok(names(&["shared.ts"])))
            })
        };
        let start = Instant::now();
        let mut lists = ask(Lists::default(), start);
        let expected: Vec<&str> = std::iter::once("main")
            .chain(ids.iter().map(String::as_str))
            .collect();
        for _ in 0..3 {
            assert_eq!(lists.worktree_ids().collect::<Vec<_>>(), expected[..64]);
            assert_eq!(lists.left_out(), expected[64..]);
            lists = ask(lists, start);
        }
        assert_eq!(runs, 64);
        let last = root.join("tree-62/shared.ts");
        assert!(lists.files().resolve(&last).is_some());
    }

    #[test]
    fn a_worktree_that_leaves_and_returns_is_still_listed_at_most_once_in_ten_seconds() {
        let start = Instant::now();
        let both = [("main", "1"), ("csv", "1")];
        let (lists, _) = listed(Lists::default(), &both, start);
        let (lists, _) = listed(lists, &[("main", "1")], start + TEN_SECONDS / 5);
        let (lists, runs) = listed(lists, &both, start + TEN_SECONDS / 2);
        assert!(runs.is_empty(), "{runs:?}");
        assert_eq!(lists.left_out(), ["csv"]);
        let (lists, runs) = listed(lists, &both, start + TEN_SECONDS);
        assert_eq!(runs, ["csv"]);
        assert!(lists.left_out().is_empty());
        assert_eq!(held_names(&lists), ["csv.ts", "main.ts", "shared.ts"]);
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
        let too_many = || -> Listing { Err(Unlisted::TooMany) };
        let mut taken = 0;
        assert_eq!(
            names_up_to(Endless(&mut taken), 100, u64::MAX - 1),
            too_many()
        );
        assert!(taken <= 8 * 1024, "{taken} bytes read for 100 names");

        assert_eq!(
            names_up_to(&b"a b.ts\0src/\xff\n.ts\0"[..], 2, 17),
            Ok(names(&["a b.ts", "src/\u{fffd}\n.ts"])),
            "a name that is not UTF-8 is still a file"
        );
        assert_eq!(names_up_to(&b""[..], 2, 17), Ok(vec![]));

        let one_long_name = "a".repeat(20).into_bytes();
        assert_eq!(names_up_to(&one_long_name[..], 100, 19), too_many());
        assert!(names_up_to(&one_long_name[..], 100, 20).is_ok());
    }

    #[test]
    fn a_program_that_fails_or_runs_too_long_gives_no_names() {
        let mut fails = Command::new("git");
        fails.arg("no-such-command");
        assert_eq!(names_printed(fails, 10, TEN_SECONDS), Err(Unlisted::Failed));
        #[cfg(unix)]
        {
            let mut hangs = Command::new("sleep");
            hangs.arg("600");
            assert_eq!(
                names_printed(hangs, 10, Duration::from_millis(1)),
                Err(Unlisted::Failed)
            );
        }
    }
}
