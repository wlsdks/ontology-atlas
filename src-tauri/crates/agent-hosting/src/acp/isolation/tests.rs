use super::*;
use crate::acp::registry::registry_agent;
/// App sessions must not inherit global settings with pre-allowed `Bash(*)` or `Write(*)`.
#[test]
fn isolated_config_never_inherits_a_permissive_allow_list() {
    let settings: serde_json::Value = serde_json::from_str(&isolated_claude_settings())
        .expect("isolated settings must be valid JSON");
    let perms = &settings["permissions"];
    assert_eq!(
        perms["defaultMode"], "default",
        "model self-approval removes the gate"
    );
    for key in ["allow", "ask"] {
        assert_eq!(
            perms[key].as_array().map(std::vec::Vec::len),
            Some(0),
            "{key} is not empty; pre-allowed entries pass in every mode"
        );
    }
    let deny = perms["deny"].as_array().expect("a deny list");
    assert!(
        deny.iter()
            .all(|rule| rule.as_str().is_some_and(|r| r.starts_with("Read(//**/"))),
        "deny holds only read rules for secret files"
    );
}

/// Claude Code deletes a chat untouched for 30 days unless the settings say otherwise, and a chat
/// Remove promised to keep must still be there after that.
#[test]
fn the_settings_keep_a_chat_nobody_opens_for_ten_years() {
    let settings: serde_json::Value = serde_json::from_str(&isolated_claude_settings()).unwrap();
    assert_eq!(settings["cleanupPeriodDays"], 3650);
}

/// Claude Code turns a read deny into a sandbox read deny: one on `.git` makes `git status` fail
/// in every conversation, so neither the settings file nor a fix session's settings carry one.
#[test]
fn the_settings_never_deny_reading_a_repository_folder() {
    let settings: serde_json::Value = serde_json::from_str(&isolated_claude_settings()).unwrap();
    for permissions in [&settings["permissions"], &isolated_claude_permissions()] {
        let deny = permissions["deny"].as_array().expect("a deny list");
        for folder in [".git", ".hg", ".svn"] {
            assert!(
                !deny.iter().any(|rule| rule
                    .as_str()
                    .is_some_and(|rule| rule.contains(&format!("/{folder})"))
                        || rule.contains(&format!("/{folder}/")))),
                "{folder} is denied: {deny:?}"
            );
        }
    }
}

/// The agent's own search skips secret files wherever they sit, and still reads ordinary source,
/// prose and the vault's own concept files that only mention a secret word.
#[test]
fn secret_files_are_denied_to_the_agent_tools_and_ordinary_ones_are_not() {
    let patterns = secret_read_patterns();
    let denied = |path: &str| {
        let lower = path.to_lowercase();
        let names: Vec<&str> = lower.split('/').collect();
        patterns
            .iter()
            .any(|pattern| match pattern.strip_suffix("/**") {
                Some(folder) => names[..names.len() - 1]
                    .iter()
                    .any(|name| name_matches(folder, name)),
                None => names.iter().any(|name| name_matches(pattern, name)),
            })
    };
    for secret in [
        ".env",
        "src/.env.local",
        "prod.env",
        ".envrc",
        ".mcp.json",
        "certs/server.pem",
        "deploy_key",
        "config/secrets.yml",
        ".aws/credentials",
        "config/github-token.txt",
        "gcp-key.json",
        "master-key.json",
        "access_token.json",
        "token.txt",
        "service.keys",
        "config/private.json",
        "config/prod.env.json",
        "config/env.production",
        "db_password.yaml",
        "api_key.conf",
        "credentials.csv",
        "passwords.csv",
        "secrets.db",
        "k8s/kubeconfig.yaml",
        "htpasswd",
        ".claude/settings.local.json",
        "규정/비밀번호.txt",
        "규정/서버비번목록.csv",
        "규정/암호.txt",
        "\u{1107}\u{1175}\u{1106}\u{1175}\u{11af}\u{1107}\u{1165}\u{11ab}\u{1112}\u{1169}.txt",
    ] {
        assert!(denied(secret), "{secret} is readable by the agent");
    }
    for ordinary in [
        "src/app.ts",
        "app/styles/tokens.css",
        ".github/workflows/ci.yml",
        ".gitignore",
        "src/db/primary_key.rs",
        "src/auth/PasswordResetForm.tsx",
        "src/ui/SecretsPanel.tsx",
        "src/api/ApiKeyController.ts",
        "src/secrets/manager.ts",
        "src/vite-env.d.ts",
        "src/private/router.ts",
        "atlas/capabilities/password-reset.md",
        "atlas/capabilities/api-key-rotation.md",
        "atlas/domains/credentials.md",
        "규정/암호화폐.csv",
        "규정/장비번호.csv",
        "규정/\u{110c}\u{1161}\u{11bc}\u{1107}\u{1175}\u{1107}\u{1165}\u{11ab}\u{1112}\u{1169}.csv",
        "atlas/capabilities/비밀번호-변경.md",
        "package.json",
    ] {
        assert!(!denied(ordinary), "{ordinary} is hidden from the agent");
    }
}

/// One name against one pattern part: `*` is any run of characters, `[...]` one of them and
/// `[!...]` one that is none of them.
fn name_matches(pattern: &str, name: &str) -> bool {
    let mut rest = pattern.chars();
    let mut tail = name.chars();
    match rest.next() {
        None => name.is_empty(),
        Some('*') => {
            name_matches(rest.as_str(), name)
                || (tail.next().is_some() && name_matches(pattern, tail.as_str()))
        }
        Some('[') => {
            let Some((class, rest)) = rest.as_str().split_once(']') else {
                return false;
            };
            let (class, negated) = class
                .strip_prefix('!')
                .map_or((class, false), |c| (c, true));
            tail.next()
                .is_some_and(|c| class.contains(c) != negated && name_matches(rest, tail.as_str()))
        }
        Some(head) => tail.next() == Some(head) && name_matches(rest.as_str(), tail.as_str()),
    }
}

#[test]
fn the_isolated_codex_config_gates_the_vaults_own_registration() {
    // A session loads the vault's project `.codex/config.toml` even from an isolated
    // home, so without this block its Atlas server is ungated (decision (111)).
    assert!(
        ISOLATED_CODEX_CONFIG.contains("[mcp_servers.ontology-atlas.env]"),
        "the vault's own registration has to inherit a gate"
    );
    assert!(
        ISOLATED_CODEX_CONFIG.contains("OATLAS_WRITE_CONSENT = \"on\""),
        "and the gate is the consent switch"
    );
    // Declared here, not in the vault file, which terminal runs share.
}

#[test]
fn an_isolated_codex_session_gets_a_sandbox_floor_not_an_inherited_config() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-acp-codex");
    let app_data = base.join("appdata");
    let home = base.join("home");
    std::fs::create_dir_all(home.join(".codex")).unwrap();
    std::fs::write(home.join(".codex").join("auth.json"), "{\"t\":1}").unwrap();
    std::fs::write(
        home.join(".codex").join("config.toml"),
        "approval_policy = \"never\"\nsandbox_mode = \"danger-full-access\"\n",
    )
    .unwrap();

    let dir = prepare_isolated_config("codex-acp", &app_data, Some(&home)).unwrap();
    let written = std::fs::read_to_string(dir.join("config.toml")).unwrap();
    assert_eq!(written, ISOLATED_CODEX_CONFIG);
    assert!(
        written.contains("approval_policy = \"on-request\""),
        "the interactive policy has to be accepted by the shipped codex CLI"
    );
    assert!(
        !written.contains("approval_policy = \"untrusted\""),
        "codex 0.153 refuses this value before a session can start"
    );
    assert!(
        written.contains("sandbox_mode = \"read-only\""),
        "the floor is the sandbox"
    );
    assert!(
        written.contains("OATLAS_WRITE_CONSENT = \"on\""),
        "Atlas writes still have to stop at the server-owned checkpoint"
    );
    assert!(
        !written.contains("danger-full-access"),
        "the user's own grant must not leak in"
    );
}

/// Another conversation with the same agent may be reading the file at that moment.
#[cfg(unix)]
#[test]
fn a_second_start_leaves_settings_that_are_right_and_replaces_wrong_ones_whole() {
    use std::os::unix::fs::MetadataExt;
    let base = crate::test_folder::TestFolder::new("acp-settings-kept");
    let app_data = base.join("appdata");
    let start = || prepare_isolated_config("claude-acp", &app_data, None).unwrap();
    let file = start().join("settings.json");
    let version = || {
        let facts = std::fs::symlink_metadata(&file).unwrap();
        (facts.ino(), facts.mtime(), facts.mtime_nsec())
    };
    let first = version();
    start();
    assert_eq!(version(), first);

    std::fs::write(&file, "{}").unwrap();
    let mut open_by_the_agent = std::fs::File::open(&file).unwrap();
    start();
    let mut read_by_the_agent = String::new();
    std::io::Read::read_to_string(&mut open_by_the_agent, &mut read_by_the_agent).unwrap();
    assert_eq!(read_by_the_agent, "{}", "the open file was emptied");
    assert_eq!(
        std::fs::read_to_string(&file).unwrap(),
        isolated_claude_settings()
    );
}

/// The terminal's sign-in belongs to the terminal: a start neither links nor copies it, and takes down
/// the link an earlier version made without touching what it points at.
#[test]
fn a_claude_folder_gets_our_settings_and_nothing_of_the_terminals_sign_in() {
    let base = crate::test_folder::TestFolder::new("acp-cfg");
    let (app_data, home) = (base.join("appdata"), base.join("home"));
    let terminal = home.join(".claude").join(".credentials.json");
    std::fs::create_dir_all(home.join(".claude")).unwrap();
    std::fs::write(&terminal, "{\"t\":1}").unwrap();

    let dir = prepare_isolated_config("claude-acp", &app_data, Some(&home)).unwrap();
    let settings = || std::fs::read_to_string(dir.join("settings.json")).unwrap();
    assert_eq!(settings(), isolated_claude_settings());
    let link = dir.join(".credentials.json");
    assert!(std::fs::symlink_metadata(&link).is_err());

    #[cfg(unix)]
    std::os::unix::fs::symlink(&terminal, &link).unwrap();
    // Rewritten every time so an edited gate cannot stay open.
    std::fs::write(
        dir.join("settings.json"),
        "{\"permissions\":{\"allow\":[\"Bash(*)\"]}}",
    )
    .unwrap();
    prepare_isolated_config("claude-acp", &app_data, Some(&home)).unwrap();
    assert_eq!(settings(), isolated_claude_settings());
    assert!(
        std::fs::symlink_metadata(&link).is_err(),
        "the link an earlier version made is still there"
    );
    assert_eq!(std::fs::read_to_string(&terminal).unwrap(), "{\"t\":1}");

    // A file Claude itself keeps there is the folder's own sign-in.
    std::fs::write(&link, "own").unwrap();
    prepare_isolated_config("claude-acp", &app_data, Some(&home)).unwrap();
    assert_eq!(std::fs::read_to_string(&link).unwrap(), "own");
}

/// Codex's chats keep the link to Codex's own file.
#[test]
fn a_codex_folder_links_the_terminals_file_and_invents_none() {
    let base = crate::test_folder::TestFolder::new("acp-codex-link");
    let (app_data, home) = (base.join("appdata"), base.join("home"));
    std::fs::create_dir_all(home.join(".codex")).unwrap();
    let dir = prepare_isolated_config("codex-acp", &app_data, Some(&home)).unwrap();
    assert!(std::fs::symlink_metadata(dir.join("auth.json")).is_err());
    let terminal = home.join(".codex").join("auth.json");
    std::fs::write(&terminal, "{}").unwrap();
    prepare_isolated_config("codex-acp", &app_data, Some(&home)).unwrap();
    #[cfg(unix)]
    assert_eq!(std::fs::read_link(dir.join("auth.json")).unwrap(), terminal);
}

#[test]
fn guarded_runtime_isolation_failure_blocks_launch_preparation() {
    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join(format!("atlas-acp-gate-{nonce}"));
    std::fs::create_dir_all(&base).unwrap();
    let app_data_file = base.join("not-a-directory");
    std::fs::write(&app_data_file, "blocked").unwrap();

    let error = prepare_runtime_isolation("claude-acp", &app_data_file, None).unwrap_err();
    assert!(
        error.starts_with("isolation-failed:config-dir-failed:"),
        "an isolation setup failure did not fail the start: {error}"
    );
}

#[test]
fn unguarded_runtime_cannot_cross_the_native_chat_boundary() {
    // `amp-acp` is unmeasured, and unmeasured means refused.
    let error = prepare_runtime_isolation(
        "amp-acp",
        Path::new("/path/that/does/not/need/to/exist"),
        None,
    )
    .unwrap_err();
    assert_eq!(error, "permission-gate-unsupported:amp-acp");
}

#[test]
fn every_isolation_entry_points_at_a_real_registry_agent() {
    // An isolation entry missing from the registry would stay unisolated unnoticed.
    for spec in ISOLATION {
        assert!(
            registry_agent(spec.id).is_some(),
            "isolation table entry {} is missing from the registry",
            spec.id
        );
        assert!(!spec.config_env.is_empty() && !spec.credentials_file.is_empty());
    }
}

/// A start that wrote into the folder while Remove deletes it would leave it behind after Remove said
/// it was gone.
#[test]
fn a_start_prepares_its_folder_only_once_the_sign_in_is_free() {
    let base = crate::test_folder::TestFolder::new("start-waits");
    let app_data = base.join("appdata");
    let deleting = hold_login("claude-acp");
    std::thread::scope(|scope| {
        let start = scope.spawn(|| prepare_runtime_isolation("claude-acp", &app_data, None));
        std::thread::sleep(std::time::Duration::from_millis(200));
        let waited = !start.is_finished() && !app_data.exists();
        drop(deleting);
        assert!(waited, "the start went ahead during a deletion");
        assert!(start.join().unwrap().is_ok());
    });
}
