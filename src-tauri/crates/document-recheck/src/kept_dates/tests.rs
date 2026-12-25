use std::time::{Duration, Instant};

use super::*;
use shown_changes::test_support::Scratch;

fn commit_id(number: usize) -> CommitId {
    CommitId::new(&format!("{number:040x}")).unwrap()
}

fn code(path: &str) -> WantedPath {
    WantedPath {
        key: path.to_string(),
        resolved: RepoPath::new(path).unwrap(),
        dating: Dating::NewestCommit,
    }
}

fn many(prefix: &str, count: usize) -> Vec<WantedPath> {
    (0..count)
        .map(|number| code(&format!("{prefix}/{number}.ts")))
        .collect()
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "its signature matches the functions it stands beside, which can fail"
)]
fn dated_by(number: usize) -> Option<DatingCommit> {
    Some(DatingCommit {
        commit: commit_id(number),
        committed_at: "2026-12-01T00:00:00Z".to_string(),
    })
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "its signature matches the functions it stands beside, which can fail"
)]
fn one_commit_dates_all(
    _: &Repository,
    _: &CommitId,
    wanted: &[WantedPath],
) -> Result<Vec<Option<DatingCommit>>, GitReadError> {
    Ok(wanted.iter().map(|_| dated_by(1)).collect())
}

fn held(kept: &KeptDates) -> (usize, usize) {
    let repositories = kept.locked();
    (
        repositories.iter().map(KeptRepository::paths).sum(),
        repositories.iter().map(|kept| kept.bytes).sum(),
    )
}

#[test]
fn the_kept_paths_of_all_repositories_stay_under_both_bounds_and_every_path_is_still_dated() {
    let first = Scratch::new("kept-bound-first");
    let second = Scratch::new("kept-bound-second");
    let kept = KeptDates::holding(1_000, usize::MAX);
    for (scratch, count) in [(&first, 900), (&second, 600), (&first, 2_500)] {
        let under = kept
            .dates_under(
                &Repository::at(&scratch.work),
                &spread(count),
                &one_commit_dates_all,
            )
            .unwrap()
            .unwrap();
        assert_eq!(under.dates.iter().flatten().count(), count);
        assert!(held(&kept).0 <= 1_000, "{} paths kept", held(&kept).0);
    }

    let narrow = KeptDates::holding(usize::MAX, 64 * 1024);
    let long = "n".repeat(4_000);
    narrow
        .dates_under(
            &Repository::at(&first.work),
            &many(&long, 100),
            &one_commit_dates_all,
        )
        .unwrap()
        .unwrap();
    let (paths, bytes) = held(&narrow);
    assert!(
        paths > 0 && bytes <= 64 * 1024,
        "{paths} paths, {bytes} bytes"
    );
}

#[test]
fn a_fifth_repository_takes_the_place_of_the_one_asked_longest_ago() {
    let kept = KeptDates::default();
    let folders: Vec<Scratch> = (0..5)
        .map(|number| Scratch::new(&format!("kept-slots-{number}")))
        .collect();
    let ask = |scratch: &Scratch| {
        let walks = AtomicUsize::new(0);
        kept.dates_under(
            &Repository::at(&scratch.work),
            &many("src", 1),
            &|repository, from, wanted| {
                walks.fetch_add(1, Ordering::SeqCst);
                one_commit_dates_all(repository, from, wanted)
            },
        )
        .unwrap()
        .unwrap();
        walks.into_inner()
    };
    assert!(folders.iter().all(|scratch| ask(scratch) == 1));
    assert_eq!(kept.locked().len(), MAX_KEPT_REPOSITORIES);
    assert_eq!(ask(&folders[4]), 0);
    assert_eq!(ask(&folders[0]), 1, "the oldest was gone");
}

/// `count` files, no folder of which holds more than one walk takes.
fn spread(count: usize) -> Vec<WantedPath> {
    (0..count)
        .map(|number| code(&format!("src/{:02}/{number:04}.ts", number / 250)))
        .collect()
}

/// By name, each of these costs its square: git compares every file of a changed folder with every
/// name it is asked about.
#[test]
fn a_folder_that_holds_more_notes_than_one_walk_takes_is_asked_as_a_folder() {
    for folder in ["notes/", ""] {
        let scratch = Scratch::new("kept-crowded");
        std::fs::create_dir_all(scratch.work.join(folder)).unwrap();
        let names: Vec<String> = (0..=MAX_DATED_PATHS)
            .map(|number| format!("{folder}{number}.md"))
            .collect();
        for name in &names {
            std::fs::write(scratch.work.join(name), "a note").unwrap();
        }
        scratch.git(&["add", "."]);
        scratch.git(&["commit", "-qm", "notes"]);
        let written = scratch.git(&["rev-parse", "HEAD"]);
        scratch.commit("other.ts", "one");
        let notes: Vec<WantedPath> = names.iter().map(|name| code(name)).collect();
        let under = KeptDates::default()
            .dates_under(&Repository::at(&scratch.work), &notes, &|_, _, page| {
                panic!("{} notes were asked by name", page.len())
            })
            .unwrap()
            .unwrap();
        let dated = |date: &KeptDate| {
            date.as_ref()
                .is_some_and(|by| by.commit.as_str() == written)
        };
        assert!(under.dates.iter().all(dated));
    }
}

#[test]
fn a_large_ask_is_walked_512_at_a_time_on_four_threads_and_answered_in_order() {
    let scratch = Scratch::new("kept-chunks");
    let running = AtomicUsize::new(0);
    let most = AtomicUsize::new(0);
    let walks = AtomicUsize::new(0);
    let wanted = spread(5_000);
    let under = KeptDates::default()
        .dates_under(&Repository::at(&scratch.work), &wanted, &|_, _, chunk| {
            assert!(chunk.len() <= MAX_DATED_PATHS);
            let before = walks.fetch_add(1, Ordering::SeqCst);
            most.fetch_max(running.fetch_add(1, Ordering::SeqCst) + 1, Ordering::SeqCst);
            // The first ones stay until every thread there is has begun, and a fifth would have.
            if before < WALK_THREADS {
                let wait = |until: usize, longest: Duration| {
                    let started = Instant::now();
                    while walks.load(Ordering::SeqCst) < until && started.elapsed() < longest {
                        std::thread::sleep(Duration::from_millis(1));
                    }
                };
                wait(WALK_THREADS, Duration::from_secs(10));
                wait(WALK_THREADS + 1, Duration::from_millis(50));
            }
            let dates = chunk
                .iter()
                .map(|path| {
                    let (_, name) = path.key.rsplit_once('/').unwrap();
                    let number = name.trim_end_matches(".ts");
                    dated_by(number.parse().unwrap())
                })
                .collect();
            running.fetch_sub(1, Ordering::SeqCst);
            Ok(dates)
        })
        .unwrap()
        .unwrap();
    assert_eq!(walks.load(Ordering::SeqCst), 10);
    assert_eq!(most.load(Ordering::SeqCst), WALK_THREADS);
    for (number, date) in under.dates.iter().enumerate() {
        assert_eq!(date.as_ref().unwrap().commit, commit_id(number));
    }
}

#[test]
fn a_walk_that_fails_leaves_its_paths_undated_and_the_answer_unkept() {
    let scratch = Scratch::new("kept-failed-walk");
    let repository = Repository::at(&scratch.work);
    let kept = KeptDates::default();
    let failed = kept
        .dates_under(&repository, &many("src", 2), &|_, _, _| {
            Err(GitReadError::Failed {
                subcommand: "log".to_string(),
                message: "stopped".to_string(),
            })
        })
        .unwrap()
        .unwrap();
    assert!(failed.history.is_none() && failed.dates.iter().all(Option::is_none));
    let read = kept
        .dates_under(&repository, &many("src", 2), &one_commit_dates_all)
        .unwrap()
        .unwrap();
    assert!(read.history.is_some() && read.dates.iter().all(Option::is_some));
}
