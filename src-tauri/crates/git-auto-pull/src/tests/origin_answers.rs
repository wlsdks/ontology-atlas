//! What `origin` and Git answer, with no program in the place of `git`: these run on Windows as well.

use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::atomic::AtomicUsize;

use super::*;

#[expect(non_snake_case, reason = "it reads as the clock it stands for")]
pub(super) fn UNIX(at: Moment) -> SystemTime {
    let since = Duration::from_millis(u64::try_from(at.epoch_ms()).unwrap());
    SystemTime::UNIX_EPOCH + since
}

/// Asked once, told as a refused sign-in, and not asked again until somebody's own fetch went through.
#[track_caller]
pub(super) fn refuses(world: &World, attempts: &dyn Fn() -> usize) {
    world.switch(true);
    world.after_minutes(0);
    assert_eq!(world.state()["kind"], "sign-in", "{}", world.state());
    assert_eq!(world.need_kinds(), ["sign-in"]);
    let once = attempts();
    assert!(once > 0);
    for _ in 0..60 {
        world.after_minutes(1);
    }
    assert_eq!(attempts(), once, "it was asked again");

    // One of another remote says nothing of this sign-in.
    let after = world.others_push(&[("a.md", "changed\n")]);
    let origin = world.dir.join("origin.git");
    world.git(&["fetch", "-q", origin.to_str().unwrap(), "main"]);
    let note = world.work.join(".git/FETCH_HEAD");
    let later = || Moment::at_epoch_ms(world.time().epoch_ms() + 1_000).unwrap();
    date(&note, later());
    world.after_minutes(1);
    assert_eq!(attempts(), once, "another remote's fetch ended the pause");
    assert_eq!(world.state()["kind"], "sign-in");

    // The person asks for it, and it is refused again.
    world.read();
    world.asks();
    world.after_minutes(1);
    let twice = attempts();
    assert!(twice > once, "a press was not heard");
    world.after_minutes(10);
    assert_eq!(attempts(), twice);

    // The person's own fetch, once they signed in, as Git notes it.
    let url = world.git(&["remote", "get-url", "origin"]);
    let url = url.trim_end_matches(".git");
    fs::write(&note, format!("{after}\t\tbranch 'main' of {url}\n")).unwrap();
    world.git(&["update-ref", "refs/remotes/origin/main", &after]);
    date(&note, later());
    world.after_minutes(1);
    assert_eq!(world.main(), after);
    assert_eq!(world.need_kinds(), Vec::<Value>::new());
}

/// A web server that wants a sign-in, how often it was asked, and its address.
pub(super) fn web_server() -> (String, Arc<AtomicUsize>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}/a/b.git", listener.local_addr().unwrap());
    let asked = Arc::new(AtomicUsize::new(0));
    let counts = Arc::clone(&asked);
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { return };
            let _ = stream.read(&mut [0; 4096]);
            counts.fetch_add(1, Ordering::SeqCst);
            let _ = stream.write_all(
                b"HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"x\"\r\n\
                  Content-Length: 0\r\nConnection: close\r\n\r\n",
            );
        }
    });
    (address, asked)
}

#[test]
fn a_sign_in_refused_over_the_web_is_asked_for_once() {
    let world = World::switched_on("auto-pull-web");
    let (address, asked) = web_server();
    world.git(&["config", "remote.origin.url", &address]);
    refuses(&world, &|| asked.load(Ordering::SeqCst));
}

#[test]
fn an_origin_that_is_not_there_is_asked_again_each_ten_minutes_and_dates_from_the_first() {
    let world = World::switched_on("auto-pull-no-answer");
    let origin = world.dir.join("origin.git");
    let away = world.dir.join("away.git");
    fs::rename(&origin, &away).unwrap();
    world.after_minutes(0);
    let since = serde_json::to_value(world.time()).unwrap();
    let told = json!({ "kind": "no-answer", "sinceAt": since });
    assert_eq!(world.state(), told);
    world.after_minutes(10);
    assert_eq!(world.state(), told);
    assert_eq!(world.need_kinds(), Vec::<Value>::new());
    fs::rename(&away, &origin).unwrap();
    world.after_minutes(10);
    assert_eq!(world.state()["kind"], "current");
}

/// A branch that came along would have a `push --force-with-lease` of the person's pass over commits they
/// never saw.
#[test]
fn only_the_branch_of_the_switch_is_fetched_whatever_else_origin_has() {
    let world = World::new("auto-pull-one-branch");
    git_in(&world.others, &["push", "-q", "origin", "main:fix"]);
    world.git(&["fetch", "-q", "origin"]);
    // `fix` is in the way of `fix/one`, and origin's `v1` is another one.
    git_in(&world.others, &["push", "-q", "origin", ":fix"]);
    git_in(&world.others, &["push", "-q", "origin", "main:fix/one"]);
    world.git(&["tag", "v1"]);
    let seen = "+refs/heads/*:refs/remotes/seen/*";
    world.git(&["config", "--add", "remote.origin.fetch", seen]);
    world.git(&["config", "remote.origin.tagOpt", "--tags"]);
    let after = world.others_push(&[("a.md", "changed\n")]);
    git_in(&world.others, &["tag", "v1"]);
    git_in(&world.others, &["tag", "v2"]);
    git_in(&world.others, &["push", "-q", "origin", "v1", "v2"]);
    let others = || {
        let refs = world.git(&["for-each-ref"]);
        let is_other = |line: &&str| !line.ends_with("/main") && !line.ends_with("/HEAD");
        refs.lines()
            .filter(is_other)
            .map(String::from)
            .collect::<Vec<_>>()
    };
    let before = others();
    world.switch(true);
    world.after_minutes(0);
    assert_eq!(world.main(), after);
    assert_eq!(world.state()["kind"], "brought", "{}", world.state());
    assert_eq!(world.need_kinds(), Vec::<Value>::new());
    assert_eq!(others(), before);
    let seen = world.git(&["for-each-ref", "refs/remotes/seen"]);
    assert_eq!(seen, "");
}

/// Told with Git's own line, and never as a line that is down or as a branch origin has not.
#[test]
fn an_answer_that_cannot_be_kept_is_told_as_it_is() {
    let world = World::switched_on("auto-pull-in-the-way");
    world.git(&["update-ref", "-d", "refs/remotes/origin/main"]);
    world.git(&["update-ref", "refs/remotes/origin/main/one", "HEAD"]);
    let after = world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(0);
    let state = world.state();
    assert_eq!(state["because"]["kind"], "origin-refused", "{state}");
    let said = state["because"]["said"].as_str().unwrap();
    assert!(said.contains("origin/main"), "{said}");
    assert_eq!(world.need_kinds(), ["stopped"]);
    world.git(&["update-ref", "-d", "refs/remotes/origin/main/one"]);
    world.after_minutes(10);
    assert_eq!(world.main(), after);
}

/// `fetch.bundleURI` of the repository names a server of its own.
#[test]
fn no_other_address_than_origins_is_asked() {
    let world = World::switched_on("auto-pull-bundle");
    let (address, asked) = web_server();
    world.git(&["config", "fetch.bundleURI", &address]);
    world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(0);
    world.git(&["switch", "-q", "-c", "mine"]);
    let after = world.others_push(&[("a.md", "again\n")]);
    world.after_minutes(10);
    assert_eq!(world.main(), after);
    assert_eq!(asked.load(Ordering::SeqCst), 0);
}

#[test]
fn a_repository_with_its_own_way_to_connect_is_not_asked_and_needs_nobody() {
    let world = World::switched_on("auto-pull-own-ssh");
    world.git(&["config", "core.sshCommand", "ssh -i second"]);
    let after = world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(0);
    let cannot = json!({ "kind": "stopped", "because": { "kind": "cannot-ask" }, "commits": 0 });
    assert_eq!(world.state(), cannot);
    assert_eq!(world.need_kinds(), Vec::<Value>::new());
    world.git(&["fetch", "-q", "origin"]);
    world.after_minutes(1);
    assert_eq!(world.main(), after);
    assert_eq!(world.need_kinds(), Vec::<Value>::new());
}

/// By the words of the Git that this system has.
#[test]
fn a_lock_that_is_there_is_waited_for_and_an_old_one_is_named() {
    let world = World::switched_on("auto-pull-held-lock");
    let after = world.others_push(&[("a.md", "changed\n")]);
    let lock = world.work.join(".git/refs/remotes/origin/main.lock");
    fs::write(&lock, "").unwrap();
    date(&lock, world.time());
    world.after_minutes(0);
    let checking = json!({ "kind": "checking", "before": null });
    assert_eq!(world.state(), checking);
    world.after_minutes(11);
    let state = world.state();
    assert_eq!(state["because"]["kind"], "lock-left", "{state}");
    let named = state["because"]["file"].as_str().unwrap();
    assert!(named.ends_with("main.lock"), "{named}");
    fs::remove_file(&lock).unwrap();
    world.after_minutes(10);
    assert_eq!(world.main(), after);
}

/// A setting Git warns of beside every answer. It is an old one that many a person still has.
fn with_a_warning(label: &str) -> World {
    let world = World::switched_on(label);
    world.git(&["config", "core.fsyncObjectFiles", "true"]);
    world
}

#[test]
fn a_warning_of_git_beside_its_answer_keeps_origin_from_nothing() {
    let world = with_a_warning("auto-pull-warned-fetch");
    let after = world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(0);
    assert_eq!(world.main(), after);
    assert_eq!(world.read().asked_at, Some(world.time()));
}

#[test]
fn a_warning_of_git_beside_its_answer_holds_no_move_back() {
    let world = with_a_warning("auto-pull-warned-move");
    // Brought by the person, so that the move alone is what is tried here.
    let after = world.others_push(&[("a.md", "changed\n")]);
    world.git(&["fetch", "-q", "origin"]);
    world.after_minutes(0);
    assert_eq!(world.main(), after);
    assert_eq!(world.move_lines()[1]["became"], "done");
    assert_eq!(world.state()["kind"], "brought");
}

#[test]
fn a_warning_of_git_beside_its_answer_holds_no_move_by_name_back() {
    let world = with_a_warning("auto-pull-warned-name");
    world.git(&["switch", "-q", "-c", "mine"]);
    let after = world.others_push(&[("a.md", "changed\n")]);
    world.git(&["fetch", "-q", "origin"]);
    world.after_minutes(0);
    assert_eq!(world.main(), after);
    assert_eq!(world.move_lines()[1]["became"], "done");
}
