use super::*;
use std::os::unix::fs::PermissionsExt;

pub(in crate::acp::isolation) fn fake_cli(dir: &Path, body: &str) -> PathBuf {
    let path = dir.join("claude");
    std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).expect("fake cli is written");
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755))
        .expect("fake cli is executable");
    path
}

/// A sign-in from its start to its end, as the doctor's repair runs one.
pub(crate) fn sign_in_isolated(
    cli: &Path,
    config_dir: &Path,
    path_env: &str,
) -> Result<(), String> {
    SignInPress::now(config_dir)
        .begin(cli, SignInWay::Plan, path_env)?
        .wait()
}

pub(in crate::acp::isolation) fn wait_until_running() {
    while slot().attempt.is_none() {
        std::thread::yield_now();
    }
}

#[test]
fn a_newer_sign_in_mark_is_kept_as_it_is() {
    const NEWER_MARK: &[u8] =
        include_bytes!("../../../../tests/fixtures/format-plus-one/atlas-signed-in-here");
    let _one = TEST_ATTEMPTS.lock().unwrap_or_else(PoisonError::into_inner);
    let base = tempfile::tempdir().expect("a temporary folder");
    let config = base.path().join("claude-acp");
    std::fs::create_dir_all(&config).expect("config folder");
    let mark = config.join(".atlas-signed-in-here");
    std::fs::write(&mark, NEWER_MARK).expect("a newer build's mark");
    assert!(signed_in_here(&config));

    let signs_in = fake_cli(base.path(), "exit 0");
    assert_eq!(sign_in_isolated(&signs_in, &config, "/bin"), Ok(()));

    assert_eq!(std::fs::read(&mark).expect("the mark"), NEWER_MARK);
}

#[test]
fn a_sign_in_runs_alone_in_a_cleared_environment_and_marks_only_a_success() {
    let _one = TEST_ATTEMPTS.lock().unwrap_or_else(PoisonError::into_inner);
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-sign-in");
    let config = base.join("agent-config").join("claude-acp");
    std::fs::create_dir_all(&config).expect("config folder");

    // No inherited variable may reach the sign-in, or an API key would answer for it.
    let dropped = crate::acp::launch::runtime_environment::inherited_names_dropped_for(
        "claude-acp",
        &["CLAUDE_CONFIG_DIR"],
    );
    let any_passed_on = crate::acp::launch::runtime_environment::any_passed_on_in_shell(&dropped);
    let checks = fake_cli(
        &base,
        &format!(
            "! {any_passed_on} && [ \"$CLAUDE_CONFIG_DIR\" = \"{}\" ] && [ \"$*\" = \"auth login --claudeai\" ]",
            config.display()
        ),
    );
    assert_eq!(sign_in_isolated(&checks, &config, "/bin"), Ok(()));
    assert!(signed_in_here(&config));

    forget_signed_in_here(&config).expect("the mark goes");
    let refused = fake_cli(&base, "exit 1");
    assert!(sign_in_isolated(&refused, &config, "/bin").is_err());
    assert!(!signed_in_here(&config), "a failed sign-in left the mark");

    let waiting = fake_cli(&base, "exec /bin/sleep 30");
    let first = {
        let waiting = waiting.clone();
        let config = config.clone();
        std::thread::spawn(move || sign_in_isolated(&waiting, &config, "/bin"))
    };
    wait_until_running();
    assert_eq!(
        sign_in_isolated(&waiting, &config, "/bin"),
        Err("repair-failed:sign-in-running".to_string())
    );
    assert_eq!(stop_sign_in(), Ok(()));
    assert!(
        first.join().expect("first attempt thread").is_err(),
        "an attempt ended by app exit counted as signed in"
    );
    assert!(!signed_in_here(&config));

    let mut sleeper = Command::new("/bin/sleep");
    sleeper.arg("30");
    let abandoned = SignInPress::now(&config)
        .begin_with(&mut sleeper)
        .expect("a second attempt starts");
    assert!(abandoned.wait_within(Duration::from_millis(300)).is_err());
}

/// Remove stops the attempt and then deletes: once the stop returns, nothing of the attempt, its
/// mark included, may still be written, even when it was finishing at that moment.
#[test]
fn a_stop_returns_only_once_the_attempt_wrote_all_it_will() {
    let _one = TEST_ATTEMPTS.lock().unwrap_or_else(PoisonError::into_inner);
    for body in ["exec /bin/sleep 30", "exit 0"] {
        let base = crate::test_folder::TestFolder::new("sign-in-stop");
        let config = base.join("claude-acp");
        std::fs::create_dir_all(&config).expect("config folder");
        let cli = fake_cli(&base, body);
        let attempt = {
            let config = config.clone();
            std::thread::spawn(move || sign_in_isolated(&cli, &config, "/bin"))
        };
        while !is_running(&config) && !attempt.is_finished() {
            std::thread::yield_now();
        }
        assert_eq!(stop_sign_in(), Ok(()));
        assert!(!is_running(&config), "the attempt outlived its stop");
        let mark = signed_in_here(&config);
        let outcome = attempt.join().expect("attempt thread");
        assert_eq!(signed_in_here(&config), mark, "a mark came after the stop");
        assert_eq!(outcome.is_ok(), mark);
    }
}

/// A `claude` that is a script starts the real one as its child. Were only the script ended, the
/// real one would finish a sign-in after Remove said it was gone.
#[test]
fn a_stop_ends_the_program_a_script_started() {
    let _one = TEST_ATTEMPTS.lock().unwrap_or_else(PoisonError::into_inner);
    let base = crate::test_folder::TestFolder::new("sign-in-tree");
    let config = base.join("claude-acp");
    std::fs::create_dir_all(&config).expect("config folder");
    let started = base.join("started");
    let cli = fake_cli(
        &base,
        &format!(
            "/bin/sh -c 'echo $$ > {started}.part; mv {started}.part {started}; exec /bin/sleep 60'\nexit 1",
            started = started.display()
        ),
    );
    let attempt = std::thread::spawn(move || sign_in_isolated(&cli, &config, "/bin"));
    while !started.exists() {
        assert!(!attempt.is_finished(), "the script never started a program");
        std::thread::yield_now();
    }
    let real = std::fs::read_to_string(&started).expect("the program's id");

    assert_eq!(stop_sign_in(), Ok(()));

    assert!(attempt.join().expect("attempt thread").is_err());
    let there = Command::new("/bin/kill")
        .args(["-0", real.trim()])
        .stderr(Stdio::null())
        .status()
        .expect("kill runs");
    assert!(!there.success(), "the program outlived the stop");
}

/// Reconnect of one agent leaves a sign-in made for another alone.
#[test]
fn a_stop_for_another_folder_leaves_the_attempt() {
    let _one = TEST_ATTEMPTS.lock().unwrap_or_else(PoisonError::into_inner);
    let base = crate::test_folder::TestFolder::new("sign-in-other");
    let config = base.join("claude-acp");
    std::fs::create_dir_all(&config).expect("config folder");
    let cli = fake_cli(&base, "exec /bin/sleep 30");
    let attempt = SignInPress::now(&config)
        .begin(&cli, SignInWay::Plan, "/bin")
        .expect("an attempt");
    assert_eq!(stop_sign_in_for(&base.join("codex-acp")), Ok(()));
    assert!(is_running(&config));
    let waiting = std::thread::spawn(move || attempt.wait());
    assert_eq!(stop_sign_in_for(&config), Ok(()));
    assert!(waiting.join().expect("attempt thread").is_err());
}

/// The checks before the browser may take seconds. A Cancel, a Remove of this agent or a quit in that
/// time is answered "done", so no page may open after it.
#[test]
fn a_press_ended_before_the_browser_opens_no_page() {
    let _one = TEST_ATTEMPTS.lock().unwrap_or_else(PoisonError::into_inner);
    let base = crate::test_folder::TestFolder::new("sign-in-early");
    let config = base.join("claude-acp");
    std::fs::create_dir_all(&config).expect("config folder");
    let opened = base.join("opened");
    let cli = fake_cli(&base, &format!("/usr/bin/touch {}", opened.display()));
    let stops: [&dyn Fn() -> Result<(), StillRunning>; 2] =
        [&stop_sign_in, &|| stop_sign_in_for(&config)];
    for stop in stops {
        for checked in [false, true] {
            let press = SignInPress::now(&config);
            assert!(is_under_way(&config), "a press nobody can see");
            if checked {
                assert_eq!(press.take_the_place(), Ok(()));
            }
            assert_eq!(stop(), Ok(()));
            assert!(!is_under_way(&config));
            assert_eq!(press.take_the_place(), Err(NOT_SIGNED_IN.to_string()));
            let ended = press.begin(&cli, SignInWay::Plan, "/bin").map(SignIn::wait);
            assert_eq!(ended, Err(NOT_SIGNED_IN.to_string()));
        }
    }
    assert!(!opened.exists(), "a page opened after a cancel");

    let press = SignInPress::now(&config);
    assert_eq!(stop_sign_in_for(&base.join("codex-acp")), Ok(()));
    let next = press
        .begin(&cli, SignInWay::Plan, "/bin")
        .expect("the next press");
    assert_eq!(next.wait(), Ok(()));
    assert!(opened.exists() && !is_under_way(&config));
}

/// Two windows: whichever passes its checks first, the page left open is the newer press's.
#[test]
fn an_older_press_never_takes_the_page_of_a_newer_one() {
    let _one = TEST_ATTEMPTS.lock().unwrap_or_else(PoisonError::into_inner);
    let base = crate::test_folder::TestFolder::new("sign-in-newest");
    let config = base.join("claude-acp");
    std::fs::create_dir_all(&config).expect("config folder");
    let cli = fake_cli(&base, "exec /bin/sleep 30");
    let older = SignInPress::now(&config);
    let newer = SignInPress::now(&config);
    assert_eq!(newer.take_the_place(), Ok(()));
    let page = newer
        .begin(&cli, SignInWay::Plan, "/bin")
        .expect("the newer page");
    let waiting = std::thread::spawn(move || page.wait());
    assert_eq!(older.take_the_place(), Err(NOT_SIGNED_IN.to_string()));
    assert!(is_running(&config), "the older press ended the newer page");

    let newest = SignInPress::now(&config);
    assert_eq!(newest.take_the_place(), Ok(()));
    assert!(waiting.join().expect("the replaced page").is_err());
}

/// Each way of the person's choice reaches `claude` as the flag its help names, and nothing chooses
/// for them.
#[test]
fn each_way_to_sign_in_is_asked_for_by_its_own_flag() {
    let arguments = |way| {
        sign_in_command(Path::new("claude"), way, Path::new("/folder"), "/bin")
            .get_args()
            .map(|arg| arg.to_string_lossy().into_owned())
            .collect::<Vec<_>>()
            .join(" ")
    };
    assert_eq!(
        SignInWay::ALL.map(arguments),
        [
            "auth login --claudeai",
            "auth login --console",
            "auth login --sso"
        ]
    );
}
