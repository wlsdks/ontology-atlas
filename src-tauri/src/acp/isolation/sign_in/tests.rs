use super::*;
use std::os::unix::fs::PermissionsExt;

pub(in crate::acp::isolation) fn fake_cli(dir: &Path, body: &str) -> PathBuf {
    let path = dir.join("claude");
    std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).expect("fake cli is written");
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755))
        .expect("fake cli is executable");
    path
}

pub(in crate::acp::isolation) fn wait_until_running() {
    while running().is_none() {
        std::thread::yield_now();
    }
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
    stop_sign_in();
    assert!(
        first.join().expect("first attempt thread").is_err(),
        "an attempt ended by app exit counted as signed in"
    );
    assert!(!signed_in_here(&config));

    let mut sleeper = Command::new("/bin/sleep");
    sleeper.arg("30");
    assert!(sign_in_with(sleeper, &config, Duration::from_millis(300)).is_err());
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
        stop_sign_in();
        assert!(!is_running(&config), "the attempt outlived its stop");
        let mark = signed_in_here(&config);
        let outcome = attempt.join().expect("attempt thread");
        assert_eq!(signed_in_here(&config), mark, "a mark came after the stop");
        assert_eq!(outcome.is_ok(), mark);
    }
}
