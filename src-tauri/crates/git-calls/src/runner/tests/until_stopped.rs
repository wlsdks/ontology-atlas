//! The run of a commit, which its hooks may hold for as long as they need and a person ends.

use super::*;
use crate::test_git::a_turn;
use crate::test_support::Scratch;

/// The hook sleeps past the clock that ends every other run of this thread.
#[cfg(unix)]
#[test]
fn a_run_a_person_may_stop_is_ended_by_no_clock() {
    let scratch = Scratch::new("until-stopped-slow");
    scratch.hook("pre-commit", "sleep 2");
    std::fs::write(scratch.work.join("one.md"), "changed").unwrap();
    let programs = scratch.work.join(".git/stand-ins");
    std::fs::create_dir_all(&programs).unwrap();
    let _short = stand_in::install(&programs, Duration::from_millis(500));
    let commit = ["commit", "-qm", "slow", "--", "one.md"];
    let run = run_git_until_stopped(&a_turn(), &scratch.work, &commit, b"", &|| false);
    let Ok(StoppableRun::Finished(run)) = run else {
        panic!("{run:?}");
    };
    assert!(run.success, "{}", run.stderr);
    assert_eq!(scratch.git(&["log", "-1", "--format=%s"]), "slow");
}

/// A start the system holds reaches neither the run's own look at the stop nor its end.
#[test]
fn a_stop_answers_though_the_run_never_starts() {
    let given_up = Arc::new(AtomicBool::new(false));
    let (release, held) = mpsc::channel::<()>();
    let (seen, told) = mpsc::channel();
    let flag = Arc::clone(&given_up);
    let looks = std::cell::Cell::new(0);
    let stop = || looks.replace(looks.get() + 1) >= 2;
    let ended = answered_until(&stop, &given_up, move || {
        let _ = held.recv();
        let _ = seen.send(flag.load(Ordering::Relaxed));
        Ok(())
    });
    assert!(matches!(ended, Err(GitRunError::Stopped)), "{ended:?}");
    drop(release);
    assert!(told.recv().unwrap(), "a git that starts now is ended");
}

#[test]
fn a_run_stopped_before_it_began_starts_nothing() {
    let scratch = Scratch::new("until-stopped-before");
    let args = ["branch", "made"];
    let run = run_git_until_stopped(&a_turn(), &scratch.work, &args, b"", &|| true);
    assert!(matches!(run, Ok(StoppableRun::Stopped)));
    assert_eq!(scratch.git(&["branch", "--list", "made"]), "");
}

/// `hook` holds a commit until the caller stops it. Whether a commit was made then depends on the
/// hook, and that is the caller's to ask; no lock is left either way.
#[cfg(unix)]
#[track_caller]
fn stops_in(hook: &str, records: bool) {
    let scratch = Scratch::new(&format!("until-stopped-{hook}"));
    scratch.hook(hook, "echo $$ > .git/hook-pid\nexec sleep 60");
    std::fs::write(scratch.work.join("one.md"), "changed").unwrap();
    let before = scratch.git(&["rev-parse", "HEAD"]);
    let holds = || std::fs::read_to_string(scratch.work.join(".git").join("hook-pid"));

    let run = run_git_until_stopped(
        &a_turn(),
        &scratch.work,
        &["commit", "-F", "-", "--", "one.md"],
        "제목\n".as_bytes(),
        &|| holds().is_ok_and(|pid| pid.ends_with('\n')),
    );

    assert!(matches!(run, Ok(StoppableRun::Stopped)));
    let pid = holds().unwrap().trim().parse().unwrap();
    let ended = std::time::Instant::now();
    // It is ended by now; the system may still have to collect it.
    while machine_calls::signal::process_is_signallable(pid) {
        assert!(
            ended.elapsed() < Duration::from_secs(10),
            "the hook outlived the stop"
        );
        std::thread::sleep(Duration::from_millis(20));
    }
    assert_eq!(scratch.locks(), Vec::<String>::new());
    assert_eq!(scratch.git(&["rev-parse", "HEAD"]) != before, records);
    if records {
        assert_eq!(scratch.git(&["log", "-1", "--format=%s"]), "제목");
    }
    // Another program's Git works right away.
    scratch.hook(hook, "exit 0");
    scratch.commit("two.md", "two");
}

#[cfg(unix)]
#[test]
fn a_commit_stopped_in_its_hook_leaves_no_process_no_lock_and_no_commit() {
    stops_in("pre-commit", false);
}

#[cfg(unix)]
#[test]
fn a_commit_stopped_after_it_was_made_is_still_there() {
    stops_in("post-commit", true);
}

/// A fetch nobody pressed that meets a remote which never answers.
#[cfg(unix)]
#[track_caller]
fn fetch_of_a_silent_remote(
    label: &str,
    longest: Duration,
    stop: &dyn Fn() -> bool,
) -> (Result<StoppableRun, String>, Duration) {
    let scratch = Scratch::new(label);
    let programs = scratch.work.join(".git/stand-ins");
    std::fs::create_dir_all(&programs).unwrap();
    let real = std::env::var("PATH").unwrap();
    let body = format!(
        "PATH='{real}'\nfor word in \"$@\"; do [ \"$word\" = fetch ] && sleep 60; done\nexec git \"$@\""
    );
    test_git_settings::write_stand_in(&programs.join("git"), &body);
    let _git = stand_in::install(&programs, Duration::from_mins(1));
    let began = Instant::now();
    let args = ["fetch", "origin"];
    let run = run_network_git_until(&a_turn(), &scratch.work, &args, longest, stop);
    (run, began.elapsed())
}

#[cfg(unix)]
#[test]
fn a_fetch_nobody_pressed_ends_when_it_is_told_to() {
    let began = Instant::now();
    let stop = || began.elapsed() > Duration::from_millis(500);
    let (run, took) = fetch_of_a_silent_remote("fetch-stopped", Duration::from_mins(1), &stop);
    assert!(matches!(run, Ok(StoppableRun::Stopped)), "{run:?}");
    assert!(took < Duration::from_secs(20), "{took:?}");
}

#[cfg(unix)]
#[test]
fn a_fetch_nobody_pressed_is_given_up_at_its_time() {
    let (run, took) =
        fetch_of_a_silent_remote("fetch-given-up", Duration::from_millis(500), &|| false);
    let error = run.expect_err("the remote never answered");
    assert!(error.starts_with("git-network-timeout"), "{error}");
    assert!(took < Duration::from_secs(20), "{took:?}");
}
