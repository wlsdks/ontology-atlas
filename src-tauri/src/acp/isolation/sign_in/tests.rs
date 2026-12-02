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
    let base = std::env::temp_dir().join(format!("atlas-sign-in-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    let config = base.join("agent-config").join("claude-acp");
    std::fs::create_dir_all(&config).expect("config folder");

    // An inherited variable must not reach the sign-in, or an API key would answer for it.
    std::env::set_var("ATLAS_SIGN_IN_PLANTED", "leaked");
    let checks = fake_cli(
        &base,
        &format!(
            "[ -z \"$ATLAS_SIGN_IN_PLANTED\" ] && [ \"$CLAUDE_CONFIG_DIR\" = \"{}\" ] && [ \"$*\" = \"auth login --claudeai\" ]",
            config.display()
        ),
    );
    assert_eq!(sign_in_isolated(&checks, &config, "/bin"), Ok(()));
    assert!(signed_in_here(&config));
    std::env::remove_var("ATLAS_SIGN_IN_PLANTED");

    forget_signed_in_here(&config);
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
    let _ = std::fs::remove_dir_all(&base);
}
