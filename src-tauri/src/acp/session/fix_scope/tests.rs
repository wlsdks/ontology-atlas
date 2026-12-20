use super::fixture::FixFixture;
use super::*;

fn text(path: &Path) -> Option<String> {
    Some(path.to_str()?.to_string())
}

#[test]
fn a_fix_has_its_worktree_and_check_worktree_and_never_the_checkout() {
    let fix = FixFixture::new();
    let places = fix.session().places(&fix.starts).unwrap();
    assert_eq!(places.folders, vec![fix.worktree.clone(), fix.base.clone()]);
    assert!(
        !places
            .folders
            .iter()
            .any(|root| fix.checkout.starts_with(root))
    );
}

#[test]
fn only_a_fix_this_run_started_or_listed_has_places() {
    let fix = FixFixture::new();
    let mut unknown = fix.session();
    unknown.fix_id = "atlas/fix-focusLater-elsewhere".to_string();
    assert!(unknown.roots(&fix.starts).is_err());
    let mut not_a_fix = fix.session();
    not_a_fix.fix_id = "main".to_string();
    assert!(not_a_fix.roots(&fix.starts).is_err());
    // Another run of the app, which has not listed the fix yet.
    assert!(fix.session().roots(&FixStarts::default()).is_err());
}

#[test]
fn a_discarded_fix_has_no_roots() {
    let fix = FixFixture::new();
    fix.remove_worktree_with_git();
    assert_eq!(
        fix.session().roots(&fix.starts).unwrap_err(),
        "worktree-gone"
    );
}

#[test]
fn edits_pass_inside_the_fix_folders_and_never_in_the_checkout() {
    let fix = FixFixture::new();
    let roots = fix.roots();
    let inside = |path: &Path| inside_fix_roots(&roots, text(path).as_deref());
    assert!(inside(&fix.worktree.join("app.ts")));
    assert!(inside(&fix.worktree.join("src/new-file.ts")));
    // The fixing conversation edits the fix, never the check's old code; the checking one the
    // reverse, so it cannot change the fix it judges.
    assert!(!inside(&fix.base.join("app.ts")));
    let check_roots = fix.session_in(&fix.base).roots(&fix.starts).unwrap();
    assert!(inside_fix_roots(
        &check_roots,
        text(&fix.base.join("app.ts")).as_deref()
    ));
    assert!(!inside_fix_roots(
        &check_roots,
        text(&fix.worktree.join("app.ts")).as_deref()
    ));
    // ba95a928's falsifier: no file of the checked-out folder may change unasked.
    assert!(!inside(&fix.checkout.join("app.ts")));
    assert!(!inside(&fix.elsewhere.join("notes.md")));
    // The `.git` file names the repository the worktree belongs to.
    assert!(!inside(&fix.worktree.join(".git")));
    assert!(!inside(&fix.worktree.join(".env")));
    assert!(!inside(&fix.worktree.join("../../../../checkout/app.ts")));
    assert!(!inside_fix_roots(&roots, Some("app.ts")));
    assert!(!inside_fix_roots(&roots, None));
}

#[cfg(unix)]
#[test]
fn a_link_out_of_the_worktree_does_not_carry_an_edit_out() {
    let fix = FixFixture::new();
    std::os::unix::fs::symlink(&fix.checkout, fix.worktree.join("escape")).unwrap();
    let roots = fix.roots();
    let through = fix.worktree.join("escape/app.ts");
    assert!(!inside_fix_roots(&roots, text(&through).as_deref()));
}

/// A link whose target does not exist yet, as a checked-in link or one a sandboxed command left:
/// a write through it makes the file where it leads, outside the fix, so it asks. At the end of
/// the path or in the middle.
#[cfg(unix)]
#[test]
fn a_link_to_nothing_yet_does_not_carry_an_edit_out() {
    let fix = FixFixture::new();
    let docs = fix.worktree.join("docs");
    std::fs::create_dir_all(&docs).unwrap();
    std::os::unix::fs::symlink("../../../../outside/planted.sh", docs.join("notes.md")).unwrap();
    std::os::unix::fs::symlink("../../../../outside-missing", docs.join("away")).unwrap();
    let roots = fix.roots();
    let inside = |path: &Path| inside_fix_roots(&roots, text(path).as_deref());
    assert!(!inside(&docs.join("notes.md")));
    assert!(!inside(&docs.join("away/planted.sh")));
    assert!(
        inside(&docs.join("new.md")),
        "a new file beside them passes"
    );
}

#[test]
fn a_fix_session_starts_only_in_one_of_its_folders() {
    let fix = FixFixture::new();
    let session = fix.session();
    assert_eq!(
        fix_session_folder(
            &session,
            &fix.starts,
            fix.started_worktree.to_str().unwrap()
        )
        .unwrap(),
        fix.worktree
    );
    assert_eq!(
        fix_session_folder(&session, &fix.starts, fix.checkout.to_str().unwrap()).unwrap_err(),
        "fix-cwd-outside"
    );
}

/// A fix conversation starts only from a checkout the person granted, found in the grants as the
/// app records them, whatever spelling the screen hands over.
#[test]
fn a_fix_session_starts_only_from_a_granted_checkout() {
    use crate::vault::grants::EnforcedScope;
    let fix = FixFixture::new();
    let session = fix.session();
    let cwd = fix.started_worktree.to_str().unwrap();
    {
        let _nothing_granted = EnforcedScope::granting(&[]);
        assert_eq!(
            fix_session_folder(&session, &fix.starts, cwd).unwrap_err(),
            "fix-checkout-not-granted"
        );
    }
    let _checkout_granted = EnforcedScope::granting(std::slice::from_ref(&fix.checkout));
    assert_eq!(
        fix_session_folder(&session, &fix.starts, cwd).unwrap(),
        fix.worktree
    );
}

/// Agent and Git settings in the fix decide what the next agent or commit runs: an edit to them
/// always asks, in any letter case.
#[test]
fn an_edit_to_agent_or_git_settings_in_the_fix_asks() {
    let fix = FixFixture::new();
    let roots = fix.roots();
    let inside =
        |relative: &str| inside_fix_roots(&roots, text(&fix.worktree.join(relative)).as_deref());
    let passed: Vec<&str> = [
        ".claude/settings.json",
        ".Claude/settings.local.json",
        ".codex/config.toml",
        ".agents/skills/x/SKILL.md",
        ".mcp.json",
        ".MCP.json",
        ".git/hooks/pre-commit",
        "packages/app/.claude/settings.json",
        // Names a file system opens as one of those: APFS folds `ſ` (U+017F) to `s`; Windows drops
        // trailing dots and spaces and reads past `:` into a stream or the folder itself.
        ".agent\u{17F}/skills/x/SKILL.md",
        ".claude./settings.json",
        ".claude /settings.json",
        ".claude::$INDEX_ALLOCATION/settings.json",
        ".git:x/hooks/pre-commit",
        ".mcp.json.",
        ".kube /config",
        "vendor/inner.g\u{131}t/config",
        "config/prod.env::$DATA",
    ]
    .into_iter()
    .filter(|relative| inside(relative))
    .collect();
    assert!(passed.is_empty(), "passed without a card: {passed:?}");
    assert!(inside("docs/claude-notes.md"));
    assert!(
        inside("docs/\u{BA54}\u{BAA8}.md"),
        "a name beyond ASCII that is no dot-name passes"
    );
}

/// Past Windows's `\\?\` `Path` takes only `\` between names, so an agent's `\\?\…\docs/.git/config`
/// parses as one name; it is judged as the file it opens, `docs\.git\config`, because the names
/// re-appended after resolving split at `/` again (`resolve_for_comparison`).
#[cfg(windows)]
#[test]
fn a_windows_path_with_slashes_past_its_verbatim_prefix_is_judged_as_the_file_it_opens() {
    let fix = FixFixture::new();
    let roots = fix.roots();
    let raw = |rest: &str| format!("{}\\{rest}", fix.worktree.display());
    assert!(fix.worktree.to_string_lossy().starts_with(r"\\?\"));
    assert!(!inside_fix_roots(&roots, Some(&raw("docs/.git/config"))));
    assert!(!inside_fix_roots(
        &roots,
        Some(&raw("docs/.claude/settings.json"))
    ));
    assert!(!inside_fix_roots(
        &roots,
        Some(&raw("docs/../../../../checkout/app.ts"))
    ));
    assert!(inside_fix_roots(&roots, Some(&raw("docs/notes.md"))));
}

/// Once the fix is discarded, a session started for it keeps no folder, whatever comes later under
/// the same name.
#[test]
fn an_ended_fix_session_has_no_places() {
    let fix = FixFixture::new();
    let session = fix.session();
    assert!(session.places(&fix.starts).is_ok());
    let copy = session.clone();
    session
        .ended
        .store(true, std::sync::atomic::Ordering::Relaxed);
    assert_eq!(
        copy.places(&fix.starts).err().as_deref(),
        Some(WORKTREE_GONE)
    );
}

/// A check worktree whose `.git` file leads elsewhere is left out of the fix rather than trusted.
#[test]
fn a_check_worktree_whose_git_file_leads_elsewhere_is_left_out() {
    let fix = FixFixture::new();
    std::fs::write(
        fix.base.join(".git"),
        format!("gitdir: {}\n", fix.checkout.join(".git").display()),
    )
    .unwrap();
    let places = fix.session().places(&fix.starts).unwrap();
    assert_eq!(places.folders, vec![fix.worktree.clone()]);
}

fn fix_folders() -> Vec<PathBuf> {
    vec![
        PathBuf::from("/fixes/repo/leaf/fix-1"),
        PathBuf::from("/fixes/repo/leaf/check-1"),
    ]
}

/// Claude starts with a sandbox it may not skip or fail open, nothing left outside it, no host,
/// no settings file read, Atlas's own permissions, every Git folder closed and nothing writable but
/// the folder it starts in; the `default` mode, and nothing in its launch.
#[test]
fn claude_starts_with_its_own_sandbox_and_no_settings_file() {
    let start =
        agent_start_where(true, "claude-acp", &fix_folders(), Path::new("/repo/.git")).unwrap();
    // Each folder's own `.git`, spelled as the platform joins it, then the repository's.
    let closed: Vec<PathBuf> = fix_folders()
        .iter()
        .map(|folder| folder.join(".git"))
        .chain([PathBuf::from("/repo/.git")])
        .collect();
    assert_eq!(start.mode, "default");
    assert!(start.env.is_empty());
    assert_eq!(
        start.session_meta.unwrap(),
        serde_json::json!({ "claudeCode": { "options": {
            "settingSources": [],
            "settings": {
                "permissions": crate::acp::isolation::isolated_claude_permissions(),
                "sandbox": {
                    "enabled": true,
                    "failIfUnavailable": true,
                    "autoAllowBashIfSandboxed": true,
                    "allowUnsandboxedCommands": false,
                    "excludedCommands": [],
                    "network": { "allowedDomains": [], "strictAllowlist": true },
                    "filesystem": {
                        "allowWrite": [],
                        "denyWrite": closed,
                    },
                },
            },
        } } })
    );
    let permissions = crate::acp::isolation::isolated_claude_permissions();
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
    assert_eq!(
        agent_start_where(true, "codex-acp", &fix_folders(), Path::new("/r/.git")),
        None
    );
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
        assert_eq!(
            agent_start_where(true, runtime, &fix_folders(), Path::new("/r/.git")),
            None
        );
    }
}

/// Where no run proved an agent's sandbox (Windows, Linux), no agent starts sandboxed: Claude would
/// refuse a sandbox it cannot start, so a fix there asks for each command instead of failing.
#[test]
fn where_no_sandbox_was_proven_every_agent_asks() {
    for runtime in ["claude-acp", "codex-acp"] {
        assert_eq!(
            agent_start_where(false, runtime, &fix_folders(), Path::new("/r/.git")),
            None
        );
    }
}
