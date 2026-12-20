//! A checkout with one fix that F1's own `start_in` made, and its detached check worktree beside
//! it, under a stand-in app data folder.

use std::path::{Path, PathBuf};
use std::process::Command;

use super::FixSession;
use crate::workarounds::fix_worktree::{FixStarts, start_in};

pub(crate) struct FixFixture {
    _temp: tempfile::TempDir,
    /// Read by the terminal's tests, which run only on macOS.
    #[cfg_attr(not(target_os = "macos"), expect(dead_code))]
    pub(crate) app_data: PathBuf,
    pub(crate) fixes_root: PathBuf,
    pub(crate) checkout: PathBuf,
    pub(crate) worktree: PathBuf,
    pub(crate) base: PathBuf,
    /// A folder outside every fix and the checkout.
    pub(crate) elsewhere: PathBuf,
    /// Read by the terminal's tests, which run only on macOS.
    #[cfg_attr(not(target_os = "macos"), expect(dead_code))]
    pub(crate) home: PathBuf,
    pub(crate) starts: FixStarts,
    pub(crate) fix_id: String,
}

pub(crate) fn git(cwd: &Path, args: &[&str]) -> String {
    let mut command = Command::new("git");
    crate::child_process::no_console::hide_console(&mut command);
    let output = command
        .args(args)
        .current_dir(cwd)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_NOSYSTEM", "1")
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
        let fixes_root = app_data.join("fix-worktrees");
        let elsewhere = base_dir.join("elsewhere");
        let home = base_dir.join("home");
        for folder in [&checkout, &fixes_root, &elsewhere, &home] {
            std::fs::create_dir_all(folder).unwrap();
        }
        git(&checkout, &["init", "-q", "-b", "main"]);
        git(&checkout, &["config", "user.email", "test@example.invalid"]);
        git(&checkout, &["config", "user.name", "atlas test"]);
        git(&checkout, &["config", "commit.gpgsign", "false"]);
        std::fs::write(checkout.join("app.ts"), "export const a = 1;\n").unwrap();
        git(&checkout, &["add", "app.ts"]);
        git(&checkout, &["commit", "-q", "-m", "first"]);
        let starts = FixStarts::default();
        let started = start_in(&starts, &fixes_root, &checkout, "folder:src", "focusLater")
            .expect("F1 starts the fix");
        let worktree = PathBuf::from(&started.worktree);
        let base = PathBuf::from(format!("{}-base", started.worktree));
        git(
            &checkout,
            &[
                "worktree",
                "add",
                "-q",
                "--detach",
                base.to_str().unwrap(),
                &started.base_commit,
            ],
        );
        Self {
            _temp: temp,
            app_data,
            fixes_root,
            checkout,
            worktree,
            base,
            elsewhere,
            home,
            starts,
            fix_id: started.fix_id,
        }
    }

    pub(crate) fn session(&self) -> FixSession {
        FixSession {
            fix_id: self.fix_id.clone(),
            fixes_root: self.fixes_root.clone(),
            path_env: "/usr/bin:/bin".to_string(),
            ended: Default::default(),
        }
    }

    pub(crate) fn roots(&self) -> Vec<PathBuf> {
        self.session().roots(&self.starts).unwrap()
    }
}
