//! Two commands of one repository, asked for as the page asks: on the blocking pool, through the
//! line of the app.
#![cfg(unix)]

use std::fs;
use std::future::Future;
use std::net::TcpListener;
use std::path::Path;
use std::sync::mpsc::{Receiver, channel};
use std::task::{Context, Poll, Waker};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{Value, json};
use tauri::async_runtime::{block_on, spawn};

use super::git_commit_stop;
use crate::blocking;
use crate::git::remote::{git_fetch, git_pull};
use crate::git::repository_changes::git_repository_changes;
use crate::git::repository_commit::git_commit_chosen;
use crate::git::repository_commit::running::{Doing, Wait, wait_around};
use crate::git::test_support::Scratch;
use act_door::{Claim, Turns};

/// Longer than a pull of one file here takes.
const LONG_ENOUGH_TO_PULL: Duration = Duration::from_secs(2);
const HUNG: Duration = Duration::from_secs(25);

/// One edited file, and a commit of somebody else at `origin` that is not here yet.
fn behind_with_an_edit(name: &str) -> Scratch {
    let scratch = Scratch::new(name);
    scratch.add_origin();
    scratch.git(&["push", "--quiet", "-u", "origin", "main"]);
    scratch.commit("theirs.md", "theirs");
    scratch.git(&["push", "--quiet", "origin", "main"]);
    scratch.git(&["reset", "--quiet", "--hard", "HEAD~1"]);
    fs::write(scratch.work.join("one.md"), "mine\n").unwrap();
    scratch
}

/// The hook runs until [`go_on`].
fn hold_in_a_hook(scratch: &Scratch) {
    let hook = "touch .git/hook-runs; while [ ! -e .git/go-on ]; do sleep 0.02; done";
    scratch.hook("pre-commit", hook);
}

fn go_on(scratch: &Scratch) {
    fs::write(scratch.work.join(".git/go-on"), "").unwrap();
}

fn wait_for(file: &Path) {
    let until = Instant::now() + HUNG;
    while !file.exists() {
        assert!(Instant::now() < until, "the hook never ran");
        std::thread::yield_now();
    }
}

fn commit(scratch: &Scratch) -> impl Future<Output = Value> + Send + use<> {
    let shown = json!(git_repository_changes(scratch.vault()).unwrap());
    let files = serde_json::from_value(shown["rows"].clone()).unwrap();
    let (subject, branch) = ("Mine".to_string(), Some("main".to_string()));
    let answer = git_commit_chosen(scratch.vault(), subject, None, branch, files);
    async { json!(answer.await.unwrap()) }
}

async fn async_answer<T: Serialize>(
    command: impl Future<Output = Result<T, String>>,
) -> Result<Value, String> {
    command.await.map(|answer| json!(answer))
}

fn answered<T: Send + 'static>(work: impl Future<Output = T> + Send + 'static) -> Receiver<T> {
    let (sender, receiver) = channel();
    spawn(async move {
        let _ = sender.send(work.await);
    });
    receiver
}

/// A commit that is held in its hook, and a pull that was pressed meanwhile.
fn a_pull_behind_a_commit(scratch: &Scratch) -> (Receiver<Value>, Receiver<Result<Value, String>>) {
    hold_in_a_hook(scratch);
    let committed = answered(commit(scratch));
    wait_for(&scratch.work.join(".git/hook-runs"));
    let pulled = answered(async_answer(git_pull(scratch.vault())));
    let early = pulled.recv_timeout(LONG_ENOUGH_TO_PULL);
    assert!(early.is_err(), "it ran beside the commit: {early:?}");
    let told = Wait {
        waiting: vec![Doing::Pull],
        behind: Some(Doing::Commit),
    };
    assert_eq!(wait_around(&scratch.work), told);
    (committed, pulled)
}

#[test]
fn a_pull_pressed_during_a_commit_runs_after_it() {
    let scratch = behind_with_an_edit("turn-pull-after-commit");
    let (committed, pulled) = a_pull_behind_a_commit(&scratch);
    go_on(&scratch);
    assert_eq!(committed.recv_timeout(HUNG).unwrap()["state"], "committed");
    let pulled = pulled.recv_timeout(HUNG).unwrap().unwrap();
    assert_eq!(pulled["changedFiles"], 1, "{pulled}");
    assert_eq!(scratch.git(&["log", "-1", "--format=%s", "HEAD^1"]), "Mine");
    assert!(scratch.work.join("theirs.md").exists());
    assert_eq!(wait_around(&scratch.work), Wait::NONE);
}

#[test]
fn stop_ends_the_commit_that_a_pull_waits_for() {
    let scratch = behind_with_an_edit("turn-stop-before-pull");
    let (committed, pulled) = a_pull_behind_a_commit(&scratch);
    assert_eq!(git_commit_stop(scratch.vault()), Ok(true));
    assert_eq!(committed.recv_timeout(HUNG).unwrap()["state"], "stopped");
    pulled.recv_timeout(HUNG).unwrap().unwrap();
    assert_eq!(scratch.git(&["log", "-1", "--format=%s"]), "theirs");
}

#[test]
fn a_quit_waits_for_the_commit_and_begins_no_pull() {
    let scratch = behind_with_an_edit("turn-quit");
    hold_in_a_hook(&scratch);
    // Asked on this thread, whose own count of what runs the quit below reads.
    let mut committing = Box::pin(commit(&scratch));
    let mut context = Context::from_waker(Waker::noop());
    assert_eq!(committing.as_mut().poll(&mut context), Poll::Pending);
    wait_for(&scratch.work.join(".git/hook-runs"));
    blocking::close();
    let refused = block_on(git_pull(scratch.vault()));
    assert_eq!(refused.map(|_| ()), Err("app-closing".to_string()));
    assert_eq!(
        blocking::drain(Instant::now()),
        1,
        "the commit is under way"
    );
    go_on(&scratch);
    assert_eq!(blocking::drain(Instant::now() + HUNG), 0);
    assert_eq!(scratch.git(&["log", "-1", "--format=%s"]), "Mine");
}

/// Nobody waits for a remote that does not answer, neither behind a Fetch nor behind a Pull.
#[test]
fn a_remote_that_does_not_answer_holds_no_turn() {
    let scratch = behind_with_an_edit("turn-silent-remote");
    let remote = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("git://{}/silent.git", remote.local_addr().unwrap());
    scratch.git(&["remote", "set-url", "origin", &address]);
    let fetched = answered(async_answer(git_fetch(scratch.vault())));
    let pulled = answered(async_answer(git_pull(scratch.vault())));
    let asking = [(); 2].map(|()| remote.accept().unwrap());
    let turn = Turns::of_the_app().now([Claim::repository(&scratch.work)]);
    assert!(turn.is_ok(), "{:?}", turn.err());
    drop((asking, remote, turn));
    assert!(fetched.recv_timeout(HUNG).unwrap().is_err());
    assert!(pulled.recv_timeout(HUNG).unwrap().is_err());
}
