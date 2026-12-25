//! Two commands of one repository, asked for as the page asks: on the blocking pool, through the
//! line of the app.
#![cfg(unix)]

use std::fs;
use std::future::Future;
use std::io::Read;
use std::net::{TcpListener, TcpStream};
use std::os::fd::OwnedFd;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::{Receiver, channel};
use std::task::{Context, Poll, Waker};
use std::time::{Duration, Instant};

use act_door::{Claim, Door, Turns};
use serde::Serialize;
use serde_json::{Value, json};
use tauri::async_runtime::{block_on, spawn};

use super::turn::git_commit_stop;
use crate::app_shell::act_door::{CutShort, finish_work};
use crate::blocking;
use crate::git::PageIndexes;
use crate::git::end_runs;
use crate::git::remote::{git_fetch, git_pull, git_set_remote};
use crate::git::repository_changes::repository_changes;
use crate::git::repository_commit::git_commit_chosen;
use crate::git::repository_commit::running::{Doing, Wait, Waiting, wait_around};
use crate::git::snapshot::git_push_only;
use crate::git::test_support::Scratch;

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
    let hook = format!("touch .git/hook-runs; {}", Scratch::until(".git/go-on"));
    scratch.hook("pre-commit", &hook);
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
    let shown = json!(repository_changes(&scratch.vault(), &PageIndexes::default()).unwrap());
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

fn one(doing: Doing, behind: Doing) -> Wait {
    let behind = Some(behind);
    Wait {
        waiting: vec![Waiting { doing, behind }],
    }
}

/// A commit that is held in its hook, and a pull that was pressed meanwhile.
fn a_pull_behind_a_commit(scratch: &Scratch) -> (Receiver<Value>, Receiver<Result<Value, String>>) {
    hold_in_a_hook(scratch);
    let committed = answered(commit(scratch));
    wait_for(&scratch.work.join(".git/hook-runs"));
    let pulled = answered(async_answer(git_pull(scratch.vault())));
    let early = pulled.recv_timeout(LONG_ENOUGH_TO_PULL);
    assert!(early.is_err(), "it ran beside the commit: {early:?}");
    assert_eq!(wait_around(&scratch.work), one(Doing::Pull, Doing::Commit));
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
    assert_eq!(block_on(git_commit_stop(scratch.vault())), Ok(true));
    assert_eq!(committed.recv_timeout(HUNG).unwrap()["state"], "stopped");
    pulled.recv_timeout(HUNG).unwrap().unwrap();
    assert_eq!(scratch.git(&["log", "-1", "--format=%s"]), "theirs");
}

#[test]
fn a_commit_stopped_while_it_waits_answers_before_the_turn_is_free() {
    let scratch = behind_with_an_edit("turn-stop-waiting");
    let held = Turns::of_the_app()
        .wait([Claim::repository(&scratch.work)])
        .unwrap();
    let committed = answered(commit(&scratch));
    let until = Instant::now() + HUNG;
    let waits = Wait {
        waiting: vec![Waiting {
            doing: Doing::Commit,
            behind: None,
        }],
    };
    while wait_around(&scratch.work) != waits {
        assert!(Instant::now() < until, "the commit never waited");
        std::thread::yield_now();
    }
    assert_eq!(block_on(git_commit_stop(scratch.vault())), Ok(true));
    let stopped = committed.recv_timeout(HUNG).unwrap();
    assert_eq!(stopped, json!({ "state": "stopped", "stillStaged": [] }));
    assert_eq!(wait_around(&scratch.work), Wait::NONE);
    assert_eq!(scratch.git(&["log", "-1", "--format=%s"]), "one");
    drop(held);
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

/// The limit of a quit is over while the hook still runs.
#[test]
fn a_quit_ends_the_commit_it_cannot_wait_for_and_leaves_the_repository_as_it_was() {
    let scratch = behind_with_an_edit("turn-quit-ends");
    let pid = scratch.work.join(".git/hook-pid");
    let body = "echo $$ > .git/hook-pid.new; mv .git/hook-pid.new .git/hook-pid; exec sleep 60";
    scratch.hook("pre-commit", body);
    let before = scratch.git(&["rev-parse", "HEAD"]);
    let mut committing = Box::pin(commit(&scratch));
    let mut context = Context::from_waker(Waker::noop());
    assert_eq!(committing.as_mut().poll(&mut context), Poll::Pending);
    wait_for(&pid);
    let door = Door::without_a_log(Turns::of_the_app());
    let cut_short = finish_work(&door, Duration::from_millis(10), end_runs());
    assert_eq!(cut_short, CutShort::NOTHING);
    assert_eq!(block_on(committing)["state"], "stopped");
    let hook = fs::read_to_string(&pid).unwrap();
    let runs = std::process::Command::new("kill")
        .args(["-0", hook.trim()])
        .output();
    assert!(!runs.unwrap().status.success(), "the hook goes on");
    assert_eq!(scratch.git(&["rev-parse", "HEAD"]), before);
    assert_eq!(scratch.git(&["status", "--porcelain"]), "M one.md");
    assert!(!scratch.work.join(".git/index.lock").exists());
}

fn push(scratch: &Scratch) -> impl Future<Output = Result<Value, String>> + use<> {
    let head = scratch.git(&["rev-parse", "HEAD"]);
    let follows = Some("origin/main".to_string());
    async_answer(git_push_only(
        scratch.vault(),
        "main".to_string(),
        head,
        follows,
        false,
    ))
}

/// No commit waits for a remote that does not answer, whatever asked it; what else asks the remote
/// or names another one does.
#[test]
fn a_commit_goes_through_beside_a_remote_that_does_not_answer() {
    let scratch = behind_with_an_edit("turn-silent-remote");
    let file = scratch.work.join("one.md");
    for doing in [Doing::Fetch, Doing::Pull, Doing::Push] {
        let remote = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("git://{}/silent.git", remote.local_addr().unwrap());
        scratch.git(&["remote", "set-url", "origin", &address]);
        let asked = match doing {
            Doing::Fetch => answered(async_answer(git_fetch(scratch.vault()))),
            Doing::Pull => answered(async_answer(git_pull(scratch.vault()))),
            _ => answered(push(&scratch)),
        };
        let asking = remote.accept().unwrap();

        fs::write(&file, format!("beside {doing:?}\n")).unwrap();
        let committed = answered(commit(&scratch)).recv_timeout(HUNG);
        assert_eq!(committed.unwrap()["state"], "committed", "{doing:?}");

        let elsewhere = scratch.vault();
        let named = answered(async_answer(git_set_remote(elsewhere, address)));
        let until = Instant::now() + HUNG;
        while wait_around(&scratch.work) != one(Doing::Settings, doing) {
            assert!(Instant::now() < until, "{:?}", wait_around(&scratch.work));
            std::thread::yield_now();
        }
        drop((asking, remote));
        let failed = asked.recv_timeout(HUNG).unwrap();
        assert!(failed.is_err() || failed.unwrap()["pushed"] == false);
        named.recv_timeout(HUNG).unwrap().unwrap();
    }
}

/// `origin` over a connection, each of which it counts: a person may have to sign in for every one.
fn counted_origin(scratch: &Scratch) -> Arc<AtomicUsize> {
    let folder = scratch.git(&["remote", "get-url", "origin"]);
    let remote = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("git://{}/origin.git", remote.local_addr().unwrap());
    scratch.git(&["remote", "set-url", "origin", &address]);
    let connections = Arc::new(AtomicUsize::new(0));
    let count = Arc::clone(&connections);
    std::thread::spawn(move || {
        for connection in remote.incoming() {
            count.fetch_add(1, Ordering::Relaxed);
            serve(connection.unwrap(), &folder);
        }
    });
    connections
}

/// `git daemon` for one connection: `<length>git-<service> <path>\0host=<host>\0\0<protocol>\0`.
fn serve(mut connection: TcpStream, folder: &str) {
    let mut length = [0; 4];
    connection.read_exact(&mut length).unwrap();
    let length = usize::from_str_radix(std::str::from_utf8(&length).unwrap(), 16).unwrap();
    let mut asked = vec![0; length - 4];
    connection.read_exact(&mut asked).unwrap();
    let asked = String::from_utf8(asked).unwrap();
    let service = asked.split(' ').next().unwrap();
    let protocol = asked.split('\0').find(|word| word.starts_with("version="));
    let answers = OwnedFd::from(connection.try_clone().unwrap());
    let served = std::process::Command::new("git")
        .args([service.strip_prefix("git-").unwrap(), folder])
        .env("GIT_PROTOCOL", protocol.unwrap_or_default())
        .stdin(OwnedFd::from(connection))
        .stdout(answers)
        .status();
    served.unwrap();
}

#[test]
fn a_fetch_a_pull_and_a_push_connect_once_each() {
    let scratch = behind_with_an_edit("turn-one-connection");
    let connections = counted_origin(&scratch);
    let count = || connections.swap(0, Ordering::Relaxed);
    let theirs = scratch.git(&["rev-parse", "origin/main"]);
    scratch.git(&["update-ref", "refs/remotes/origin/main", "HEAD"]);

    block_on(git_fetch(scratch.vault())).unwrap();
    assert_eq!(count(), 1, "fetch");
    assert_eq!(scratch.git(&["rev-parse", "origin/main"]), theirs);

    scratch.git(&["update-ref", "refs/remotes/origin/main", "HEAD"]);
    block_on(git_pull(scratch.vault())).unwrap();
    assert_eq!(count(), 1, "pull");
    assert_eq!(scratch.git(&["rev-parse", "HEAD"]), theirs);

    scratch.commit("two.md", "mine");
    assert_eq!(block_on(push(&scratch)).unwrap()["pushed"], true);
    assert_eq!(count(), 1, "push");
}
