//! `run_in_fix_worktree` exists only on a server the app launched for a fix (decision ba95a928):
//! another launch neither lists nor runs it, and in a fix session it runs inside the fix sandbox,
//! refusing what is the person's to run.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests build a repository with a fix worktree and look at its files"
)]

mod support;

use std::path::{Path, PathBuf};
use std::process::Command;

use fix_sandbox::{Hidden, Places, SCOPE_VARIABLE, Scope};
use serde_json::{Value, json};
use support::request;
use support::vault::Vault;

const TOOL: &str = "run_in_fix_worktree";

fn git(folder: &Path, args: &[&str]) {
    let output = Command::new("git")
        .args(args)
        .current_dir(folder)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .output()
        .expect("git runs");
    assert!(output.status.success(), "git {args:?}: {output:?}");
}

/// A repository with one fix worktree, the scope the app would hand the server for it, and a
/// folder outside both.
struct Fix {
    _root: tempfile::TempDir,
    worktree: PathBuf,
    // Only the macOS test reads it: there the sandbox runs and an escape could reach it.
    #[cfg_attr(not(target_os = "macos"), expect(dead_code))]
    outside: PathBuf,
    scope: Scope,
}

impl Fix {
    fn new() -> Self {
        let root = tempfile::tempdir().expect("root");
        let base = std::fs::canonicalize(root.path()).expect("canonical");
        let checkout = base.join("checkout");
        let group = base.join("fixes");
        let outside = base.join("outside");
        for folder in [&checkout, &group, &outside] {
            std::fs::create_dir_all(folder).expect("folder");
        }
        git(&checkout, &["init", "-q", "-b", "main"]);
        git(&checkout, &["config", "user.email", "fix@example.test"]);
        git(&checkout, &["config", "user.name", "Fix"]);
        std::fs::write(checkout.join("app.ts"), "export {};\n").expect("file");
        git(&checkout, &["add", "app.ts"]);
        git(&checkout, &["commit", "-q", "-m", "start"]);
        let worktree = group.join("leaf");
        let text = worktree.to_string_lossy().into_owned();
        git(
            &checkout,
            &["worktree", "add", "-q", "-b", "atlas/fix-test", &text],
        );
        let common = checkout.join(".git");
        let scope = Scope {
            places: Places {
                folders: vec![worktree.clone()],
                admin_folders: vec![common.join("worktrees/leaf")],
                common_folder: common,
                branch: "atlas/fix-test".to_string(),
                temp_parent: group.join(".atlas-tmp-leaf"),
                worktree_id: fix_sandbox::folder_id(&worktree),
            },
            hidden: Hidden {
                home: None,
                app_data: base.join("app-data"),
            },
            path: "/usr/bin:/bin".to_string(),
        };
        Self {
            _root: root,
            worktree,
            outside,
            scope,
        }
    }
}

fn listed(vault: &mut Vault) -> Vec<String> {
    vault.send(&request(90, "tools/list", "{}"));
    let message = vault.next_message();
    message
        .pointer("/result/tools")
        .and_then(Value::as_array)
        .expect("tools")
        .iter()
        .map(|tool| tool["name"].as_str().expect("name").to_string())
        .collect()
}

#[test]
fn a_launch_without_a_fix_neither_lists_nor_runs_the_tool() {
    let fix = Fix::new();
    let mut vault = Vault::start(&[], &[]);
    assert!(!listed(&mut vault).iter().any(|name| name == TOOL));
    let marker = fix.worktree.join("marker");
    let line = format!("touch '{}'", marker.display());
    let answer = vault.call(TOOL, &json!({ "command": line }));
    assert!(answer.is_error);
    assert_eq!(
        answer.body["errorCode"], "unknown_tool",
        "{:?}",
        answer.body
    );
    assert!(!marker.exists());
}

#[test]
fn a_read_only_launch_has_no_fix_tool_even_with_a_scope() {
    let fix = Fix::new();
    let scope = fix.scope.to_variable();
    let mut vault = Vault::start(&[], &[(SCOPE_VARIABLE, &scope), ("OATLAS_READ_ONLY", "1")]);
    assert!(!listed(&mut vault).iter().any(|name| name == TOOL));
}

#[cfg(target_os = "macos")]
#[test]
fn a_fix_session_runs_inside_the_fix_and_nowhere_else() {
    let fix = Fix::new();
    let scope = fix.scope.to_variable();
    let mut vault = Vault::start(&[], &[(SCOPE_VARIABLE, &scope)]);
    assert_eq!(listed(&mut vault).last().map(String::as_str), Some(TOOL));

    let escaped = fix.outside.join("escaped");
    let line = format!("echo made > inside; touch '{}'", escaped.display());
    let answer = vault.call(TOOL, &json!({ "command": line }));
    assert!(!answer.is_error, "{:?}", answer.body);
    assert_ne!(answer.body["exitCode"], 0, "{:?}", answer.body);
    let stderr = answer.body["stderr"].as_str().unwrap_or_default();
    assert!(stderr.contains("Operation not permitted"), "{stderr}");
    assert!(fix.worktree.join("inside").exists());
    assert!(!escaped.exists());
    assert_eq!(
        answer.body["cwd"],
        Value::from(fix.worktree.to_string_lossy().as_ref())
    );

    let refused = vault.call(
        TOOL,
        &json!({ "command": "touch pushed && git push origin HEAD" }),
    );
    assert!(refused.is_error);
    let message = refused.body["error"].as_str().unwrap_or_default();
    assert!(
        message.contains("only the person does"),
        "{:?}",
        refused.body
    );
    assert!(!fix.worktree.join("pushed").exists());

    let outside = fix.outside.to_string_lossy().into_owned();
    let elsewhere = vault.call(TOOL, &json!({ "command": "touch here", "cwd": outside }));
    assert!(elsewhere.is_error, "{:?}", elsewhere.body);
    assert!(!fix.outside.join("here").exists());
}
