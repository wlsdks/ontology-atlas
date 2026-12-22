//! A run with input and no deadline, which only its caller ends.

use super::*;
use crate::git::test_support::Scratch;

/// Finished runs only; a run nobody stops must never answer that it was stopped.
fn finished(run: Result<StoppableRun, String>) -> GitRun {
    match run.expect("git runs") {
        StoppableRun::Finished(run) => run,
        StoppableRun::Stopped => panic!("nothing stopped the run"),
    }
}

#[test]
fn a_run_reads_its_input_whole_and_sees_it_end() {
    let scratch = Scratch::new("until-stopped-input");
    let body = "line\n".repeat(60_000);
    std::fs::write(scratch.work.join("body"), &body).unwrap();
    let expected = scratch.git(&["hash-object", "--no-filters", "body"]);

    let args = ["hash-object", "--stdin"];
    let run = finished(run_git_until_stopped(
        &scratch.work,
        &args,
        body.as_bytes(),
        &|| false,
    ));
    assert_eq!(run.stdout.trim(), expected);

    let run = finished(run_git_until_stopped(&scratch.work, &args, b"", &|| false));
    assert!(run.success, "an empty input ends at once: {}", run.stderr);
}

#[test]
fn a_run_git_refuses_is_finished_and_not_stopped() {
    let scratch = Scratch::new("until-stopped-refused");
    let args = ["rev-parse", "--verify", "no-such-commit"];
    let run = finished(run_git_until_stopped(&scratch.work, &args, b"", &|| false));
    assert!(!run.success);
    assert!(run.stderr.starts_with("fatal:"), "{}", run.stderr);
}

#[test]
fn a_run_stopped_before_it_began_starts_nothing() {
    let scratch = Scratch::new("until-stopped-before");
    let args = ["branch", "made"];
    let run = run_git_until_stopped(&scratch.work, &args, b"", &|| true);
    assert!(matches!(run, Ok(StoppableRun::Stopped)));
    assert_eq!(scratch.git(&["branch", "--list", "made"]), "");
}

/// `hook` holds a commit until the caller stops it. Whether a commit was made then depends on the
/// hook, and that is the caller's to ask; no lock is left either way.
#[cfg(unix)]
#[track_caller]
fn stops_in(hook: &str, records: bool) {
    let scratch = Scratch::new(&format!("until-stopped-{hook}"));
    scratch.hook(hook, "echo $$ > .git/hook-pid\nexec sleep 600");
    std::fs::write(scratch.work.join("one.md"), "changed").unwrap();
    let before = scratch.git(&["rev-parse", "HEAD"]);
    let holds = || std::fs::read_to_string(scratch.work.join(".git").join("hook-pid"));

    let run = run_git_until_stopped(
        &scratch.work,
        &["commit", "-F", "-", "--", "one.md"],
        "제목\n".as_bytes(),
        &|| holds().is_ok_and(|pid| pid.ends_with('\n')),
    );

    assert!(matches!(run, Ok(StoppableRun::Stopped)));
    let pid = holds().unwrap().trim().parse().unwrap();
    let ended = std::time::Instant::now();
    // It is ended by now; the system may still have to collect it.
    while crate::child_process::signal::process_is_signallable(pid) {
        assert!(
            ended.elapsed() < std::time::Duration::from_secs(10),
            "the hook outlived the stop"
        );
        std::thread::sleep(std::time::Duration::from_millis(20));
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
