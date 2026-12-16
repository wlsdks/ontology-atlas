use super::*;
use crate::git::test_support::Scratch;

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

fn dated_by(number: usize) -> Option<DatingCommit> {
    Some(DatingCommit {
        commit: commit_id(number),
        committed_at: "2026-12-01T00:00:00Z".to_string(),
    })
}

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
                None,
                &many("src", count),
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
            None,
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
    let ask = |scratch: &Scratch, known: Option<&str>| {
        kept.dates_under(
            &Repository::at(&scratch.work),
            known,
            &many("src", 1),
            &one_commit_dates_all,
        )
        .unwrap()
        .map(|under| under.history.unwrap())
    };
    let ids: Vec<String> = folders
        .iter()
        .map(|scratch| ask(scratch, None).unwrap())
        .collect();
    assert_eq!(kept.locked().len(), MAX_KEPT_REPOSITORIES);
    assert_eq!(ask(&folders[0], Some(&ids[0])), None, "the oldest is gone");
    assert_eq!(ask(&folders[4], Some(&ids[4])).as_ref(), Some(&ids[4]));
}

#[test]
fn a_large_ask_is_walked_512_at_a_time_on_at_most_four_threads_and_answered_in_order() {
    let scratch = Scratch::new("kept-chunks");
    let running = AtomicUsize::new(0);
    let most = AtomicUsize::new(0);
    let walks = AtomicUsize::new(0);
    let wanted = many("src", 5_000);
    let under = KeptDates::default()
        .dates_under(
            &Repository::at(&scratch.work),
            None,
            &wanted,
            &|_, _, chunk| {
                assert!(chunk.len() <= MAX_DATED_PATHS);
                walks.fetch_add(1, Ordering::SeqCst);
                most.fetch_max(running.fetch_add(1, Ordering::SeqCst) + 1, Ordering::SeqCst);
                let dates = chunk
                    .iter()
                    .map(|path| {
                        let number = path.key.trim_start_matches("src/").trim_end_matches(".ts");
                        dated_by(number.parse().unwrap())
                    })
                    .collect();
                running.fetch_sub(1, Ordering::SeqCst);
                Ok(dates)
            },
        )
        .unwrap()
        .unwrap();
    assert_eq!(walks.load(Ordering::SeqCst), 10);
    assert!(most.load(Ordering::SeqCst) <= WALK_THREADS);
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
        .dates_under(&repository, None, &many("src", 2), &|_, _, _| {
            Err(GitReadError::Failed {
                subcommand: "log".to_string(),
                message: "stopped".to_string(),
            })
        })
        .unwrap()
        .unwrap();
    assert!(failed.history.is_none() && failed.dates.iter().all(Option::is_none));
    let read = kept
        .dates_under(&repository, None, &many("src", 2), &one_commit_dates_all)
        .unwrap()
        .unwrap();
    assert!(read.history.is_some() && read.dates.iter().all(Option::is_some));
}
