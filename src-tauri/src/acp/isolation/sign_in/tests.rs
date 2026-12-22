use super::*;
use std::os::unix::fs::PermissionsExt;

fn fake_cli(dir: &Path, body: &str) -> PathBuf {
    let path = dir.join("claude");
    std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).expect("fake cli is written");
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755))
        .expect("fake cli is executable");
    path
}

fn wait_until_running() {
    while RUNNING.lock().expect("slot lock").is_none() {
        std::thread::yield_now();
    }
}

/// One test, because every attempt shares the one in-flight slot.
#[test]
fn a_sign_in_runs_alone_in_a_cleared_environment_and_marks_only_a_success() {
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
    assert!(sign_in_with(sleeper, Duration::from_millis(300)).is_err());
}
