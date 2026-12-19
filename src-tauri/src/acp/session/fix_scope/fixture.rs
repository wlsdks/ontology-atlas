//! A checkout with one fix laid out as Atlas lays it out: the worktree on `atlas/fix-...` and its
//! detached base beside it, under a stand-in app data folder.

use std::path::{Path, PathBuf};
use std::process::Command;

use super::FixSession;

pub(crate) const FIX_ID: &str = "atlas/fix-focus-later-library";

pub(crate) struct FixFixture {
    _temp: tempfile::TempDir,
    pub(crate) app_data: PathBuf,
    pub(crate) checkout: PathBuf,
    pub(crate) worktree: PathBuf,
    pub(crate) base: PathBuf,
    /// A folder outside every fix and the checkout.
    pub(crate) elsewhere: PathBuf,
    pub(crate) home: PathBuf,
}

pub(crate) fn git(cwd: &Path, args: &[&str]) -> String {
    let output = Command::new("git")
        .args(args)
        .current_dir(cwd)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env("GIT_AUTHOR_NAME", "Atlas Test")
        .env("GIT_AUTHOR_EMAIL", "test@example.invalid")
        .env("GIT_COMMITTER_NAME", "Atlas Test")
        .env("GIT_COMMITTER_EMAIL", "test@example.invalid")
        .output()
        .expect("git runs");
    assert!(
        output.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8_lossy(&output.stdout).into_owned()
}

impl FixFixture {
    pub(crate) fn new() -> Self {
        let temp = tempfile::tempdir().expect("a temporary folder");
        let base_dir = std::fs::canonicalize(temp.path()).unwrap();
        let checkout = base_dir.join("checkout");
        let app_data = base_dir.join("app-data");
        let elsewhere = base_dir.join("elsewhere");
        let home = base_dir.join("home");
        for folder in [&checkout, &app_data, &elsewhere, &home] {
            std::fs::create_dir_all(folder).unwrap();
        }
        git(&checkout, &["init", "-q", "-b", "main"]);
        std::fs::write(checkout.join("app.ts"), "export const a = 1;\n").unwrap();
        git(&checkout, &["add", "app.ts"]);
        git(&checkout, &["commit", "-q", "-m", "first"]);
        let repo_folder = app_data.join("fix-worktrees").join("checkout-1a2b3c4d");
        std::fs::create_dir_all(&repo_folder).unwrap();
        let worktree = repo_folder.join("fix-focus-later-library");
        let base = repo_folder.join("fix-focus-later-library-base");
        git(
            &checkout,
            &[
                "worktree",
                "add",
                "-q",
                "-b",
                FIX_ID,
                worktree.to_str().unwrap(),
            ],
        );
        git(
            &checkout,
            &[
                "worktree",
                "add",
                "-q",
                "--detach",
                base.to_str().unwrap(),
                "HEAD",
            ],
        );
        Self {
            _temp: temp,
            app_data,
            checkout,
            worktree,
            base,
            elsewhere,
            home,
        }
    }

    pub(crate) fn session(&self) -> FixSession {
        FixSession {
            fix_id: FIX_ID.to_string(),
            app_data: self.app_data.clone(),
            path_env: "/usr/bin:/bin".to_string(),
        }
    }
}
