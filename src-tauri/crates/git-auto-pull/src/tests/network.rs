use std::io::{Read, Write};
use std::net::TcpListener;
use std::os::unix::fs::PermissionsExt;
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
    assert_eq!(world.read().asked_at, Some(at));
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

/// It keeps none of origin's branches apart from its own.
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
    let checking = json!({ "kind": "checking", "before": null });
    assert_eq!(world.state(), checking, "origin never answered");
    assert_eq!(world.read().asked_at, None);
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
         echo 'warning: of a setting' >&2; echo 'fatal: no such luck' >&2; exit 1; }}\ndone\nexec git \"$@\"",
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
    world.switch(true);
    world.after_minutes(0);
    assert_eq!(world.state()["kind"], "sign-in");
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
fn a_lock_another_fetch_holds_is_tried_again_in_a_minute_and_an_old_one_is_named() {
    let world = World::switched_on("auto-pull-ref-lock");
    let (folder, asked) = listening(&world, "");
    let _git = installed(&folder);
    let after = world.others_push(&[("a.md", "changed\n")]);
    let lock = world.work.join(".git/refs/remotes/origin/main.lock");
    fs::write(&lock, "").unwrap();
    date(&lock, world.time());
    world.after_minutes(0);
    let checking = json!({ "kind": "checking", "before": null });
    assert_eq!(world.state(), checking);
    assert_eq!(world.need_kinds(), Vec::<Value>::new());
    world.after_minutes(1);
    assert_eq!(count(&asked), 2);
    world.after_minutes(10);
    assert_eq!(count(&asked), 3);
    let because = json!({ "kind": "lock-left", "file": lock });
    assert_eq!(world.state()["because"], because);
    world.after_minutes(1);
    assert_eq!(count(&asked), 3, "an old one is not tried each minute");
    fs::remove_file(&lock).unwrap();
    world.after_minutes(10);
    assert_eq!(world.main(), after);
}

/// `world` as Atlas that gives origin these moments.
fn in_a_hurry(world: &mut World, longest: [Duration; 3]) {
    let clock = Arc::clone(&world.clock);
    let clock = move || Moment::at_epoch_ms(clock.load(Ordering::SeqCst)).unwrap();
    let data = world.dir.join("app");
    let nobody = Box::new(|_: &Path| None);
    let clock = Box::new(clock);
    world.pull = AutoPull::by_clock(Some(&data), world.door.clone(), nobody, clock, longest);
}

#[test]
fn a_fetch_that_is_too_slow_gets_longer_twice_and_then_a_person_is_told() {
    let mut world = World::switched_on("auto-pull-too-slow");
    let (folder, asked) = listening(&world, "exec sleep 60;");
    let _git = installed(&folder);
    let longest = [100, 400, 1_600].map(Duration::from_millis);
    in_a_hurry(&mut world, longest);
    for longest in longest {
        assert_ne!(world.state()["kind"], "stopped");
        let began = std::time::Instant::now();
        world.after_minutes(10);
        let took = began.elapsed();
        assert!(took >= longest, "{took:?} for {longest:?}");
        let kind = world.state()["kind"].clone();
        assert!(kind == "no-answer" || kind == "stopped", "{kind}");
    }
    assert_eq!(world.state()["because"]["kind"], "too-slow");
    assert_eq!(world.need_kinds(), ["stopped"]);
    world.after_minutes(60);
    assert_eq!(count(&asked), 3, "it takes the line for nothing");
    world.asks();
    world.after_minutes(1);
    assert_eq!(count(&asked), 4);
}

/// The other repository is checked while the first still waits for its origin.
#[test]
fn a_slow_origin_holds_up_no_other_repository() {
    let mut world = World::switched_on("auto-pull-beside");
    let second = world.dir.join("second");
    git_in(&world.dir, &["clone", "-q", "origin.git", "second"]);
    let url = git_in(&second, &["remote", "get-url", "origin"]);
    let of_second = repository_folder(&second);
    let agreed = Agreed::on(&second, "main", &url);
    assert!(world.pull.switch(&of_second, Some(&agreed)));
    in_a_hurry(&mut world, [Duration::from_secs(30); 3]);
    // It takes the call and says nothing, which a stand-in cannot do for a check on another thread.
    let silent = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}/a.git", silent.local_addr().unwrap());
    world.git(&["config", "remote.origin.url", &address]);
    world.switch(true);
    let runtime = tokio::runtime::Builder::new_current_thread()
        .build()
        .unwrap();
    let _in_it = runtime.enter();
    world.pull.begin(true);
    let until = |is_so: &dyn Fn() -> bool| {
        let began = std::time::Instant::now();
        while !is_so() {
            assert!(began.elapsed() < Duration::from_secs(20), "held up");
            std::thread::sleep(Duration::from_millis(10));
        }
    };
    let _call = silent.accept().unwrap();
    world.opens(second);
    world.pull.begin(true);
    until(&|| world.pull.standings().of(&of_second).asked_at.is_some());
    let first = repository_folder(&world.work);
    assert!(
        !world.pull.standings().begins(&first, true),
        "it still asks"
    );
    // A press ends it at once.
    let began = std::time::Instant::now();
    drop(
        world
            .turns
            .wait(claims_of(&world.work, Part::Remote))
            .unwrap(),
    );
    assert!(began.elapsed() < Duration::from_secs(10));
}

/// The fetch is refused, and one in a terminal still brings `main` along.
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

/// Another Git took the index as the merge started.
#[test]
fn a_lock_met_on_the_way_is_no_refusal() {
    let world = World::switched_on("auto-pull-met-lock");
    let (folder, tried) = (world.dir.join("met"), world.dir.join("tried"));
    fs::create_dir_all(&folder).unwrap();
    let real = std::env::var("PATH").unwrap();
    let body = format!(
        "PATH='{real}'\nfor word in \"$@\"; do\n[ \"$word\" = merge ] && [ ! -e '{0}' ] && {{ \
         touch '{0}'; echo \"fatal: Unable to create '{1}/.git/index.lock': File exists.\" >&2; \
         exit 128; }}\ndone\nexec git \"$@\"",
        tried.display(),
        world.work.display()
    );
    test_git_settings::write_stand_in(&folder.join("git"), &body);
    let _git = installed(&folder);
    let after = world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(0);
    assert_eq!(world.state(), json!({ "kind": "moment", "commits": 1 }));
    world.after_minutes(1);
    assert_eq!(world.main(), after);
}

/// The reflog is read last: the stand-in switches once the third look has its answer.
#[test]
fn a_folder_that_leaves_main_right_before_the_move_keeps_its_new_branch() {
    let world = World::switched_on("auto-pull-leaves");
    let (folder, looks) = (world.dir.join("leaves"), world.dir.join("looks"));
    fs::create_dir_all(&folder).unwrap();
    let real = std::env::var("PATH").unwrap();
    let body = format!(
        "PATH='{real}'\nfor word in \"$@\"; do\nif [ \"$word\" = -g ]; then git \"$@\"; echo x >> '{0}'\n\
         [ $(grep -c x '{0}') = 3 ] && git -C '{1}' switch -q -c mine; exit 0; fi\ndone\n\
         exec git \"$@\"",
        looks.display(),
        world.work.display()
    );
    test_git_settings::write_stand_in(&folder.join("git"), &body);
    let _git = installed(&folder);
    let before = world.main();
    world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(0);
    assert_eq!(world.git(&["rev-parse", "mine"]), before);
    assert_eq!(world.main(), before);
}

/// Runs `test`, which is ignored, again with the settings of a person's own.
fn with_settings(settings: &Path, test: &str) {
    let ran = Command::new(std::env::current_exe().unwrap())
        .args([test, "--ignored", "--exact", "--nocapture"])
        .env("ATLAS_TEST_GIT_SETTINGS", settings)
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&ran.stdout);
    let wrong = String::from_utf8_lossy(&ran.stderr);
    assert!(
        ran.status.success() && said.contains("1 passed"),
        "{said}{wrong}"
    );
}

/// As Git LFS is set up: for the person, whose program loads what a commit names.
#[test]
fn a_file_that_a_filter_of_the_persons_writes_waits_for_a_pull() {
    let dir = TestFolder::canonical("auto-pull-filter");
    let (settings, ran) = (dir.join("settings"), dir.join("ran"));
    let named = format!(
        "[filter \"big\"]\n\tsmudge = \"touch '{}'; cat\"\n\tclean = cat\n",
        ran.display()
    );
    fs::write(&settings, named).unwrap();
    with_settings(&settings, "tests::network::a_filtered_file_waits");
    assert!(!ran.exists(), "the program ran");
}

#[test]
#[ignore = "another test starts it"]
fn a_filtered_file_waits() {
    let world = World::switched_on("auto-pull-filtered");
    let plain = world.others_push(&[(".gitattributes", "*.bin filter=big\n")]);
    world.after_minutes(0);
    assert_eq!(world.main(), plain, "no such file came");
    world.others_push(&[("x.bin", "big\n")]);
    world.after_minutes(10);
    let in_way = json!({ "kind": "in-way", "file": null, "commits": 1 });
    assert_eq!((world.main(), world.state()), (plain, in_way));
}

/// By Git's own trace of what it starts.
#[test]
fn a_move_starts_no_maintenance() {
    let dir = TestFolder::canonical("auto-pull-trace");
    let (settings, trace) = (dir.join("settings"), dir.join("trace"));
    let named = format!("[trace2]\n\teventTarget = {}\n", trace.display());
    fs::write(&settings, named).unwrap();
    with_settings(&settings, "tests::network::both_kinds_of_a_move");
    let trace = fs::read_to_string(&trace).unwrap();
    // A push of the test cleans up at the origin: only what a move started counts.
    let runs: Vec<Value> = trace
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    let is_move = |run: &&Value| {
        let args = run["argv"].to_string();
        run["event"] == "start"
            && (args.contains("--no-overwrite-ignore") || args.contains("--upload-pack=git"))
    };
    let moves: Vec<&str> = (runs.iter().filter(is_move))
        .map(|run| run["sid"].as_str().unwrap())
        .collect();
    assert_eq!(moves.len(), 2);
    for run in runs.iter().filter(|run| run["event"] == "child_start") {
        let is_of_a_move = moves
            .iter()
            .any(|sid| run["sid"].as_str().unwrap().starts_with(sid));
        assert!(
            !(is_of_a_move && run["argv"].to_string().contains("maintenance")),
            "{run}"
        );
    }
}

#[test]
#[ignore = "another test starts it"]
fn both_kinds_of_a_move() {
    let world = World::switched_on("auto-pull-traced");
    world.git(&["config", "maintenance.auto", "true"]);
    let after = world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(0);
    assert_eq!(world.main(), after);
    world.git(&["switch", "-q", "-c", "mine"]);
    let after = world.others_push(&[("a.md", "again\n")]);
    world.after_minutes(10);
    assert_eq!(world.main(), after);
}

/// The stand-in switches as the merge starts, after the last look.
#[test]
fn a_merge_that_moved_another_branch_is_not_told_as_a_move_of_main() {
    let world = World::switched_on("auto-pull-switched-at-merge");
    let (folder, switched) = (world.dir.join("switches"), world.dir.join("switched"));
    fs::create_dir_all(&folder).unwrap();
    let real = std::env::var("PATH").unwrap();
    let body = format!(
        "PATH='{real}'\nfor word in \"$@\"; do\n[ \"$word\" = merge ] && [ ! -e '{0}' ] && {{ \
         touch '{0}'; git -C '{1}' switch -q -c mine; }}\ndone\nexec git \"$@\"",
        switched.display(),
        world.work.display()
    );
    test_git_settings::write_stand_in(&folder.join("git"), &body);
    let _git = installed(&folder);
    let before = world.main();
    let after = world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(0);
    assert_eq!(
        (world.main(), world.git(&["rev-parse", "mine"])),
        (before, after.clone())
    );
    let lines = world.move_lines();
    assert_eq!(lines.len(), 2, "{lines:?}");
    assert_eq!(lines[1]["became"], "auto-pull-nothing-to-move", "{lines:?}");
    assert_ne!(world.state()["kind"], "brought");
    assert_eq!(world.read().moves.len(), 0);
    world.after_minutes(1);
    assert_eq!(world.main(), after, "by its name now");
}

/// `main` is open nowhere, and comes to stand for the open branch once the third look asked its last.
#[test]
fn a_main_that_comes_to_stand_for_the_open_branch_leaves_that_one_alone() {
    let world = World::switched_on("auto-pull-late-alias");
    world.git(&["switch", "-q", "-c", "mine"]);
    let (folder, looks) = (world.dir.join("aliases"), world.dir.join("looks"));
    fs::create_dir_all(&folder).unwrap();
    let real = std::env::var("PATH").unwrap();
    let body = format!(
        "PATH='{real}'\nfor word in \"$@\"; do\nif [ \"$word\" = --get-url ]; then git \"$@\"; echo x >> '{0}'\n\
         [ $(grep -c x '{0}') = 3 ] && git -C '{1}' symbolic-ref refs/heads/main refs/heads/mine; \
         exit 0; fi\ndone\nexec git \"$@\"",
        looks.display(),
        world.work.display()
    );
    test_git_settings::write_stand_in(&folder.join("git"), &body);
    let _git = installed(&folder);
    world.others_push(&[("a.md", "changed\n")]);
    let before = everything_in(&world.work).0;
    let mine = world.git(&["rev-parse", "mine"]);
    world.after_minutes(0);
    assert!(count(&looks) >= 3);
    assert_eq!(world.git(&["rev-parse", "mine"]), mine);
    assert_eq!(world.git(&["status", "--porcelain"]), "");
    assert_eq!(everything_in(&world.work).0, before);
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
    let (folder, asked) = listening(&world, "");
    let _git = installed(&folder);
    world.after_minutes(0);
    assert_eq!(count(&asked), 1);
    assert_eq!(world.state(), json!({ "kind": "current" }));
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

/// Git does not say what the name stands for that a fetch would write.
#[test]
fn a_check_that_did_not_reach_origin_is_never_told_as_up_to_date() {
    let world = World::switched_on("auto-pull-guard-error");
    world.after_minutes(0);
    let answered = world.read().asked_at;
    assert_eq!(world.state(), json!({ "kind": "current" }));
    let (folder, asked) = (world.dir.join("breaks"), world.dir.join("asked"));
    fs::create_dir_all(&folder).unwrap();
    fs::write(&asked, "").unwrap();
    let real = std::env::var("PATH").unwrap();
    let body = format!(
        "PATH='{real}'\nfor word in \"$@\"; do\n[ \"$word\" = fetch ] && echo x >> '{}'\n\
         [ \"$word\" = symbolic-ref ] && {{ echo 'fatal: broken' >&2; exit 128; }}\ndone\n\
         exec git \"$@\"",
        asked.display()
    );
    test_git_settings::write_stand_in(&folder.join("git"), &body);
    let git = installed(&folder);
    world.after_minutes(10);
    let checking = json!({ "kind": "checking", "before": { "kind": "current" } });
    assert_eq!(world.state(), checking);
    assert_eq!(world.need_kinds(), Vec::<Value>::new());
    world.after_minutes(1);
    world.after_minutes(1);
    let unread = json!({ "kind": "stopped", "because": { "kind": "unread" }, "commits": 0 });
    assert_eq!(world.state(), unread);
    assert_eq!(world.need_kinds(), ["stopped"]);
    assert_eq!((world.read().asked_at, count(&asked)), (answered, 0));
    drop(git);
    world.after_minutes(1);
    assert_eq!(world.state(), json!({ "kind": "current" }));
    assert_eq!(world.read().asked_at, Some(world.time()));
}

/// The person's own Fetch or Push is at the remote as the check is due.
#[test]
fn a_check_that_found_the_remote_taken_is_not_told_as_up_to_date() {
    let world = World::switched_on("auto-pull-remote-taken");
    world.after_minutes(0);
    let answered = world.read().asked_at;
    let taken = world.turns.wait(claims_of(&world.work, Part::Remote));
    world.after_minutes(10);
    let checking = json!({ "kind": "checking", "before": { "kind": "current" } });
    assert_eq!(world.state(), checking);
    assert_eq!(world.read().asked_at, answered);
    drop(taken);
    world.after_minutes(1);
    assert_eq!(world.state(), json!({ "kind": "current" }));
}

/// A folder with a `git` that does not say how the repository stands while the second path is there: the
/// page's own read asks the same.
fn silenced(world: &World) -> (PathBuf, PathBuf) {
    let (folder, silent) = (world.dir.join("silent"), world.dir.join("is-silent"));
    fs::create_dir_all(&folder).unwrap();
    let real = std::env::var("PATH").unwrap();
    let body = format!(
        "PATH='{real}'\nfor word in \"$@\"; do\n\
         [ \"$word\" = for-each-ref ] && [ -e '{}' ] && exit 128\ndone\nexec git \"$@\"",
        silent.display()
    );
    test_git_settings::write_stand_in(&folder.join("git"), &body);
    (folder, silent)
}

/// Git does not say how the repository stands, and so no check of origin began either.
#[test]
fn a_look_without_an_answer_is_not_told_as_up_to_date() {
    let world = World::switched_on("auto-pull-unread-look");
    world.after_minutes(0);
    let answered = world.read().asked_at;
    let (folder, silent) = silenced(&world);
    let _git = installed(&folder);
    let after_silent_minutes = |minutes: i64| {
        fs::write(&silent, "").unwrap();
        world.after_minutes(minutes);
        fs::remove_file(&silent).unwrap();
        world.state()
    };
    let checking = json!({ "kind": "checking", "before": { "kind": "current" } });
    assert_eq!(after_silent_minutes(10), checking);
    assert_eq!(after_silent_minutes(1), checking);
    assert_eq!(after_silent_minutes(1)["because"]["kind"], "unread");
    assert_eq!(world.read().asked_at, answered);
    world.after_minutes(1);
    assert_eq!(world.state(), json!({ "kind": "current" }));
}

/// What came in stays known, but not as the newest that origin has.
#[test]
fn a_check_that_did_not_reach_origin_after_a_move_is_told_as_one_under_way() {
    let world = World::switched_on("auto-pull-brought-unasked");
    let (folder, silent) = silenced(&world);
    let _git = installed(&folder);
    world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(0);
    let brought = world.state();
    assert_eq!(brought["kind"], "brought");
    let checking = json!({ "kind": "checking", "before": brought });

    let taken = world.turns.wait(claims_of(&world.work, Part::Remote));
    world.after_minutes(10);
    assert_eq!(world.state(), checking, "a press is at the remote");
    drop(taken);
    world.after_minutes(1);
    assert_eq!(world.state(), brought);

    // Without something new the fetch would take no lock.
    let after = world.others_push(&[("a.md", "again\n")]);
    let lock = world.work.join(".git/refs/remotes/origin/main.lock");
    fs::write(&lock, "").unwrap();
    world.clock.fetch_add(10 * MINUTE, Ordering::SeqCst);
    date(&lock, world.time());
    world.after_minutes(0);
    assert_eq!(world.state(), checking, "another Git holds the lock");
    fs::remove_file(&lock).unwrap();
    world.after_minutes(1);
    let brought = world.state();
    assert_eq!((world.main(), &brought["kind"]), (after, &json!("brought")));

    fs::write(&silent, "").unwrap();
    world.after_minutes(1);
    fs::remove_file(&silent).unwrap();
    let checking = json!({ "kind": "checking", "before": brought });
    assert_eq!(world.state(), checking, "Git did not answer");
}

/// A folder of Git's that nobody may write in, until this goes: a test folder cannot be removed else.
struct Unwritable(PathBuf);

impl Unwritable {
    fn new(world: &World, folder: &str) -> Self {
        let folder = world.work.join(folder);
        fs::set_permissions(&folder, fs::Permissions::from_mode(0o555)).unwrap();
        Self(folder)
    }
}

impl Drop for Unwritable {
    fn drop(&mut self) {
        let _ = fs::set_permissions(&self.0, fs::Permissions::from_mode(0o755));
    }
}

/// As `sudo git fetch` leaves it. Git names a lock there too, which nobody holds.
#[test]
fn a_branch_of_origins_that_cannot_be_written_is_told_and_not_tried_each_minute() {
    let world = World::switched_on("auto-pull-unwritable-origin");
    let (folder, asked) = listening(&world, "");
    let _git = installed(&folder);
    let after = world.others_push(&[("a.md", "changed\n")]);
    let unwritable = Unwritable::new(&world, ".git/refs/remotes/origin");
    world.after_minutes(0);
    let state = world.state();
    assert_eq!(state["because"]["kind"], "origin-refused", "{state}");
    let said = state["because"]["said"].as_str().unwrap();
    assert!(said.ends_with("main.lock': Permission denied"), "{said}");
    assert_eq!(world.need_kinds(), ["stopped"]);
    world.after_minutes(1);
    assert_eq!(count(&asked), 1);
    drop(unwritable);
    world.after_minutes(9);
    assert_eq!((count(&asked), world.main()), (2, after));
}

/// `main` cannot be moved, for a reason that a wait does not end.
#[track_caller]
fn cannot_be_moved(world: &World, folder: &str) {
    let after = world.others_push(&[("a.md", "changed\n")]);
    world.git(&["fetch", "-q", "origin"]);
    let before = world.main();
    let unwritable = Unwritable::new(world, folder);
    world.after_minutes(0);
    let state = world.state();
    assert_eq!(state["because"]["kind"], "git-refused", "{state}");
    let said = state["because"]["said"].as_str().unwrap();
    assert!(said.ends_with(".lock': Permission denied"), "{said}");
    assert_eq!(world.need_kinds(), ["stopped"]);
    let tried = world.move_lines().len();
    world.after_minutes(1);
    assert_eq!((world.move_lines().len(), world.main()), (tried, before));
    drop(unwritable);
    world.asks();
    world.after_minutes(1);
    assert_eq!(world.main(), after);
}

#[test]
fn a_main_that_cannot_be_written_is_told_and_not_tried_each_minute() {
    let world = World::switched_on("auto-pull-unwritable-main");
    world.git(&["switch", "-q", "-c", "mine"]);
    cannot_be_moved(&world, ".git/refs/heads");
}

#[test]
fn an_open_main_whose_git_folder_cannot_be_written_is_told_as_well() {
    let world = World::switched_on("auto-pull-unwritable-git");
    cannot_be_moved(&world, ".git");
}

/// The end of Git's line of a lock is the system's, in the language of the run.
#[test]
fn git_speaks_english_of_a_lock_as_it_fetches_and_as_it_moves() {
    let world = World::switched_on("auto-pull-english");
    let (folder, heard) = (world.dir.join("hears"), world.dir.join("heard"));
    fs::create_dir_all(&folder).unwrap();
    let real = std::env::var("PATH").unwrap();
    let body = format!(
        "PATH='{real}'\nfor word in \"$@\"; do\ncase \"$word\" in fetch|merge) \
         echo \"$word $LC_ALL\" >> '{}';; esac\ndone\nexec git \"$@\"",
        heard.display()
    );
    test_git_settings::write_stand_in(&folder.join("git"), &body);
    let _git = installed(&folder);
    world.others_push(&[("a.md", "changed\n")]);
    world.after_minutes(0);
    world.git(&["switch", "-q", "-c", "mine"]);
    let after = world.others_push(&[("a.md", "again\n")]);
    world.after_minutes(10);
    assert_eq!(world.main(), after);
    let heard = fs::read_to_string(&heard).unwrap();
    assert_eq!(heard, "fetch C\nmerge C\nfetch C\nfetch C\n");
}

/// The person's push says that they are signed in, and nothing of what origin has.
#[test]
fn a_push_after_a_refused_sign_in_has_origin_asked_at_once() {
    let world = World::switched_on("auto-pull-push-signs-in");
    let (folder, signed_in) = (world.dir.join("programs"), world.dir.join("signed-in"));
    fs::create_dir_all(&folder).unwrap();
    let real = std::env::var("PATH").unwrap();
    let body = format!(
        "PATH='{real}'\n[ -e '{}' ] && exec git upload-pack '{}'\n\
         echo 'git@host.example: Permission denied (publickey).' >&2\nexit 255",
        signed_in.display(),
        world.dir.join("origin.git").display()
    );
    test_git_settings::write_stand_in(&folder.join("ssh"), &body);
    let _ssh = installed(&folder);
    world.git(&["config", "remote.origin.url", "git@host.example:a/b.git"]);
    world.switch(true);
    fs::write(&signed_in, "").unwrap();
    world.after_minutes(0);
    assert_eq!(world.state()["kind"], "current", "{}", world.state());
    fs::remove_file(&signed_in).unwrap();
    world.after_minutes(10);
    assert_eq!(world.state()["kind"], "sign-in", "{}", world.state());

    let after = world.others_push(&[("a.md", "changed\n")]);
    fs::write(&signed_in, "").unwrap();
    let pushed = "refs/remotes/origin/mine";
    world.git(&["update-ref", "--create-reflog", pushed, "HEAD"]);
    let later = Moment::at_epoch_ms(world.time().epoch_ms() + 1_000).unwrap();
    date(&world.work.join(".git/logs").join(pushed), later);
    world.after_minutes(1);
    assert_eq!(world.state()["kind"], "brought", "{}", world.state());
    assert_eq!(world.main(), after);
}
