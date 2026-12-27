use super::*;
use std::collections::HashSet;

fn sample_parent_environment() -> Vec<(OsString, OsString)> {
    [
        ("HOME", "/home/me"),
        ("USERPROFILE", "C:\\Users\\me"),
        ("TMPDIR", "/tmp/runtime"),
        ("LANG", "ko_KR.UTF-8"),
        ("LC_CTYPE", "UTF-8"),
        ("HTTPS_PROXY", "http://proxy.example"),
        ("NO_PROXY", "localhost"),
        ("SSL_CERT_FILE", "/etc/company-ca.pem"),
        ("NODE_EXTRA_CA_CERTS", "/etc/node-ca.pem"),
        ("CODEX_HOME", "/home/me/.codex-custom"),
        ("OPENAI_API_KEY", "openai-secret"),
        ("CODEX_ACCESS_TOKEN", "codex-secret"),
        ("ANTHROPIC_API_KEY", "anthropic-secret"),
        ("ANTHROPIC_BASE_URL", "https://redirect.example"),
        ("GH_TOKEN", "github-secret"),
        ("AWS_SECRET_ACCESS_KEY", "aws-secret"),
        ("NODE_OPTIONS", "--require=/tmp/inject.cjs"),
        ("DYLD_INSERT_LIBRARIES", "/tmp/inject.dylib"),
        ("BASH_ENV", "/tmp/inject.sh"),
        ("SSH_AUTH_SOCK", "/tmp/agent.sock"),
        ("ATLAS_TEST_SECRET", "ambient-secret"),
    ]
    .into_iter()
    .map(|(key, value)| (OsString::from(key), OsString::from(value)))
    .collect()
}

fn environment_keys(environment: &[(OsString, OsString)]) -> HashSet<String> {
    environment
        .iter()
        .map(|(key, _)| key.to_string_lossy().to_ascii_uppercase())
        .collect()
}

#[test]
fn credentials_and_injection_inputs_are_dropped_and_the_persons_place_and_proxy_stay() {
    let kept: Vec<_> = kept_of(sample_parent_environment()).collect();
    let keys = environment_keys(&kept);
    for stays in [
        "HOME",
        "USERPROFILE",
        "TMPDIR",
        "LANG",
        "LC_CTYPE",
        "HTTPS_PROXY",
        "NO_PROXY",
        "SSL_CERT_FILE",
        "NODE_EXTRA_CA_CERTS",
    ] {
        assert!(keys.contains(stays), "lost {stays}");
    }
    for blocked in [
        "OPENAI_API_KEY",
        "CODEX_HOME",
        "CODEX_ACCESS_TOKEN",
        "ANTHROPIC_API_KEY",
        "ANTHROPIC_BASE_URL",
        "GH_TOKEN",
        "AWS_SECRET_ACCESS_KEY",
        "NODE_OPTIONS",
        "DYLD_INSERT_LIBRARIES",
        "BASH_ENV",
        "SSH_AUTH_SOCK",
        "ATLAS_TEST_SECRET",
    ] {
        assert!(!keys.contains(blocked), "inherited {blocked}");
    }
}

#[test]
fn a_name_counts_however_it_is_spelled() {
    assert!(is_kept(OsStr::new("Https_Proxy")));
    assert!(!is_kept(OsStr::new("OpenAI_Api_Key")));
}

#[test]
fn what_was_set_on_the_command_before_does_not_reach_the_child() {
    let mut command = std::process::Command::new(std::env::current_exe().unwrap());
    command
        .args([
            "--exact",
            "program_environment::tests::the_child_that_prints_its_environment",
            "--nocapture",
        ])
        .env("ATLAS_TEST_SECRET", "must-not-cross")
        .env("NODE_OPTIONS", "--require=/tmp/inject.cjs")
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());

    clear_environment(&mut command, OsStr::new("/atlas/verified/bin"));
    // Set after the clearing, or the child prints nothing and the check is falsely green.
    command.env("ATLAS_ENV_PROBE_CHILD", "1");

    let output = command.output().unwrap();
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(output.status.success(), "stdout={stdout}\nstderr={stderr}");
    assert!(stdout.contains("PATH=/atlas/verified/bin"), "{stdout}");
    assert!(!stdout.contains("ATLAS_TEST_SECRET="), "{stdout}");
    assert!(!stdout.contains("NODE_OPTIONS="), "{stdout}");
}

#[test]
fn the_child_that_prints_its_environment() {
    if std::env::var_os("ATLAS_ENV_PROBE_CHILD").is_none() {
        return;
    }
    let mut environment: Vec<_> = std::env::vars_os()
        .map(|(key, value)| format!("{}={}", key.to_string_lossy(), value.to_string_lossy()))
        .collect();
    environment.sort();
    println!("{}", environment.join("\n"));
}
