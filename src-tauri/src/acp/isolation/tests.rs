use super::*;
use crate::acp::registry::registry_agent;
#[cfg(target_os = "macos")]
use keychain::{
    DELETE_ITEM, FIND_ITEM,
    test_support::{Deletion, KeychainStandIn},
};

/// One keychain call on the app folder's own item, as the stand-in logs it.
#[cfg(target_os = "macos")]
fn app_item_call(verb: &str, config_dir: &Path) -> Vec<String> {
    vec![
        verb.to_owned(),
        "-s".to_owned(),
        claude_credentials_service(config_dir),
    ]
}

/// The calls that ask about or delete the app folder's item as a whole, apart from the copy of the
/// terminal's login, which names an account.
#[cfg(target_os = "macos")]
fn app_item_calls(keychain: &KeychainStandIn, config_dir: &Path) -> Vec<Vec<String>> {
    let service = claude_credentials_service(config_dir);
    let mut calls = keychain.calls();
    calls.retain(|call| call.len() == 3 && call[2] == service);
    calls
}

/// A stand-in keychain holding the app folder's own item: a lookup prints its attributes, as
/// `security find-generic-password` does, and a delete succeeds.
#[cfg(target_os = "macos")]
fn keychain_holding_the_app_item(config_dir: &Path) -> KeychainStandIn {
    let service = claude_credentials_service(config_dir);
    let attributes = format!(
        "keychain: \"/Users/probe/Library/Keychains/login.keychain-db\"\n    \"svce\"<blob>=\"{service}\"\n"
    );
    KeychainStandIn::install(&[
        (&[FIND_ITEM, "-s", &service], &attributes),
        (&[DELETE_ITEM, "-s", &service], ""),
    ])
}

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
fn logged_out_is_only_true_when_the_tool_says_so() {
    // Measured `claude auth status` output.
    let out = r#"{"loggedIn": false, "authMethod": "none", "apiProvider": "firstParty"}"#;
    assert!(claude_status_is_logged_out(out));

    let ok = r#"{"loggedIn": true, "authMethod": "claude.ai", "subscriptionType": "max"}"#;
    assert!(!claude_status_is_logged_out(ok));
}

#[test]
fn unknown_status_is_never_read_as_logged_out() {
    // Undecidable output must not read as dead.
    for noise in [
        "",
        "not json",
        "{}",
        r#"{"loggedIn": null}"#,
        r#"{"loggedIn": "false"}"#,
    ] {
        assert!(
            !claude_status_is_logged_out(noise),
            "read unknown output as signed out: {noise:?}"
        );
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

    let dir = prepare_isolated_config("codex-acp", &app_data, Some(&home), None, "").unwrap();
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

#[test]
fn prepare_isolated_config_writes_our_settings_and_links_credentials() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-acp-cfg");
    let app_data = base.join("appdata");
    let home = base.join("home");
    std::fs::create_dir_all(home.join(".claude")).unwrap();
    std::fs::write(home.join(".claude").join(".credentials.json"), "{\"t\":1}").unwrap();
    #[cfg(target_os = "macos")]
    let keychain = KeychainStandIn::install(&[]);

    let dir = prepare_isolated_config("claude-acp", &app_data, Some(&home), None, "").unwrap();
    assert_eq!(
        std::fs::read_to_string(dir.join("settings.json")).unwrap(),
        isolated_claude_settings()
    );
    #[cfg(unix)]
    {
        let link = dir.join(".credentials.json");
        assert_eq!(
            std::fs::read_link(&link).unwrap(),
            home.join(".claude").join(".credentials.json"),
            "credentials must be linked, not copied"
        );
    }

    // Rewritten every time so an edited gate cannot stay open.
    std::fs::write(
        dir.join("settings.json"),
        "{\"permissions\":{\"allow\":[\"Bash(*)\"]}}",
    )
    .unwrap();
    let dir2 = prepare_isolated_config("claude-acp", &app_data, Some(&home), None, "").unwrap();
    assert_eq!(
        std::fs::read_to_string(dir2.join("settings.json")).unwrap(),
        isolated_claude_settings(),
        "re-preparing must restore our settings"
    );
    // Each preparation looks for an app item that would shadow the link, and deletes none.
    #[cfg(target_os = "macos")]
    {
        let find = app_item_call(FIND_ITEM, &dir);
        assert_eq!(app_item_calls(&keychain, &dir), [find.clone(), find]);
    }
}

#[test]
fn prepare_isolated_config_without_credentials_does_not_invent_a_link() {
    // No credentials means no link; the screen says to log in.
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-acp-nocred");
    let home = base.join("home");
    std::fs::create_dir_all(&home).unwrap();
    let dir = prepare_isolated_config("claude-acp", &base.join("appdata"), Some(&home), None, "")
        .unwrap();
    assert!(!dir.join(".credentials.json").exists());
}

#[test]
fn a_folder_signed_in_from_the_app_keeps_its_login_and_links_no_terminal_file() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-acp-signed");
    let app_data = base.join("appdata");
    let home = base.join("home");
    std::fs::create_dir_all(home.join(".claude")).expect("home");
    std::fs::write(home.join(".claude").join(".credentials.json"), "{\"t\":1}").expect("file");
    let dir = app_data.join("agent-config").join("claude-acp");
    std::fs::create_dir_all(&dir).expect("folder");
    std::fs::write(dir.join(".atlas-signed-in-here"), b"").expect("mark");

    let dir =
        prepare_isolated_config("claude-acp", &app_data, Some(&home), None, "").expect("prepared");
    assert!(
        std::fs::symlink_metadata(dir.join(".credentials.json")).is_err(),
        "the terminal's login was linked over the app's own sign-in"
    );
    assert!(signed_in_here(&dir));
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

    let error =
        prepare_runtime_isolation("claude-acp", &app_data_file, None, None, "").unwrap_err();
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
        None,
        "",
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

#[cfg(unix)]
#[test]
fn the_app_folder_status_check_ignores_an_inherited_environment() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-acp-status-env");
    std::fs::create_dir_all(&base).expect("base");
    // Each inherited variable the session drops stands in for an API key, which answers
    // "logged in" for any folder.
    let dropped = crate::acp::launch::runtime_environment::inherited_names_dropped_for(
        "claude-acp",
        &["CLAUDE_CONFIG_DIR"],
    );
    let any_passed_on = crate::acp::launch::runtime_environment::any_passed_on_in_shell(&dropped);
    let cli = base.join("claude");
    crate::test_program::write_stand_in(
        &cli,
        &format!(
            "if {any_passed_on}; then echo '{{\"loggedIn\":true}}'; else echo '{{\"loggedIn\":false}}'; fi"
        ),
    );
    let logged_out = probe_isolated_logged_out(&cli, &base, "/bin");
    assert_eq!(logged_out, Some(true));
}

/// The doctor's shadow check reads the item's presence from the lookup alone.
#[cfg(target_os = "macos")]
#[test]
fn the_doctor_learns_whether_the_app_item_exists() {
    let dir = crate::test_folder::TestFolder::new("acp-shadow-present");
    {
        let keychain = keychain_holding_the_app_item(&dir);
        assert_eq!(shadow_credentials_present(&dir), Some(true));
        assert_eq!(keychain.calls(), [app_item_call(FIND_ITEM, &dir)]);
    }
    {
        let keychain = KeychainStandIn::install(&[]);
        assert_eq!(shadow_credentials_present(&dir), Some(false));
        assert_eq!(keychain.calls(), [app_item_call(FIND_ITEM, &dir)]);
    }
    let _locked = KeychainStandIn::locked();
    assert_eq!(
        shadow_credentials_present(&dir),
        None,
        "a keychain that does not answer read as one without the item"
    );
}

/// A start copies the terminal's login. Were it to do so while Remove deletes, the sign-in would be
/// back after Remove said it was gone.
#[test]
fn a_start_prepares_its_folder_only_once_the_sign_in_is_free() {
    let base = crate::test_folder::TestFolder::new("start-waits");
    let app_data = base.join("appdata");
    let deleting = hold_login("claude-acp");
    std::thread::scope(|scope| {
        let start =
            scope.spawn(|| prepare_runtime_isolation("claude-acp", &app_data, None, None, "/bin"));
        std::thread::sleep(std::time::Duration::from_millis(200));
        let waited = !start.is_finished() && !app_data.exists();
        drop(deleting);
        assert!(waited, "the start went ahead during a deletion");
        assert!(start.join().unwrap().is_ok());
    });
}

/// The deletion of a dead item can raise a dialog nobody answers. The conversation starts without it.
#[cfg(target_os = "macos")]
#[test]
fn a_deletion_that_never_ends_does_not_hold_a_start() {
    let base = crate::test_folder::TestFolder::new("acp-shadow-stuck");
    let home = base.join("home");
    std::fs::create_dir_all(home.join(".claude")).expect("home");
    std::fs::write(home.join(".claude").join(".credentials.json"), "{}").expect("file");
    let app_data = base.join("appdata");
    let service = claude_credentials_service(&app_data.join("agent-config").join("claude-acp"));
    let cli = base.join("claude");
    crate::test_program::write_stand_in(&cli, r#"echo '{"loggedIn": false}'"#);
    let keychain = KeychainStandIn::holding(&service, 1, Deletion::NeverEnds);
    let started = std::time::Instant::now();

    prepare_isolated_config("claude-acp", &app_data, Some(&home), Some(&cli), "/bin")
        .expect("prepared");

    assert!(
        started.elapsed() < std::time::Duration::from_secs(30),
        "the start waited for the deletion"
    );
    assert!(keychain.calls().iter().any(|call| call[0] == DELETE_ITEM));
}

/// An app item shadowing the linked terminal login is deleted only when the folder's own status
/// check says signed out; a working item, or no way to ask, keeps it.
#[cfg(target_os = "macos")]
#[test]
fn a_shadowing_item_is_deleted_only_once_the_folder_says_it_is_signed_out() {
    for (status, deleted) in [
        (None, false),
        (Some(r#"{"loggedIn": true}"#), false),
        (Some(r#"{"loggedIn": false}"#), true),
    ] {
        let base = crate::test_folder::TestFolder::new("acp-shadow");
        let home = base.join("home");
        std::fs::create_dir_all(home.join(".claude")).expect("home");
        std::fs::write(home.join(".claude").join(".credentials.json"), "{\"t\":1}").expect("file");
        let app_data = base.join("appdata");
        let config_dir = app_data.join("agent-config").join("claude-acp");
        let cli = status.map(|status| {
            let cli = base.join("claude");
            crate::test_program::write_stand_in(&cli, &format!("echo '{status}'"));
            cli
        });
        let keychain = keychain_holding_the_app_item(&config_dir);

        let dir =
            prepare_isolated_config("claude-acp", &app_data, Some(&home), cli.as_deref(), "/bin")
                .expect("prepared");

        assert_eq!(dir, config_dir);
        let mut expected = vec![app_item_call(FIND_ITEM, &dir)];
        if deleted {
            expected.push(app_item_call(DELETE_ITEM, &dir));
        }
        assert_eq!(
            app_item_calls(&keychain, &dir),
            expected,
            "status {status:?}"
        );
    }
}
