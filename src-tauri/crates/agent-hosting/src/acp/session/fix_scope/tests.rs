use super::fixture::FixFixture;
use super::*;

#[test]
fn a_session_edits_only_the_fix_folder_it_started_in() {
    let fix = FixFixture::new();
    assert_eq!(fix.roots(), std::slice::from_ref(&fix.worktree));
    let of_the_check = fix.session_in(&fix.base).roots(&fix.starts).unwrap();
    assert_eq!(of_the_check, [fix.base]);
}

/// Once the fix is discarded, a session started for it keeps no folder, whatever comes later under
/// the same name.
#[test]
fn an_ended_fix_session_has_no_folder() {
    let fix = FixFixture::new();
    let session = fix.session();
    assert!(session.roots(&fix.starts).is_ok());
    let copy = session.clone();
    session
        .ended
        .store(true, std::sync::atomic::Ordering::Relaxed);
    assert_eq!(
        copy.roots(&fix.starts).err().as_deref(),
        Some(WORKTREE_GONE)
    );
}

fn git_folders() -> Vec<PathBuf> {
    vec![
        PathBuf::from("/fixes/repo/leaf/fix-1/.git"),
        PathBuf::from("/fixes/repo/leaf/check-1/.git"),
        PathBuf::from("/repo/.git"),
    ]
}

/// Claude starts with a sandbox it may not skip or fail open, nothing left outside it, no host,
/// no settings file read, Atlas's own permissions, every Git folder closed and nothing writable but
/// the folder it starts in; the `default` mode, and nothing in its launch.
#[test]
fn claude_starts_with_its_own_sandbox_and_no_settings_file() {
    let start = agent_start_where(true, "claude-acp", &git_folders()).unwrap();
    assert_eq!(start.mode, "default");
    assert!(start.env.is_empty());
    assert_eq!(
        start.session_meta.unwrap(),
        serde_json::json!({ "claudeCode": { "options": {
            "settingSources": [],
            "settings": {
                "permissions": agent_setup::isolation::isolated_claude_permissions(),
                "sandbox": {
                    "enabled": true,
                    "failIfUnavailable": true,
                    "autoAllowBashIfSandboxed": true,
                    "allowUnsandboxedCommands": false,
                    "excludedCommands": [],
                    "network": { "allowedDomains": [], "strictAllowlist": true },
                    "filesystem": {
                        "allowWrite": [],
                        "denyWrite": git_folders(),
                    },
                },
            },
        } } })
    );
    let permissions = agent_setup::isolation::isolated_claude_permissions();
    assert_eq!(permissions["allow"], serde_json::json!([]));
    assert!(
        permissions["deny"]
            .as_array()
            .is_some_and(|deny| !deny.is_empty())
    );
}

/// Codex's approvals over ACP are not yet proven by a run, so a Codex fix asks for each command.
#[test]
fn codex_asks_for_every_command_until_its_approvals_are_proven() {
    assert_eq!(agent_start_where(true, "codex-acp", &git_folders()), None);
}

/// Once turned on, Codex starts in `workspace-write` with nothing writable beyond its own folder
/// and the network off, whatever a settings file says.
#[test]
fn codex_starts_in_workspace_write_with_nothing_else_writable_and_no_network() {
    let start = super::codex_start();
    assert_eq!(start.mode, "workspace-write");
    assert_eq!(start.session_meta, None);
    let env: std::collections::HashMap<_, _> = start.env.into_iter().collect();
    assert_eq!(env["INITIAL_AGENT_MODE"], "workspace-write");
    let config: serde_json::Value = serde_json::from_str(&env["CODEX_CONFIG"]).unwrap();
    assert_eq!(
        config,
        serde_json::json!({ "sandbox_workspace_write": {
            "writable_roots": [],
            "network_access": false,
        } })
    );
}

/// Any other agent gets nothing: its commands ask, never run unsandboxed without a card.
#[test]
fn an_agent_atlas_cannot_start_sandboxed_asks_for_every_command() {
    for runtime in ["gemini", "amp-acp", "cursor", ""] {
        assert_eq!(agent_start_where(true, runtime, &git_folders()), None);
    }
}

/// Where no run proved an agent's sandbox (Windows, Linux), no agent starts sandboxed: Claude would
/// refuse a sandbox it cannot start, so a fix there asks for each command instead of failing.
#[test]
fn where_no_sandbox_was_proven_every_agent_asks() {
    for runtime in ["claude-acp", "codex-acp"] {
        assert_eq!(agent_start_where(false, runtime, &git_folders()), None);
    }
}
