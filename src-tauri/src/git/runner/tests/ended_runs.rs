//! What a run with input reads, and what one ended at its deadline leaves.

use super::*;
use crate::git::test_support::Scratch;
#[cfg(unix)]
use crate::git::test_support::presses::a_turn;

#[test]
fn a_run_reads_its_input_whole_and_sees_it_end() {
    let scratch = Scratch::new("run-input");
    let body = "line\n".repeat(60_000);
    std::fs::write(scratch.work.join("body"), &body).unwrap();
    let expected = scratch.git(&["hash-object", "--no-filters", "body"]);

    let args = ["hash-object", "--stdin"];
    let run = run_git_with_input(&scratch.work, &args, body.as_bytes()).unwrap();
    assert_eq!(run.stdout_text().trim(), expected);

    let run = run_git_with_input(&scratch.work, &args, b"").unwrap();
    assert!(run.success(), "an empty input ends at once");
}

#[test]
fn a_run_git_refuses_is_an_answer_and_not_an_error() {
    let scratch = Scratch::new("run-refused");
    let run = run_git(&scratch.work, &["rev-parse", "--verify", "no-such-commit"]).unwrap();
    assert!(!run.success);
    assert!(run.stderr.starts_with("fatal:"), "{}", run.stderr);
}

/// `hook` holds a commit past its deadline. Whether a commit was made then depends on the hook, and
/// that is the caller's to ask; no lock is left either way.
#[cfg(unix)]
#[track_caller]
fn ends_in(hook: &str, records: bool) {
    let scratch = Scratch::new(&format!("ended-in-{hook}"));
    scratch.hook(hook, "echo $$ > .git/hook-pid\nexec sleep 60");
    std::fs::write(scratch.work.join("one.md"), "changed").unwrap();
    let before = scratch.git(&["rev-parse", "HEAD"]);

    let run = run_git_with_deadline(
        &a_turn(),
        &scratch.work,
        &["commit", "-m", "제목", "--", "one.md"],
        Duration::from_secs(3),
    );

    let error = run.map(|run| run.stderr).unwrap_err();
    assert!(error.starts_with("git-timeout:"), "{error}");
    let pid = std::fs::read_to_string(scratch.work.join(".git").join("hook-pid"));
    let pid = pid.expect("the hook ran").trim().parse().unwrap();
    let ended = std::time::Instant::now();
    // It is ended by now; the system may still have to collect it.
    while machine_calls::signal::process_is_signallable(pid) {
        assert!(
            ended.elapsed() < Duration::from_secs(10),
            "the hook outlived the deadline"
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
fn a_commit_ended_in_its_hook_leaves_no_process_no_lock_and_no_commit() {
    ends_in("pre-commit", false);
}

#[cfg(unix)]
#[test]
fn a_commit_ended_after_it_was_made_is_still_there() {
    ends_in("post-commit", true);
}
