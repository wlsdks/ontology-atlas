//! The files are as `claude-agent-acp` 0.119.2 and `codex-acp` 2.18.0 were seen to write and read them.

use std::fs;
use std::path::Path;
use std::sync::Arc;

use machine_calls::process_key::ProcessKey;
use serde_json::{Value, json};
use turn_judge::Asking;

use super::KeptAllows;
use crate::acp::launch::codex_config::{AtlasServers, VaultServer};
use crate::acp::session::AcpSessions;
use crate::acp::session::fix_scope::fixture::FixFixture;
use crate::acp::session::registry::{HeldBy, NewSession};
use crate::acp::session::tests::{AtOnce, ControlledWriter, HANG_DETECTOR, send};
use crate::connectors::codex_registrations::ProjectSettings;
use crate::test_folder::TestFolder;

fn allow(folder: &Path, rules: &Value) {
    let settings = json!({ "permissions": { "allow": rules } });
    write(folder, &settings.to_string());
}

fn write(folder: &Path, settings: &str) {
    fs::create_dir_all(folder.join(".claude")).unwrap();
    fs::write(folder.join(super::CLAUDE_LOCAL_SETTINGS), settings).unwrap();
}

/// A repository with a folder in it.
fn repository(label: &str) -> TestFolder {
    let repository = TestFolder::plain(label);
    fs::create_dir_all(repository.join(".git")).unwrap();
    fs::create_dir_all(repository.join("atlas/notes")).unwrap();
    repository
}

#[test]
fn claude_goes_by_a_rule_it_was_not_told_to_ask_about() {
    let repository = repository("kept-allow");
    let vault = repository.join("atlas");
    allow(&repository, &json!(["Bash(git add *)"]));
    let told = KeptAllows::of_claude(&vault, Asking::EveryWrite);
    assert!(
        !told.let_a_write_go(),
        "[R-TURN-14] it began with word of the rule and asks about it"
    );
    let untold = KeptAllows::of_claude(&vault, Asking::ByTheRule);
    assert!(untold.let_a_write_go());

    // Claude Code takes one that is added while it runs.
    allow(
        &repository,
        &json!(["Bash(git add *)", "mcp__lamps__switch"]),
    );
    assert!(told.let_a_write_go());
    allow(&repository, &json!([]));
    assert!(!untold.let_a_write_go());
    allow(&vault, &json!(["Edit"]));
    assert!(untold.let_a_write_go());
}

#[test]
fn a_linked_worktree_goes_by_the_rules_of_the_main_checkout() {
    let fix = FixFixture::new();
    let program = KeptAllows::of_claude(&fix.started_worktree, Asking::ByTheRule);
    assert!(!program.let_a_write_go());
    allow(&fix.checkout, &json!(["Bash(npm test)"]));
    assert!(program.let_a_write_go());
}

#[test]
fn a_file_counts_as_claude_reads_it() {
    let repository = repository("kept-allow-read");
    let program = KeptAllows::of_claude(&repository, Asking::ByTheRule);
    let goes = |settings: &str| {
        write(&repository, settings);
        program.let_a_write_go()
    };
    assert!(goes(
        "\u{feff}{\"permissions\":{\"allow\":[\"Bash(git add *)\"]}}"
    ));
    assert!(goes(r#"{"permissions":{"allow":[5,"Bash(git add *)"]}}"#));
    // No conversation opens beside one that is no JSON.
    assert!(!goes(r#"{"permissions":{"allow":["Bash(git add *)"],}}"#));
    assert!(!goes(
        r#"{"permissions":{"allow":["Read(./docs/**)","Grep"]}}"#
    ));
    assert!(!goes(r#"{"permissions":{"deny":["Bash(git add *)"]}}"#));
}

fn session_of(kept_allows: KeptAllows) -> (AcpSessions, Arc<std::sync::Mutex<Vec<u8>>>) {
    let sessions = AcpSessions::default();
    let program = ControlledWriter::recording();
    let written = Arc::clone(&program.bytes);
    let session = NewSession {
        runtime_id: "claude-acp".to_string(),
        key: ProcessKey::fixture(36),
        page: sessions.page_of("main"),
        held_by: HeldBy::Page,
        vault_root: "/vault".into(),
        fix: None,
        kept_allows,
    };
    sessions
        .insert_session("talk".to_string(), session, AtOnce(program))
        .unwrap();
    (sessions, written)
}

#[test]
fn the_request_that_opens_a_conversation_tells_claude_what_to_ask_about() {
    let repository = repository("kept-allow-told");
    allow(
        &repository,
        &json!(["Bash(git add *)", "mcp__lamps__switch"]),
    );
    let (sessions, written) = session_of(KeptAllows::of_claude(&repository, Asking::EveryWrite));
    let load = json!({
        "jsonrpc": "2.0", "id": 2, "method": "session/load",
        "params": { "sessionId": "s1", "_meta": { "claudeCode": { "emitRawSDKMessages": [] } } },
    });
    send(&sessions, "talk", &load.to_string(), HANG_DETECTOR).unwrap();
    let mode = json!({ "jsonrpc": "2.0", "id": 3, "method": "session/set_mode", "params": {} });
    send(&sessions, "talk", &mode.to_string(), HANG_DETECTOR).unwrap();

    let lines = String::from_utf8(written.lock().unwrap().clone()).unwrap();
    let lines: Vec<Value> = lines
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    let mut told = load;
    told["params"]["_meta"]["claudeCode"]["options"] = json!({
        "settings": { "permissions": { "ask": ["Bash(git add *)", "mcp__lamps__switch"] } },
    });
    assert_eq!(lines, [told, mode]);
}

#[test]
fn an_opening_with_nothing_to_tell_goes_as_it_is() {
    let repository = repository("kept-allow-none");
    let opening = r#"{ "id":2, "method":"session/new" }"#;
    for kept in [
        KeptAllows::None,
        KeptAllows::of_claude(&repository, Asking::EveryWrite),
    ] {
        assert_eq!(kept.told_in(opening.to_string()).unwrap(), opening);
    }
    allow(&repository, &json!(["Edit"]));
    let kept = KeptAllows::of_claude(&repository, Asking::EveryWrite);
    let not_told = kept.told_in(r#"{"method":"session/new","params":7}"#.to_string());
    assert!(not_told.is_err(), "it went out without the word");
}

#[test]
fn codex_begins_without_the_commands_it_kept_while_every_write_asks() {
    let codex = TestFolder::plain("kept-allow-codex");
    let commands = codex.join("rules/default.rules");
    let keep = || {
        fs::create_dir_all(codex.join("rules")).unwrap();
        fs::write(
            &commands,
            "prefix_rule(pattern=[\"npm\"], decision=\"allow\")\n",
        )
        .unwrap();
    };
    let of = |settings: &[ProjectSettings], asking| {
        let servers = AtlasServers {
            handed: VaultServer::NotHanded,
            program: None,
            project_settings: settings,
        };
        KeptAllows::of_codex(&codex, &servers, asking).unwrap()
    };
    assert!(!of(&[], Asking::ByTheRule).let_a_write_go());
    keep();
    assert!(of(&[], Asking::ByTheRule).let_a_write_go());
    assert!(commands.is_file(), "with the setting off they stay");
    assert!(!of(&[], Asking::EveryWrite).let_a_write_go());
    assert!(
        !commands.exists(),
        "[R-TURN-14] Codex begins with a command it was allowed for good"
    );
    assert!(!of(&[], Asking::EveryWrite).let_a_write_go());

    let tool = "[mcp_servers.lamps.tools.switch]\napproval_mode = \"approve\"\n";
    let settings = [ProjectSettings::of(tool)];
    assert!(of(&settings, Asking::ByTheRule).let_a_write_go());
    assert!(!of(&settings, Asking::EveryWrite).let_a_write_go());
}
