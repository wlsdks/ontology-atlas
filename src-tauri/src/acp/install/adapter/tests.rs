use super::*;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc;
use std::time::Instant;

fn npx_launch(args: &[&str]) -> AcpLaunch {
    AcpLaunch {
        program: PathBuf::from("/usr/local/bin/npx"),
        args: args.iter().map(ToString::to_string).collect(),
        path_env: "/usr/local/bin".to_string(),
    }
}

/// A fetch the test releases by hand, so "while one is in flight" is a real state.
fn held_fetch(
    runs: &Arc<AtomicUsize>,
) -> (
    impl FnOnce() -> FetchOutcome + Send + 'static + use<>,
    mpsc::Sender<FetchOutcome>,
) {
    let (release, held) = mpsc::channel::<FetchOutcome>();
    let runs = Arc::clone(runs);
    let run = move || {
        runs.fetch_add(1, Ordering::SeqCst);
        held.recv()
            .unwrap_or_else(|_| Err(InstallError::failed("released without an outcome")))
    };
    (run, release)
}

fn waiters(fetches: &AdapterFetches, runtime_id: &str) -> usize {
    fetches
        .hold()
        .in_flight
        .get(runtime_id)
        .map_or(0, |job| job.waiters.load(Ordering::SeqCst))
}

fn wait_until(condition: impl Fn() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(5);
    while !condition() {
        assert!(Instant::now() < deadline, "condition never held");
        // A polling interval between condition reads, not a wait for a guessed duration.
        std::thread::sleep(Duration::from_millis(5));
    }
}

#[test]
fn a_second_request_joins_the_fetch_in_flight_instead_of_starting_another() {
    let fetches = AdapterFetches::default();
    let runs = Arc::new(AtomicUsize::new(0));
    let (run, release) = held_fetch(&runs);

    let first = {
        let fetches = fetches.clone();
        std::thread::spawn(move || fetches.ensure("claude-acp", || CacheCheck::Fetch, run))
    };
    wait_until(|| fetches.is_fetching("claude-acp"));

    let checks = Arc::new(AtomicUsize::new(0));
    let second = {
        let fetches = fetches.clone();
        let checks = Arc::clone(&checks);
        let runs = Arc::clone(&runs);
        std::thread::spawn(move || {
            fetches.ensure(
                "claude-acp",
                || {
                    checks.fetch_add(1, Ordering::SeqCst);
                    CacheCheck::Fetch
                },
                move || {
                    runs.fetch_add(1, Ordering::SeqCst);
                    Ok(())
                },
            )
        })
    };
    wait_until(|| waiters(&fetches, "claude-acp") == 2);
    assert!(
        !second.is_finished(),
        "the joining request must wait for the fetch in flight"
    );

    release.send(Ok(())).unwrap();
    assert_eq!(first.join().unwrap(), Ok(AdapterReadiness::Fetched));
    assert_eq!(second.join().unwrap(), Ok(AdapterReadiness::Fetched));
    assert_eq!(
        runs.load(Ordering::SeqCst),
        1,
        "two npx downloads of one adapter ran"
    );
    assert_eq!(
        checks.load(Ordering::SeqCst),
        0,
        "a joining request must not run the cache check, whose heal would delete the entry being written"
    );
    assert!(!fetches.is_fetching("claude-acp"));
}

#[test]
fn the_fetch_finishes_when_the_request_that_started_it_is_gone() {
    // The chat panel closing drops its pending request; the download it started keeps going.
    let fetches = AdapterFetches::default();
    let runs = Arc::new(AtomicUsize::new(0));
    let (run, release) = held_fetch(&runs);
    let finished = Arc::new(AtomicUsize::new(0));
    let finished_in_run = Arc::clone(&finished);
    let run = move || {
        let outcome = run();
        finished_in_run.fetch_add(1, Ordering::SeqCst);
        outcome
    };

    let abandoned = {
        let fetches = fetches.clone();
        std::thread::spawn(move || {
            let _ = fetches.ensure("codex-acp", || CacheCheck::Fetch, run);
        })
    };
    wait_until(|| fetches.is_fetching("codex-acp"));
    drop(abandoned);

    release.send(Ok(())).unwrap();
    wait_until(|| finished.load(Ordering::SeqCst) == 1);
    wait_until(|| !fetches.is_fetching("codex-acp"));
}

#[test]
fn a_runtime_the_session_start_refuses_never_fetches() {
    // A page bug or injected script could ask for any registry id; npm would then install an
    // unverified package with no cutoff and the app's whole environment.
    let fetches = AdapterFetches::default();
    for refused in ["agoragentic-acp", "amp-acp", "no-such-runtime"] {
        let answer = fetches.ensure(
            refused,
            move || panic!("the cache check heals on disk and must not run for {refused}"),
            move || panic!("must not fetch {refused}"),
        );
        assert_eq!(answer, Ok(AdapterReadiness::NotApplicable));
    }
}

#[test]
fn a_ready_cache_is_reused_without_a_fetch() {
    let fetches = AdapterFetches::default();
    let answer = fetches.ensure(
        "claude-acp",
        || CacheCheck::Ready,
        || panic!("must not fetch"),
    );
    assert_eq!(answer, Ok(AdapterReadiness::Ready));
    let answer = fetches.ensure(
        "claude-acp",
        || CacheCheck::NotApplicable,
        || panic!("must not fetch"),
    );
    assert_eq!(answer, Ok(AdapterReadiness::NotApplicable));
}

#[test]
fn a_failed_fetch_reaches_every_waiter_and_the_next_request_tries_again() {
    let fetches = AdapterFetches::default();
    let runs = Arc::new(AtomicUsize::new(0));
    let (run, release) = held_fetch(&runs);
    let first = {
        let fetches = fetches.clone();
        std::thread::spawn(move || fetches.ensure("claude-acp", || CacheCheck::Fetch, run))
    };
    wait_until(|| fetches.is_fetching("claude-acp"));
    let second = {
        let fetches = fetches.clone();
        std::thread::spawn(move || fetches.ensure("claude-acp", || CacheCheck::Fetch, || Ok(())))
    };
    wait_until(|| waiters(&fetches, "claude-acp") == 2);
    release
        .send(Err(InstallError::failed("npm error code ENOTFOUND")))
        .unwrap();
    let failure = Err(InstallError::failed("npm error code ENOTFOUND"));
    assert_eq!(first.join().unwrap(), failure);
    assert_eq!(second.join().unwrap(), failure);

    let retried = fetches.ensure("claude-acp", || CacheCheck::Fetch, || Ok(()));
    assert_eq!(
        retried,
        Ok(AdapterReadiness::Fetched),
        "a failure must not stick"
    );
}

#[test]
fn a_panicking_fetch_still_wakes_its_waiters() {
    let fetches = AdapterFetches::default();
    let answer = fetches.ensure("claude-acp", || CacheCheck::Fetch, || panic!("boom"));
    assert_eq!(answer, Err(InstallError::failed("the download panicked")));
    assert!(!fetches.is_fetching("claude-acp"));
}

#[test]
fn runtimes_fetch_independently() {
    let fetches = AdapterFetches::default();
    let runs = Arc::new(AtomicUsize::new(0));
    let (run, release) = held_fetch(&runs);
    let claude = {
        let fetches = fetches.clone();
        std::thread::spawn(move || fetches.ensure("claude-acp", || CacheCheck::Fetch, run))
    };
    wait_until(|| fetches.is_fetching("claude-acp"));
    let codex = fetches.ensure("codex-acp", || CacheCheck::Fetch, || Ok(()));
    assert_eq!(
        codex,
        Ok(AdapterReadiness::Fetched),
        "codex waited on claude's download"
    );
    release.send(Ok(())).unwrap();
    assert_eq!(claude.join().unwrap(), Ok(AdapterReadiness::Fetched));
}

#[test]
fn the_fetch_fills_the_entry_the_session_launches_from_and_runs_no_agent() {
    let launch = npx_launch(&[
        "-y",
        "--before=2026-11-23T11:15:03.788Z",
        "@agentclientprotocol/claude-agent-acp@0.110.0",
        "--acp",
    ]);
    assert_eq!(
        fetch_args(&launch).unwrap(),
        vec![
            "-y",
            "--before=2026-11-23T11:15:03.788Z",
            "--package=@agentclientprotocol/claude-agent-acp@0.110.0",
            "--",
            "node",
            "--version",
        ],
        "npx keys its cache by the spec; the hardening flags must stay and the adapter must not run"
    );
    let installed = AcpLaunch {
        program: PathBuf::from("/usr/local/bin/claude-agent-acp"),
        args: vec![],
        path_env: String::new(),
    };
    assert_eq!(
        fetch_args(&installed),
        None,
        "a global install has nothing to fetch"
    );
}

#[test]
fn only_a_download_or_a_healed_entry_asks_for_a_fetch() {
    assert_eq!(
        CacheCheck::from_preflight(&NpxCachePreflight::FirstDownload),
        CacheCheck::Fetch
    );
    assert_eq!(
        CacheCheck::from_preflight(&NpxCachePreflight::HealedBrokenEntry {
            reason: "bin-links-missing"
        }),
        CacheCheck::Fetch
    );
    assert_eq!(
        CacheCheck::from_preflight(&NpxCachePreflight::CacheReady),
        CacheCheck::Ready
    );
    for passthrough in [
        NpxCachePreflight::NotNpx,
        NpxCachePreflight::CacheUnknown,
        NpxCachePreflight::HealFailed {
            reason: "bin-links-missing",
            error: "denied".to_string(),
        },
    ] {
        assert_eq!(
            CacheCheck::from_preflight(&passthrough),
            CacheCheck::NotApplicable
        );
    }
}

#[test]
fn readiness_reaches_the_screen_under_its_serialized_name() {
    assert_eq!(
        serde_json::to_value(AdapterReadiness::NotApplicable).unwrap(),
        "not-applicable"
    );
    assert_eq!(
        serde_json::to_value(AdapterReadiness::Ready).unwrap(),
        "ready"
    );
    assert_eq!(
        serde_json::to_value(AdapterReadiness::Fetched).unwrap(),
        "fetched"
    );
}

#[cfg(unix)]
fn fake_npx(dir: &std::path::Path, body: &str) -> PathBuf {
    let program = dir.join("npx");
    crate::test_program::write_stand_in(&program, body);
    program
}

#[cfg(unix)]
fn plan_for(program: PathBuf, dir: &std::path::Path) -> FetchPlan {
    FetchPlan {
        runtime_id: "claude-acp".to_string(),
        launch: AcpLaunch {
            program,
            args: vec![
                "-y".into(),
                "@agentclientprotocol/claude-agent-acp@0.110.0".into(),
            ],
            path_env: "/usr/bin:/bin".to_string(),
        },
        entry: dir.join("entry"),
        home: Some(dir.join("home")),
        working_dir: dir.to_path_buf(),
    }
}

#[cfg(unix)]
#[test]
fn the_runner_passes_the_fetch_arguments_and_reports_npm_s_failure() {
    let dir = crate::acp::test_support::scratch("adapter-fetch");
    let seen = dir.join("seen-args");
    let program = fake_npx(
        &dir,
        &format!(
            "printf '%s\\n' \"$@\" > '{}'\necho 'npm error code E404' >&2\necho 'npm error A complete log' >&2\nexit 1",
            seen.display()
        ),
    );
    let outcome = run_fetch(&plan_for(program, &dir), &|_| {}, &|_| {});
    assert_eq!(
        outcome,
        Err(InstallError::new(
            Reason::NotFound {
                server: crate::acp::install::failure::Server::Npm
            },
            "npm error code E404\nnpm error A complete log"
        ))
    );
    assert_eq!(
        std::fs::read_to_string(&seen).unwrap(),
        "-y\n--package=@agentclientprotocol/claude-agent-acp@0.110.0\n--\nnode\n--version\n"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

/// npx crashes while npm runs on: npm ends with it, and the fetch answers now, not when npm lets go
/// of the error stream it was given.
#[cfg(unix)]
#[test]
fn a_fetch_that_is_killed_ends_what_it_started_and_answers() {
    let dir = crate::acp::test_support::scratch("adapter-fetch-killed");
    let npm = dir.join("npm");
    let program = fake_npx(
        &dir,
        &format!(
            "sleep 30 &\necho $! > '{}'\necho 'npm error code KILLED' >&2\nkill -KILL $$",
            npm.display()
        ),
    );
    let started = Instant::now();
    let outcome = run_fetch(&plan_for(program, &dir), &|_| {}, &|_| {});
    assert!(started.elapsed() < Duration::from_secs(20), "it waited");
    assert_eq!(
        outcome.map_err(|failed| failed.detail),
        Err(Some("npm error code KILLED".to_string()))
    );
    let pid = std::fs::read_to_string(&npm).unwrap();
    let pid = pid.trim().parse().unwrap();
    wait_until(|| !crate::child_process::signal::process_is_signallable(pid));
    let _ = std::fs::remove_dir_all(&dir);
}

/// The same as an install's: a program that left npm's group holds the error stream.
#[cfg(unix)]
#[test]
fn a_program_that_left_npm_with_its_error_stream_does_not_hold_the_fetch() {
    let dir = crate::acp::test_support::scratch("adapter-fetch-left");
    let left = crate::acp::test_support::LeftProgram::new();
    let script = format!("{}\necho 'npm error code LEFT' >&2\nexit 1", left.script());
    let started = Instant::now();
    let outcome = run_fetch(&plan_for(fake_npx(&dir, &script), &dir), &|_| {}, &|_| {});
    assert!(started.elapsed() < Duration::from_secs(15), "it waited");
    assert_eq!(
        outcome.map_err(|failed| failed.detail),
        Err(Some("npm error code LEFT".to_string()))
    );
    assert!(left.runs(), "the program was not the one that held it");
    let _ = std::fs::remove_dir_all(&dir);
}

#[cfg(unix)]
#[test]
fn the_runner_reports_the_bytes_received_while_npm_runs() {
    let dir = crate::acp::test_support::scratch("adapter-fetch-progress");
    let entry = dir.join("entry");
    let program = fake_npx(
        &dir,
        &format!(
            "mkdir -p '{entry}'\nhead -c 4096 /dev/zero > '{entry}/blob'\nsleep 1.5\nexit 0",
            entry = entry.display()
        ),
    );
    let reported = Mutex::new(Vec::new());
    let outcome = run_fetch(&plan_for(program, &dir), &|_| {}, &|bytes| {
        reported.lock().unwrap().push(bytes);
    });
    assert_eq!(outcome, Ok(()));
    assert!(
        reported.lock().unwrap().contains(&4096),
        "progress never measured the entry: {:?}",
        reported.lock().unwrap()
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_closing_app_starts_no_new_fetch() {
    let fetches = AdapterFetches::default();
    fetches.terminate_all();
    assert_eq!(
        fetches.ensure(
            "claude-acp",
            || CacheCheck::Fetch,
            || panic!("must not fetch")
        ),
        Err(Reason::Stopped.into())
    );
    assert_eq!(
        fetches.ensure(
            "claude-acp",
            || CacheCheck::Ready,
            || panic!("must not fetch")
        ),
        Ok(AdapterReadiness::Ready),
        "a ready cache still answers while closing"
    );
}

#[test]
fn a_vault_or_repo_package_bin_never_reaches_the_fetch_path() {
    // Joined with the platform's separator: `;` on Windows, `:` elsewhere.
    let joined = |dirs: &[&str]| {
        std::env::join_paths(dirs)
            .unwrap()
            .to_string_lossy()
            .into_owned()
    };
    assert_eq!(
        path_without_package_bins(&joined(&[
            "/vault/node_modules/.bin",
            "/usr/local/bin",
            "",
            "/repo/sub/node_modules/.bin",
            "/opt/.bin",
            "/usr/bin",
        ])),
        joined(&["/usr/local/bin", "/opt/.bin", "/usr/bin"])
    );
}

#[cfg(unix)]
#[test]
fn the_fetch_child_gets_the_session_s_environment_not_the_app_s() {
    let dir = crate::acp::test_support::scratch("adapter-fetch-env");
    let seen = dir.join("seen-env");
    // Each stands in for a key that would change the session's auth or registry if it leaked.
    let dropped =
        crate::acp::launch::runtime_environment::inherited_names_dropped_for("claude-acp", &[]);
    let program = fake_npx(&dir, &format!("/usr/bin/env > '{}'", seen.display()));
    let mut plan = plan_for(program, &dir);
    plan.launch.path_env = "/vault/node_modules/.bin:/usr/bin:/bin".to_string();
    assert_eq!(run_fetch(&plan, &|_| {}, &|_| {}), Ok(()));
    let env = std::fs::read_to_string(&seen).unwrap();
    for name in &dropped {
        assert!(
            !env.lines()
                .any(|line| line.starts_with(&format!("{name}="))),
            "the app environment leaked {name}:\n{env}"
        );
    }
    assert!(
        env.lines().any(|line| line == "PATH=/usr/bin:/bin"),
        "PATH kept a package bin:\n{env}"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[cfg(unix)]
#[test]
fn the_app_s_exit_ends_a_running_fetch_and_its_children() {
    let dir = crate::acp::test_support::scratch("adapter-fetch-exit");
    // npx stands in for npm: it forks a long-lived child, as an install does.
    let forked = dir.join("forked-pid");
    let program = fake_npx(
        &dir,
        &format!(
            "exec >/dev/null 2>&1\nsleep 30 &\necho $! > '{}'\nsleep 30",
            forked.display()
        ),
    );
    let plan = plan_for(program, &dir);
    let fetches = AdapterFetches::default();
    let recorder = fetches.clone();
    let waiter = {
        let fetches = fetches.clone();
        std::thread::spawn(move || {
            fetches.ensure(
                "claude-acp",
                || CacheCheck::Fetch,
                move || {
                    run_fetch(
                        &plan,
                        &|key| recorder.record_process("claude-acp", key),
                        &|_| {},
                    )
                },
            )
        })
    };
    let recorded_pid = || {
        fetches
            .hold()
            .in_flight
            .get("claude-acp")
            .and_then(|job| *job.process.lock().unwrap())
    };
    wait_until(|| recorded_pid().is_some());
    wait_until(|| {
        std::fs::read_to_string(&forked).is_ok_and(|text| text.trim().parse::<i32>().is_ok())
    });
    let forked_pid: libc::pid_t = std::fs::read_to_string(&forked)
        .unwrap()
        .trim()
        .parse()
        .unwrap();

    fetches.terminate_all();
    let outcome = waiter.join().unwrap();
    assert!(
        outcome.is_err(),
        "a killed fetch must not report success: {outcome:?}"
    );
    assert!(!fetches.is_fetching("claude-acp"));
    // Signal 0 probes whether npm's own child outlived the kill (only the group reaches it).
    wait_until(|| crate::child_process::signal::probe_process(forked_pid.cast_unsigned()).is_err());
    let _ = std::fs::remove_dir_all(&dir);
}

#[cfg(unix)]
#[test]
fn a_fetch_spawned_after_the_exit_collected_its_pids_is_still_ended() {
    let fetches = AdapterFetches::default();
    fetches.terminate_all();
    let mut late = std::process::Command::new("/bin/sleep");
    late.arg("30");
    {
        use std::os::unix::process::CommandExt;
        late.process_group(0);
    }
    let mut child = late.spawn().unwrap();
    let key = crate::child_process::process_key::ProcessKey::of_child(&child).unwrap();
    fetches.record_process("claude-acp", key);
    assert!(
        child.wait().unwrap().code().is_none(),
        "the late fetch kept running"
    );
}

/// A person who joined a chat's download can stop waiting; the chat's download goes on.
#[test]
fn stop_leaves_a_joined_fetch_to_whoever_started_it() {
    let fetches = AdapterFetches::default();
    let runs = Arc::new(AtomicUsize::new(0));
    let (run, release) = held_fetch(&runs);
    let chat = {
        let fetches = fetches.clone();
        std::thread::spawn(move || fetches.ensure("claude-acp", || CacheCheck::Fetch, run))
    };
    wait_until(|| fetches.is_fetching("claude-acp"));
    let joined = fetches.ensure_until(
        Some(&AtomicBool::new(true)),
        "claude-acp",
        || CacheCheck::Fetch,
        || panic!("must join"),
    );
    assert_eq!(joined, Err(Reason::Stopped.into()));
    assert!(fetches.is_fetching("claude-acp"));
    release.send(Ok(())).unwrap();
    assert_eq!(chat.join().unwrap(), Ok(AdapterReadiness::Fetched));
}

/// npx cannot go on with half an entry, so a fetch that failed leaves none it made.
#[cfg(unix)]
#[test]
fn a_failed_fetch_leaves_no_entry_it_made() {
    let dir = crate::acp::test_support::scratch("adapter-fetch-undo");
    let program = fake_npx(
        &dir,
        &format!(
            "mkdir -p '{}/node_modules'\necho 'npm error code ENOSPC' >&2\nexit 1",
            dir.join("entry").display()
        ),
    );
    let failed = run_fetch(&plan_for(program, &dir), &|_| {}, &|_| {}).unwrap_err();
    assert_eq!(failed.reason, Reason::DiskFull);
    assert!(!dir.join("entry").exists());
    let _ = std::fs::remove_dir_all(&dir);
}

/// Only npm knows a cache a computer-wide setting moved. After a fetch the connector is there, now
/// and after a restart, and a person who clears that cache is asked to fetch again.
#[cfg(unix)]
#[test]
fn a_connector_in_a_cache_only_npm_knows_is_there_after_the_fetch() {
    let dir = crate::acp::test_support::scratch("adapter-cache-place");
    let (home, cache) = (dir.join("home"), dir.join("elsewhere"));
    std::fs::create_dir_all(&home).unwrap();
    let package = "@agentclientprotocol/claude-agent-acp@0.110.0";
    let entry = npx_cache::npx_cache_entry_dir(&cache.join("_npx"), package);
    let asked = dir.join("asked");
    crate::test_program::write_stand_in(
        &dir.join("npm"),
        &format!(
            "echo \"$@\" >> '{}'; echo '{}'",
            asked.display(),
            cache.display()
        ),
    );
    let program = fake_npx(
        &dir,
        &format!(
            "/bin/mkdir -p '{0}/node_modules/.bin'; echo '{{}}' > '{0}/package.json'; \
             echo > '{0}/node_modules/.bin/claude-agent-acp'",
            entry.display()
        ),
    );
    let plan = plan_for(program, &dir);
    let look = || npx_cache::preflight_npx_cache(&plan.launch, Some(&home));
    assert_eq!(look(), NpxCachePreflight::FirstDownload);
    assert!(!asked.exists(), "a look asked npm");

    assert_eq!(run_fetch(&plan, &|_| {}, &|_| {}), Ok(()));
    assert_eq!(look(), NpxCachePreflight::CacheReady);
    assert_eq!(
        std::fs::read_to_string(&asked).unwrap(),
        "config get cache\n"
    );

    place::forget_in_memory(&home);
    assert_eq!(look(), NpxCachePreflight::FirstDownload);
    place::load(&dir, &home);
    assert_eq!(look(), NpxCachePreflight::CacheReady);

    std::fs::remove_dir_all(&cache).unwrap();
    assert_eq!(look(), NpxCachePreflight::FirstDownload);
    let _ = std::fs::remove_dir_all(&dir);
}

/// npm fails into the cache it named, and that is where the half entry goes from.
#[cfg(unix)]
#[test]
fn a_failed_fetch_clears_the_cache_npm_named_and_keeps_no_place() {
    let dir = crate::acp::test_support::scratch("adapter-cache-place-fails");
    let cache = dir.join("elsewhere");
    let package = "@agentclientprotocol/claude-agent-acp@0.110.0";
    let entry = npx_cache::npx_cache_entry_dir(&cache.join("_npx"), package);
    crate::test_program::write_stand_in(&dir.join("npm"), &format!("echo '{}'", cache.display()));
    let program = fake_npx(
        &dir,
        &format!("/bin/mkdir -p '{}'; exit 1", entry.display()),
    );
    run_fetch(&plan_for(program, &dir), &|_| {}, &|_| {}).unwrap_err();
    assert!(cache.join("_npx").exists() && !entry.exists());
    assert!(!dir.join("npx-cache-place").exists());
    let _ = std::fs::remove_dir_all(&dir);
}
