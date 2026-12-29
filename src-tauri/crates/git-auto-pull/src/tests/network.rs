use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::atomic::AtomicUsize;

use git_calls::running::Part;
use git_calls::turn::claims_of;

use super::*;

/// A folder with a `git` that notes each fetch, and is else the real one.
fn listening(world: &World, then: &str) -> (PathBuf, PathBuf) {
    let (folder, asked) = (world.dir.join("stand-ins"), world.dir.join("asked"));
    fs::create_dir_all(&folder).unwrap();
    fs::write(&asked, "").unwrap();
    let real = std::env::var("PATH").unwrap();
    let body = format!(
        "PATH='{real}'\nfor word in \"$@\"; do\n\
         if [ \"$word\" = fetch ]; then echo \"$*\" >> '{}'; {then} fi\ndone\nexec git \"$@\"",
        asked.display()
    );
    test_git_settings::write_stand_in(&folder.join("git"), &body);
    (folder, asked)
}

fn installed(folder: &Path) -> impl Drop {
    git_calls::test_git::stand_in::install(folder, Duration::from_mins(1))
}

fn count(asked: &Path) -> usize {
    fs::read_to_string(asked).unwrap().lines().count()
}

#[test]
fn origin_is_asked_seven_times_in_an_hour_for_all_worktrees_and_never_while_it_is_off() {
    let mut world = World::new("auto-pull-network");
    let (folder, asked) = listening(&world, "");
    let _git = installed(&folder);
    let hour = |world: &World| {
        for minute in 0..=60 {
            world.after_minutes(minute.min(1));
        }
    };
    hour(&world);
    assert_eq!(count(&asked), 0, "it is off");

    let feat = world.dir.join("feat");
    world.git(&[
        "worktree",
        "add",
        "-q",
        "-b",
        "feat/x",
        feat.to_str().unwrap(),
    ]);
    world.switch(true);
    world.read();
    world.opens(feat);
    world.switch(true);
    world.read();
    hour(&world);
    assert_eq!(count(&asked), 7);
    for line in fs::read_to_string(&asked).unwrap().lines() {
        for word in ["--no-write-fetch-head", "--no-prune", "--no-prune-tags"] {
            assert!(line.contains(word), "{line}");
        }
    }
    let is_noted = |folder: &str| world.work.join(folder).join("FETCH_HEAD").exists();
    assert!(!is_noted(".git") && !is_noted(".git/worktrees/feat"));
}

#[test]
fn another_programs_fetch_stands_for_the_next_ten_minutes() {
    let world = World::switched_on("auto-pull-fetched");
    let (folder, asked) = listening(&world, "");
    let _git = installed(&folder);
    let after = world.others_push(&[("a.md", "changed\n")]);
    world.git(&["fetch", "-q", "origin"]);
    let note = world.work.join(".git/FETCH_HEAD");
    let fetched_at = UNIX(world.time());
    let file = fs::File::options().append(true).open(&note).unwrap();
    file.set_modified(fetched_at).unwrap();
    let noted = fs::read(&note).unwrap();
    for minute in 0..10 {
        world.after_minutes(minute.min(1));
    }
    assert_eq!(count(&asked), 0);
    assert_eq!(world.main(), after, "what it brought came in all the same");
    let at = Moment::at_epoch_ms(confined_files::epoch_milliseconds(fetched_at)).unwrap();
    assert_eq!(world.state()["askedAt"], serde_json::to_value(at).unwrap());
    world.after_minutes(1);
    assert_eq!(count(&asked), 1);
    assert_eq!(fs::read(&note).unwrap(), noted);
}

#[expect(non_snake_case, reason = "it reads as the clock it stands for")]
fn UNIX(at: Moment) -> SystemTime {
    let since = Duration::from_millis(u64::try_from(at.epoch_ms()).unwrap());
    SystemTime::UNIX_EPOCH + since
}

/// Asked once, told as a refused sign-in, and not asked again until somebody's own fetch went through.
#[track_caller]
fn refuses(world: &World, attempts: &dyn Fn() -> usize) {
    world.after_minutes(0);
    assert_eq!(world.state()["kind"], "sign-in", "{}", world.state());
    assert_eq!(world.need_kinds(), ["sign-in"]);
    let once = attempts();
    assert!(once > 0);
    for _ in 0..60 {
        world.after_minutes(1);
    }
    assert_eq!(attempts(), once, "it was asked again");

    // The person's own fetch, once they signed in.
    let after = world.others_push(&[("a.md", "changed\n")]);
    let origin = world.dir.join("origin.git");
    let origin = origin.to_str().unwrap();
    world.git(&["config", "remote.origin.url", origin]);
    world.git(&["fetch", "-q", "origin"]);
    let note = world.work.join(".git/FETCH_HEAD");
    let file = fs::File::options().append(true).open(note).unwrap();
    file.set_modified(UNIX(world.time()) + Duration::from_secs(1))
        .unwrap();
    world.after_minutes(1);
    assert_eq!(world.main(), after);
    assert_eq!(world.need_kinds(), Vec::<Value>::new());
}

/// A web server that wants a sign-in, how often it was asked, and its address.
fn web_server() -> (String, Arc<AtomicUsize>) {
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
fn a_key_refused_over_ssh_is_asked_for_once() {
    let world = World::switched_on("auto-pull-ssh");
    let (folder, asked) = (world.dir.join("programs"), world.dir.join("asked-ssh"));
    fs::create_dir_all(&folder).unwrap();
    fs::write(&asked, "").unwrap();
    let body = format!(
        "echo x >> '{}'\necho 'git@host.example: Permission denied (publickey).' >&2\nexit 255",
        asked.display()
    );
    test_git_settings::write_stand_in(&folder.join("ssh"), &body);
    let _ssh = installed(&folder);
    world.git(&["config", "remote.origin.url", "git@host.example:a/b.git"]);
    refuses(&world, &|| count(&asked));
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

/// What a mirror gets lands on the person's own branches.
#[test]
fn an_origin_that_writes_over_local_branches_is_never_asked() {
    let world = World::switched_on("auto-pull-mirror");
    world.git(&[
        "config",
        "--add",
        "remote.origin.fetch",
        "+refs/heads/*:refs/heads/*",
    ]);
    let (folder, asked) = listening(&world, "");
    let _git = installed(&folder);
    world.after_minutes(0);
    world.after_minutes(10);
    assert_eq!(count(&asked), 0);
    assert_eq!(world.state()["because"]["kind"], "writes-over-branches");
}

#[test]
fn a_press_that_waits_for_the_remote_ends_the_ask_and_goes_first() {
    let world = World::switched_on("auto-pull-press");
    let (folder, asked) = listening(&world, "exec sleep 60;");
    let _git = installed(&folder);
    let (turns, work) = (world.turns.clone(), world.work.clone());
    let presses = std::thread::spawn(move || {
        while count(&asked) == 0 {
            std::thread::sleep(Duration::from_millis(5));
        }
        let pressed = std::time::Instant::now();
        let _turn = turns.wait(claims_of(&work, Part::Remote)).unwrap();
        pressed.elapsed()
    });
    world.after_minutes(0);
    let waited = presses.join().unwrap();
    assert!(waited < Duration::from_secs(10), "{waited:?}");
    assert_eq!(world.need_kinds(), Vec::<Value>::new());
    assert_eq!(world.state()["kind"], "current");
}

#[test]
fn a_move_git_refuses_is_told_and_not_tried_again() {
    let world = World::switched_on("auto-pull-refused");
    let (folder, tried) = (world.dir.join("refuses"), world.dir.join("tried"));
    fs::create_dir_all(&folder).unwrap();
    fs::write(&tried, "").unwrap();
    let real = std::env::var("PATH").unwrap();
    let body = format!(
        "PATH='{real}'\nfor word in \"$@\"; do\n[ \"$word\" = merge ] && {{ echo x >> '{}'; \
         echo 'fatal: no such luck' >&2; exit 1; }}\ndone\nexec git \"$@\"",
        tried.display()
    );
    test_git_settings::write_stand_in(&folder.join("git"), &body);
    let git = installed(&folder);
    let before = world.main();
    world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(0);
    let because = json!({ "kind": "git-refused", "said": "fatal: no such luck" });
    let stopped = json!({ "kind": "stopped", "because": because, "commits": 1 });
    assert_eq!((world.main(), world.state()), (before, stopped.clone()));
    world.after_minutes(1);
    assert_eq!((count(&tried), world.state()), (1, stopped));
    drop(git);
    let after = world.others_push(&[("b.md", "more\n")]);
    world.after_minutes(10);
    assert_eq!(world.main(), after);
}

const HELPED: &str = "tests::network::a_helper_is_told_that_nobody_is_there";

/// Run again with settings of a person's own, which name a helper that has no sign-in.
#[test]
fn a_helper_of_the_persons_own_is_told_that_nobody_is_there_to_ask() {
    let dir = TestFolder::canonical("auto-pull-helper");
    let (helper, settings, heard) = (dir.join("helper"), dir.join("settings"), dir.join("heard"));
    let body = format!(
        "echo \"$1 $(git config credential.interactive) $GIT_TERMINAL_PROMPT [$GIT_ASKPASS]\" >> '{}'",
        heard.display()
    );
    test_git_settings::write_stand_in(&helper, &body);
    let named = format!("[credential]\n\thelper = \"!'{}'\"\n", helper.display());
    fs::write(&settings, named).unwrap();
    let ran = Command::new(std::env::current_exe().unwrap())
        .args([HELPED, "--ignored", "--exact", "--nocapture"])
        .env("ATLAS_TEST_GIT_SETTINGS", &settings)
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&ran.stdout);
    assert!(ran.status.success(), "{said}");
    let heard = fs::read_to_string(&heard).unwrap();
    assert_eq!(heard, "get false 0 []\n");
}

#[test]
#[ignore = "another test starts it"]
fn a_helper_is_told_that_nobody_is_there() {
    let world = World::switched_on("auto-pull-helped");
    let (address, _) = web_server();
    world.git(&["config", "remote.origin.url", &address]);
    world.after_minutes(0);
    assert_eq!(world.state()["kind"], "sign-in");
}
