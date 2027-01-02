use super::super::{Host, Platform, read_scopes, scope_locations};
use super::fields::{UNKNOWN_MAX_CHARS, capped};
use machine_calls::terminal_profiles::{MAX_TERMINAL_PROFILES, TERMINAL_PROFILE_ROOT};
use serde_json::{Value, json};
use std::fs;
use std::path::{Path, PathBuf};

/// A scratch home, system folder and repository; nothing outside the test's own folder is read.
struct Scratch {
    base: crate::test_folder::TestFolder,
}

impl Scratch {
    fn new() -> Self {
        Self {
            base: crate::test_folder::TestFolder::canonical("skip-asking"),
        }
    }

    fn folder(&self, relative: &str) -> PathBuf {
        let path = self.base.join(relative);
        fs::create_dir_all(&path).unwrap();
        path
    }

    fn put(&self, relative: &str, content: impl AsRef<[u8]>) -> PathBuf {
        let path = self.base.join(relative);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, content).unwrap();
        path
    }

    fn host(&self) -> Host {
        Host {
            platform: Platform::current(),
            home: Some(self.folder("home")),
            claude_config_dir: None,
            claude_managed: Some(self.folder("system/managed")),
            codex_system: Some(self.folder("system/etc")),
        }
    }

    fn repository(&self) -> PathBuf {
        self.folder("repo")
    }

    #[expect(
        clippy::unused_self,
        reason = "a step of the fixture, called on it like the others"
    )]
    fn profiles_root(&self) -> String {
        format!("home/{}", TERMINAL_PROFILE_ROOT.join("/"))
    }

    /// A terminal profile's `home` folder, with its settings when given.
    fn profile(&self, name: &str, settings: Option<&str>) -> PathBuf {
        let home = self.folder(&format!("{}/{name}/home", self.profiles_root()));
        if let Some(settings) = settings {
            fs::write(home.join("settings.json"), settings).unwrap();
        }
        home
    }

    fn put_scope(&self, scope: &str, settings: &str) {
        let relative = match scope {
            "managed" => format!(
                "system/managed/{}",
                scope_locations(Platform::current())[3].relative.join("/")
            ),
            "local" => "repo/.claude/settings.local.json".to_string(),
            "project" => "repo/.claude/settings.json".to_string(),
            "user" => "home/.claude/settings.json".to_string(),
            other => panic!("no scope {other}"),
        };
        self.put(&relative, settings);
    }
}

fn read(host: &Host, repository: &Path) -> Value {
    serde_json::to_value(read_scopes(host, repository, &[])).unwrap()
}

fn row<'a>(scopes: &'a Value, key: &str) -> &'a Value {
    scopes["skipAsking"]["rows"]
        .as_array()
        .unwrap()
        .iter()
        .find(|row| row["key"] == key)
        .unwrap_or_else(|| panic!("no row {key}"))
}

fn line<'a>(row: &'a Value, file_id: &str) -> &'a Value {
    row["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|line| line["fileId"] == file_id)
        .unwrap_or_else(|| panic!("no line {file_id}"))
}

fn file_id(scope: &str) -> String {
    format!("claude-{scope}")
}

#[test]
fn each_rule_gives_what_its_doc_sentence_says() {
    let table: Value = serde_json::from_str(include_str!(
        "../../../../../../tests/fixtures/harness-skip-asking.json"
    ))
    .unwrap();
    for case in table["cases"].as_array().unwrap() {
        let name = case["name"].as_str().unwrap();
        assert!(
            case["doc"].as_str().is_some_and(|doc| !doc.is_empty()),
            "{name}"
        );
        let scratch = Scratch::new();
        let repository = scratch.repository();
        for (scope, text) in case["raw"].as_object().into_iter().flatten() {
            scratch.put_scope(scope, text.as_str().unwrap());
        }
        for (scope, settings) in case["files"].as_object().unwrap() {
            if scope == "homes" {
                for (index, home) in settings.as_array().unwrap().iter().enumerate() {
                    scratch.profile(&format!("p{index}"), Some(&home.to_string()));
                }
            } else {
                scratch.put_scope(scope, &settings.to_string());
            }
        }
        let scopes = read(&scratch.host(), &repository);
        let row = row(&scopes, case["row"].as_str().unwrap());
        let folder = &row["folders"][0];
        let expect = case["expect"].as_object().unwrap();
        let across = expect.contains_key("folders");
        for (key, want) in expect {
            let got = match key.as_str() {
                "source" => folder["source"]["scope"].clone(),
                "bypassWarning" => folder["bypassWarning"]["skippedBy"]["scope"].clone(),
                "folders" => json!(row["folders"].as_array().unwrap().len()),
                "agree" | "skips" if across => row[key].clone(),
                "untrusted" | "unknown" | "unknownType" | "value" | "unset" | "skips" => {
                    folder[key].clone()
                }
                other => panic!("{name}: no expectation {other}"),
            };
            assert_eq!(&got, want, "{name}: {key} in {row}");
        }
        for (scope, ignored) in case["lines"].as_object().into_iter().flatten() {
            assert_eq!(
                &line(row, &file_id(scope))["ignored"],
                ignored,
                "{name}: {scope}"
            );
        }
        for (scope, meaning) in case["unknownLines"].as_object().into_iter().flatten() {
            let unknown: Vec<&Value> = line(row, &file_id(scope))["values"]
                .as_array()
                .unwrap()
                .iter()
                .map(|value| &value["unknown"])
                .filter(|unknown| !unknown.is_null())
                .collect();
            assert_eq!(unknown, [meaning], "{name}: {scope}");
        }
    }
}

#[test]
fn with_every_key_unset_two_of_four_skip_asking_by_default() {
    let scratch = Scratch::new();
    let scopes = read(&scratch.host(), &scratch.repository());
    let group = &scopes["skipAsking"];
    assert_eq!(group["count"], 4);
    assert_eq!(group["on"], 2);
    assert_eq!(group["unresolved"], 0);
    let keys: Vec<&str> = group["rows"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["key"].as_str().unwrap())
        .collect();
    assert_eq!(keys, ["mode", "sandbox", "projectMcp", "inbound"]);
    for (key, skips) in [
        ("mode", true),
        ("sandbox", false),
        ("projectMcp", false),
        ("inbound", true),
    ] {
        let answer = &row(&scopes, key)["folders"][0];
        assert_eq!(answer["unset"], true, "{key}");
        assert_eq!(answer["skips"], skips, "{key}");
    }
}

#[test]
fn folders_that_agree_show_one_value_and_folders_that_differ_are_listed() {
    let scratch = Scratch::new();
    let repository = scratch.repository();
    let accept = r#"{"crossSessionInbound":"accept"}"#;
    scratch.put_scope("user", accept);
    scratch.profile("a", Some(accept));
    scratch.profile("b", Some(accept));
    let scopes = read(&scratch.host(), &repository);
    let folders = scopes["skipAsking"]["folders"].as_array().unwrap();
    let ids: Vec<&str> = folders
        .iter()
        .map(|folder| folder["id"].as_str().unwrap())
        .collect();
    assert_eq!(ids, ["claude-user", "claude-home-1", "claude-home-2"]);
    let inbound = row(&scopes, "inbound");
    assert_eq!(inbound["agree"], true);
    assert_eq!(inbound["folders"].as_array().unwrap().len(), 3);
    assert_eq!(inbound["folders"][1]["source"]["fileId"], "claude-home-1");

    scratch.profile("b", Some(r#"{"crossSessionInbound":"hold"}"#));
    let scopes = read(&scratch.host(), &repository);
    let inbound = row(&scopes, "inbound");
    assert_eq!(inbound["agree"], false);
    assert_eq!(inbound["skips"], true);
    let values: Vec<&str> = inbound["folders"]
        .as_array()
        .unwrap()
        .iter()
        .map(|folder| folder["value"].as_str().unwrap())
        .collect();
    assert_eq!(values, ["accept", "accept", "hold"]);
}

#[test]
fn the_same_value_from_another_kind_of_source_differs() {
    let scratch = Scratch::new();
    let repository = scratch.repository();
    scratch.put_scope("user", r#"{"crossSessionInbound":"accept"}"#);
    scratch.profile("a", Some("{}"));
    let scopes = read(&scratch.host(), &repository);
    let inbound = row(&scopes, "inbound");
    assert_eq!(
        inbound["folders"][0]["value"],
        inbound["folders"][1]["value"]
    );
    assert_eq!(inbound["agree"], false);
}

#[test]
fn the_same_value_set_in_another_kind_of_file_differs() {
    let scratch = Scratch::new();
    let repository = scratch.repository();
    scratch.put_scope("user", r#"{"crossSessionInbound":"hold"}"#);
    scratch.put_scope("project", r#"{"crossSessionInbound":"hold"}"#);
    scratch.profile("a", Some("{}"));
    let scopes = read(&scratch.host(), &repository);
    let inbound = row(&scopes, "inbound");
    let sources: Vec<(&Value, &Value)> = inbound["folders"]
        .as_array()
        .unwrap()
        .iter()
        .map(|folder| (&folder["value"], &folder["source"]["scope"]))
        .collect();
    assert_eq!(
        sources,
        [
            (&json!("hold"), &json!("user")),
            (&json!("hold"), &json!("project"))
        ]
    );
    assert_eq!(inbound["agree"], false);
}

#[test]
fn folders_differ_when_only_the_bypass_warning_or_the_untrusted_reading_does() {
    let scratch = Scratch::new();
    let repository = scratch.repository();
    scratch.profile("a", Some(r#"{"skipDangerousModePermissionPrompt":true}"#));
    let scopes = read(&scratch.host(), &repository);
    let mode = row(&scopes, "mode");
    assert_eq!(mode["folders"][0]["value"], mode["folders"][1]["value"]);
    assert_eq!(
        mode["folders"][0]["bypassWarning"]["skippedBy"],
        Value::Null
    );
    assert_eq!(
        mode["folders"][1]["bypassWarning"]["skippedBy"]["scope"],
        "user"
    );
    assert_eq!(mode["agree"], false);

    scratch.profile("a", Some(r#"{"enableAllProjectMcpServers":true}"#));
    scratch.put_scope("project", r#"{"enableAllProjectMcpServers":false}"#);
    let scopes = read(&scratch.host(), &repository);
    let mcp = row(&scopes, "projectMcp");
    assert_eq!(mcp["folders"][0]["value"], "off");
    assert_eq!(mcp["folders"][1]["value"], "off");
    assert_eq!(mcp["folders"][0]["untrusted"], Value::Null);
    assert_eq!(mcp["folders"][1]["untrusted"], "on");
    assert_eq!(mcp["agree"], false);
}

#[test]
fn a_value_of_another_type_keeps_only_its_type_and_its_rules_unknown_meaning() {
    let scratch = Scratch::new();
    let repository = scratch.repository();
    scratch.put_scope(
        "user",
        r#"{"crossSessionInbound":true,"enableAllProjectMcpServers":"true","disableAutoMode":true}"#,
    );
    let scopes = read(&scratch.host(), &repository);
    let shown = |row: &Value, field: &str| -> Value {
        line(row, "claude-user")["values"]
            .as_array()
            .unwrap()
            .iter()
            .find(|value| value["field"] == field)
            .cloned()
            .unwrap()
    };
    let inbound = row(&scopes, "inbound");
    assert_eq!(inbound["folders"][0]["value"], "hold");
    assert_eq!(inbound["folders"][0]["unknownType"], "boolean");
    assert_eq!(
        shown(inbound, "crossSessionInbound"),
        json!({ "field": "crossSessionInbound", "literal": null, "wrongType": "boolean", "unknown": "held" })
    );
    let mcp = row(&scopes, "projectMcp");
    assert_eq!(mcp["folders"][0]["value"], "off");
    assert_eq!(mcp["folders"][0]["unset"], true);
    assert_eq!(
        shown(mcp, "enableAllProjectMcpServers"),
        json!({ "field": "enableAllProjectMcpServers", "literal": null, "wrongType": "string", "unknown": "other" })
    );
    let mode = row(&scopes, "mode");
    assert_eq!(mode["folders"][0]["value"], "auto");
    assert_eq!(shown(mode, "disableAutoMode")["unknown"], "other");
    assert_eq!(scopes["skipAsking"]["unresolved"], 0);

    scratch.put_scope("managed", r#"{"crossSessionInbound":1}"#);
    let scopes = read(&scratch.host(), &repository);
    let inbound = row(&scopes, "inbound");
    assert_eq!(inbound["folders"][0]["value"], "refuse");
    assert_eq!(inbound["folders"][0]["source"]["scope"], "managed");
    assert_eq!(inbound["folders"][0]["unknownType"], "number");
}

#[test]
fn a_repeated_key_keeps_its_last_value_and_the_rest_of_the_file() {
    let scratch = Scratch::new();
    let repository = scratch.repository();
    scratch.put_scope(
        "user",
        r#"{"hooks":{"PreToolUse":[{"hooks":[{"type":"command","command":"guard.sh"}]}]},
            "crossSessionInbound":"hold","crossSessionInbound":"accept",
            "permissions":{"allow":["Read","Edit"],"defaultMode":"plan","defaultMode":"acceptEdits"}}"#,
    );
    let scopes = read(&scratch.host(), &repository);
    let user = scopes["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|file| file["id"] == "claude-user")
        .unwrap();
    assert_eq!(user["status"], "read");
    assert_eq!(user["hooks"][0]["command"], "guard.sh");
    assert_eq!(user["permissionCounts"]["allow"], 2);
    assert_eq!(row(&scopes, "inbound")["folders"][0]["value"], "accept");
    assert_eq!(row(&scopes, "mode")["folders"][0]["value"], "acceptEdits");
}

#[test]
fn a_picked_repository_settings_file_is_not_a_settings_folder() {
    let scratch = Scratch::new();
    let repository = scratch.repository();
    scratch.folder("other/.git");
    let picked = scratch.put(
        "other/.claude/settings.json",
        r#"{"permissions":{"defaultMode":"bypassPermissions"}}"#,
    );
    let outside = scratch.put("loose/settings.json", r#"{"crossSessionInbound":"refuse"}"#);
    let mut held = Vec::new();
    for file in [&picked, &outside] {
        assert!(matches!(
            super::super::picked::hold_picked(&mut held, file, &[]),
            super::super::picked::PickOutcome::Held { .. }
        ));
    }
    let scopes = serde_json::to_value(read_scopes(&scratch.host(), &repository, &held)).unwrap();
    let ids: Vec<&str> = scopes["skipAsking"]["folders"]
        .as_array()
        .unwrap()
        .iter()
        .map(|folder| folder["id"].as_str().unwrap())
        .collect();
    assert_eq!(ids, ["claude-user", "picked-2"]);
    let mode = row(&scopes, "mode");
    assert_eq!(mode["folders"][0]["value"], "auto");
    assert_eq!(mode["folders"][1]["value"], "auto");
    assert_eq!(row(&scopes, "inbound")["folders"][1]["value"], "refuse");
    assert!(
        scopes["files"]
            .as_array()
            .unwrap()
            .iter()
            .any(|file| file["id"] == "picked-1"),
        "the picked file is still listed for its hooks"
    );
}

#[test]
fn a_profile_folder_name_is_shown_without_bidi_or_format_characters() {
    let scratch = Scratch::new();
    let repository = scratch.repository();
    let home = scratch.profile("a\u{202E}emoh\u{200B}", Some("{}"));
    let scopes = read(&scratch.host(), &repository);
    let folder = &scopes["skipAsking"]["folders"][1];
    assert_eq!(folder["id"], "claude-home-1");
    let path = folder["path"].as_str().unwrap();
    // Separator-free: Windows paths use `\\`.
    let segments: Vec<&str> = path.split(['/', '\\']).collect();
    assert!(segments.ends_with(&["aemoh", "home"]), "{path}");
    assert!(
        !path.contains('\u{202E}') && !path.contains('\u{200B}'),
        "{path}"
    );
    let file = scopes["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|file| file["id"] == "claude-home-1")
        .unwrap();
    let shown = file["path"].as_str().unwrap();
    assert!(
        !shown.contains('\u{202E}') && !shown.contains('\u{200B}'),
        "{shown}"
    );
    // Copy path copies the folder as it is on disk.
    let real = PathBuf::from(file["realPath"].as_str().unwrap());
    assert_eq!(real, home.join("settings.json"));
    assert!(real.exists(), "{}", real.display());
}

/// A folder name with a line break or an escape could run a command when its path is pasted, so
/// no path to copy is returned for it. Windows does not allow such names.
#[cfg(unix)]
#[test]
fn a_profile_folder_name_with_a_control_character_has_no_path_to_copy() {
    test_folder::allow_names_windows_cannot_have();
    let scratch = Scratch::new();
    let repository = scratch.repository();
    scratch.profile("x\n\u{1b}[201~echo pwned\n", Some("{}"));
    let scopes = read(&scratch.host(), &repository);
    let file = scopes["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|file| file["id"] == "claude-home-1")
        .unwrap();
    assert!(file["realPath"].is_null(), "{}", file["realPath"]);
    let shown = file["path"].as_str().unwrap();
    assert!(!shown.chars().any(char::is_control), "{shown:?}");
    let user = scopes["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|file| file["id"] == "claude-user")
        .unwrap();
    assert!(user["realPath"].is_string(), "a plain path is still copied");
}

fn hooks_off(scopes: &Value) -> Vec<(Value, Value)> {
    scopes["skipAsking"]["hooksOff"]
        .as_array()
        .unwrap()
        .iter()
        .map(|off| (off["folderId"].clone(), off["fileId"].clone()))
        .collect()
}

#[test]
fn a_user_files_disable_all_hooks_turns_hooks_off_only_in_its_own_folder() {
    let scratch = Scratch::new();
    let repository = scratch.repository();
    scratch.put_scope("user", r#"{"disableAllHooks": false}"#);
    scratch.profile("off", Some(r#"{"disableAllHooks": true}"#));
    scratch.profile("plain", Some("{}"));
    let scopes = read(&scratch.host(), &repository);
    let ids: Vec<&str> = scopes["skipAsking"]["folders"]
        .as_array()
        .unwrap()
        .iter()
        .map(|folder| folder["id"].as_str().unwrap())
        .collect();
    assert_eq!(ids, ["claude-user", "claude-home-1", "claude-home-2"]);
    assert_eq!(
        hooks_off(&scopes),
        [(json!("claude-home-1"), json!("claude-home-1"))]
    );
}

#[test]
fn a_shared_files_disable_all_hooks_decides_in_every_folder_above_the_user_files() {
    let scratch = Scratch::new();
    let repository = scratch.repository();
    scratch.put_scope("user", r#"{"disableAllHooks": true}"#);
    scratch.profile("p", Some(r#"{"disableAllHooks": true}"#));
    scratch.put_scope("project", r#"{"disableAllHooks": false}"#);
    assert_eq!(hooks_off(&read(&scratch.host(), &repository)), []);
    scratch.put_scope("local", r#"{"disableAllHooks": true}"#);
    assert_eq!(
        hooks_off(&read(&scratch.host(), &repository)),
        [
            (json!("claude-user"), json!("claude-local")),
            (json!("claude-home-1"), json!("claude-local")),
        ]
    );
}

#[test]
fn a_profile_home_is_a_user_file_for_hooks_and_counts_too() {
    let scratch = Scratch::new();
    let repository = scratch.repository();
    let settings = json!({
        "permissions": { "allow": ["Read"] },
        "hooks": { "PreToolUse": [ { "matcher": "Bash", "hooks": [ { "type": "command", "command": "guard.sh" } ] } ] }
    });
    scratch.profile("work", Some(&settings.to_string()));
    let scopes = read(&scratch.host(), &repository);
    let home = scopes["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|file| file["id"] == "claude-home-1")
        .expect("the profile home's settings file");
    assert_eq!(home["scope"], "user");
    assert_eq!(home["tool"], "claude-code");
    assert_eq!(home["picked"], false);
    assert_eq!(home["hooks"][0]["command"], "guard.sh");
    assert_eq!(home["permissionCounts"]["allow"], 1);
}

#[test]
fn the_apps_own_config_folder_is_read_once() {
    let scratch = Scratch::new();
    let repository = scratch.repository();
    let profile = scratch.profile("a", Some(r#"{"crossSessionInbound":"refuse"}"#));
    let mut host = scratch.host();
    host.claude_config_dir = Some(profile);
    let scopes = read(&host, &repository);
    assert_eq!(scopes["skipAsking"]["folders"].as_array().unwrap().len(), 2);

    let own = scratch.folder("elsewhere/claude");
    fs::write(
        own.join("settings.json"),
        r#"{"crossSessionInbound":"hold"}"#,
    )
    .unwrap();
    host.claude_config_dir = Some(own);
    let scopes = read(&host, &repository);
    let folders = scopes["skipAsking"]["folders"].as_array().unwrap();
    assert_eq!(folders.len(), 3);
    assert!(folders[1]["path"].as_str().unwrap().ends_with("claude"));
}

#[test]
fn past_sixteen_profile_homes_the_rest_are_counted_not_read() {
    let scratch = Scratch::new();
    let repository = scratch.repository();
    for index in 0..=MAX_TERMINAL_PROFILES {
        scratch.profile(&format!("p{index:02}"), Some("{}"));
    }
    let scopes = read(&scratch.host(), &repository);
    let group = &scopes["skipAsking"];
    assert_eq!(group["homesNotRead"], 1);
    assert_eq!(
        group["folders"].as_array().unwrap().len(),
        MAX_TERMINAL_PROFILES + 1
    );
}

#[cfg(unix)]
#[test]
fn a_linked_home_is_not_followed_and_a_linked_user_file_leaves_rows_incomplete() {
    use std::os::unix::fs::symlink;

    let scratch = Scratch::new();
    let repository = scratch.repository();
    let elsewhere = scratch.folder("elsewhere/home");
    fs::write(
        elsewhere.join("settings.json"),
        r#"{"crossSessionInbound":"accept"}"#,
    )
    .unwrap();
    let linked_profile = scratch.folder(&format!("{}/linked", scratch.profiles_root()));
    symlink(&elsewhere, linked_profile.join("home")).unwrap();
    symlink(
        scratch.base.join("elsewhere"),
        scratch
            .base
            .join(format!("{}/whole", scratch.profiles_root())),
    )
    .unwrap();
    scratch.put(
        "dotfiles/settings.json",
        r#"{"crossSessionInbound":"refuse"}"#,
    );
    fs::create_dir_all(scratch.base.join("home/.claude")).unwrap();
    symlink(
        scratch.base.join("dotfiles/settings.json"),
        scratch.base.join("home/.claude/settings.json"),
    )
    .unwrap();

    let scopes = read(&scratch.host(), &repository);
    let group = &scopes["skipAsking"];
    assert_eq!(group["folders"].as_array().unwrap().len(), 1, "{group}");
    assert_eq!(group["unresolved"], 4);
    for row in group["rows"].as_array().unwrap() {
        assert_eq!(row["leftOut"], json!(["claude-user"]), "{row}");
    }
    let user = scopes["files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|file| file["id"] == "claude-user")
        .unwrap();
    assert_eq!(user["failure"], "link");
    assert_eq!(row(&scopes, "inbound")["folders"][0]["unset"], true);
}

#[test]
fn a_broken_file_is_left_out_by_its_status_and_comes_back_when_fixed() {
    let scratch = Scratch::new();
    let repository = scratch.repository();
    scratch.put_scope("user", r#"{"crossSessionInbound":"hold",}"#);
    let scopes = read(&scratch.host(), &repository);
    assert_eq!(scopes["skipAsking"]["unresolved"], 4);
    assert_eq!(row(&scopes, "inbound")["leftOut"], json!(["claude-user"]));
    assert_eq!(row(&scopes, "inbound")["folders"][0]["value"], "accept");

    scratch.put_scope("user", r#"{"crossSessionInbound":"hold"}"#);
    let scopes = read(&scratch.host(), &repository);
    assert_eq!(scopes["skipAsking"]["unresolved"], 0);
    assert_eq!(row(&scopes, "inbound")["folders"][0]["value"], "hold");
}

#[test]
fn an_unknown_value_is_cut_and_stripped() {
    let text = format!("a\u{202E}b\u{0007}c\u{2066}{}", "d".repeat(100));
    let cut = capped(&text);
    assert_eq!(cut.chars().count(), UNKNOWN_MAX_CHARS);
    assert!(cut.starts_with("abcd"));
    assert_eq!(capped("  \u{200F}hold\n"), "  hold");
    assert_eq!(
        capped("h\u{200B}o\u{FEFF}l\u{2028}d\u{2060}\u{E0041}"),
        "hold"
    );
}

/// The reader opens and parses files and runs Git; it creates, writes, moves and removes nothing.
#[test]
fn the_settings_reader_holds_no_write_call() {
    let sources = [
        include_str!("../../harness_scopes.rs"),
        include_str!("../git.rs"),
        include_str!("../open.rs"),
        include_str!("../parse.rs"),
        include_str!("../paths.rs"),
        include_str!("../picked.rs"),
        include_str!("../push_times.rs"),
        include_str!("../skip_asking.rs"),
        include_str!("fields.rs"),
        include_str!("rules.rs"),
        include_str!("../../../../machine-calls/src/terminal_profiles.rs"),
    ];
    for source in sources {
        // An inline test module writes its fixtures; the reader above it is what is checked.
        let body = &source[..source.find("\nmod tests {").unwrap_or(source.len())];
        for writer in [
            "fs::write",
            "File::create",
            "create_dir",
            ".write(true)",
            ".append(true)",
            ".create(true)",
            "remove_file",
            "remove_dir",
            "fs::rename",
            "fs::copy",
            "set_permissions",
            "write_all",
        ] {
            assert!(
                !body.contains(writer),
                "the reader must not write: found {writer}"
            );
        }
    }
}

#[test]
fn a_managed_false_keeps_hooks_on_above_a_local_or_project_true() {
    let scratch = Scratch::new();
    let repository = scratch.repository();
    scratch.put_scope("managed", r#"{"disableAllHooks": false}"#);
    scratch.put_scope("local", r#"{"disableAllHooks": true}"#);
    scratch.put_scope("project", r#"{"disableAllHooks": true}"#);
    scratch.profile("p", Some(r#"{"disableAllHooks": true}"#));
    assert_eq!(hooks_off(&read(&scratch.host(), &repository)), []);
}

#[test]
fn with_no_home_folder_hooks_off_names_no_folder() {
    let scratch = Scratch::new();
    let repository = scratch.repository();
    scratch.put_scope("local", r#"{"disableAllHooks": true}"#);
    let host = Host {
        home: None,
        ..scratch.host()
    };
    let scopes = read(&host, &repository);
    assert_eq!(scopes["skipAsking"]["folders"], json!([]));
    assert_eq!(hooks_off(&scopes), [(Value::Null, json!("claude-local"))]);
}
