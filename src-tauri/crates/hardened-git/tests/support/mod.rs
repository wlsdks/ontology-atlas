//! Throwaway repositories for the hostile-repository tests.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// A folder the operating system's temporary area holds, removed when it goes out of scope.
/// `path` is the canonical spelling (on macOS `/private/var`, not `/var`), as git reports it.
pub struct TempDir {
    path: PathBuf,
    _folder: tempfile::TempDir,
}

impl TempDir {
    pub fn new(label: &str) -> Self {
        let folder = tempfile::Builder::new()
            .prefix(&format!("hardened-git-{label}-"))
            .tempdir()
            .expect("create temp dir");
        let path = std::fs::canonicalize(folder.path()).expect("canonicalize temp dir");
        Self {
            path,
            _folder: folder,
        }
    }

    #[cfg_attr(
        not(unix),
        allow(
            dead_code,
            reason = "only the Unix-only executing-config tests ask for the folder itself"
        )
    )]
    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn join(&self, name: &str) -> PathBuf {
        self.path.join(name)
    }
}

/// `path` as `git` takes it in an address or a file option: Windows' own spelling of a real path
/// starts with `\\?\`, which `git` reads as the name of another computer.
#[allow(
    dead_code,
    reason = "only the tests of nested repositories name a folder to git; the other test files \
              that share this module leave it unused"
)]
pub fn for_git(path: &Path) -> String {
    let text = path.to_string_lossy();
    text.strip_prefix(r"\\?\").unwrap_or(&text).to_string()
}

/// The null device, for settings that must name no file.
pub fn null_device() -> &'static str {
    if cfg!(windows) { "NUL" } else { "/dev/null" }
}

/// This process's environment with the person's own `git` config and editor left out, so a test
/// depends on nothing the machine configured.
pub fn isolated_environment() -> Vec<(OsString, OsString)> {
    let mut env: Vec<(OsString, OsString)> = std::env::vars_os()
        .filter(|(name, _)| {
            let name = name.to_string_lossy();
            !["GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM", "GIT_EDITOR"].contains(&name.as_ref())
        })
        .collect();
    env.push(("GIT_CONFIG_GLOBAL".into(), null_device().into()));
    env.push(("GIT_CONFIG_NOSYSTEM".into(), "1".into()));
    env
}

/// Set only for a stand-in's first run, which then exits before its body.
#[cfg(unix)]
const STAND_IN_FIRST_RUN: &str = "ATLAS_STAND_IN_FIRST_RUN";

/// Writes `body` as a `/bin/sh` program at `path` and returns once it has run once. macOS checks a
/// new program before its first run, and on a busy machine that check alone outlasts the 5 s a
/// config read is given, so the stand-in runs here, its body skipped, before a test times a run.
#[cfg(unix)]
#[allow(
    dead_code,
    reason = "only the test that counts the git a run starts plants a stand-in; the other test \
              files that share this module leave it unused"
)]
pub fn write_stand_in(path: &Path, body: &str) {
    use std::os::unix::fs::PermissionsExt;
    std::fs::write(
        path,
        format!("#!/bin/sh\n[ -n \"${STAND_IN_FIRST_RUN}\" ] && exit 0\n{body}\n"),
    )
    .expect("the stand-in is written");
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755))
        .expect("the stand-in is runnable");
    let first_run = Command::new(path)
        .env(STAND_IN_FIRST_RUN, "1")
        .stdin(Stdio::null())
        .output()
        .expect("the stand-in runs");
    assert!(
        first_run.status.success(),
        "the stand-in's first run failed"
    );
}

/// An unhardened `git`, the weapon half of each test: it proves the fixture is live.
pub fn plain_git(cwd: &Path, args: &[&str]) -> String {
    let output = Command::new("git")
        .args(args)
        .current_dir(cwd)
        .env_clear()
        .envs(isolated_environment())
        .stdin(Stdio::null())
        .output()
        .expect("spawn git");
    assert!(
        output.status.success(),
        "git {args:?} failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8_lossy(&output.stdout).into_owned()
}

/// An unhardened `git` whose failure is not an error (a weapon fired, or refused).
#[cfg_attr(
    not(unix),
    allow(dead_code, reason = "some test files plant programs on Unix only")
)]
pub fn plain_git_lenient(cwd: &Path, args: &[&str]) -> String {
    let output = Command::new("git")
        .args(args)
        .current_dir(cwd)
        .env_clear()
        .envs(isolated_environment())
        .stdin(Stdio::null())
        .output()
        .expect("spawn git");
    String::from_utf8_lossy(&output.stdout).into_owned()
}

pub fn seed_identity(cwd: &Path) {
    plain_git(cwd, &["config", "user.email", "test@example.invalid"]);
    plain_git(cwd, &["config", "user.name", "atlas test"]);
    plain_git(cwd, &["config", "commit.gpgsign", "false"]);
    plain_git(cwd, &["config", "core.autocrlf", "false"]);
}

pub fn new_repository(base: &TempDir, name: &str) -> PathBuf {
    let repo = base.join(name);
    std::fs::create_dir_all(&repo).expect("create repo dir");
    plain_git(&repo, &["init", "-q"]);
    seed_identity(&repo);
    repo
}

#[cfg_attr(
    not(unix),
    allow(dead_code, reason = "some test files plant programs on Unix only")
)]
pub fn commit_note(repo: &Path) {
    std::fs::write(repo.join("note.md"), "# one\n").expect("write note");
    plain_git(repo, &["add", "-A"]);
    plain_git(repo, &["commit", "-qm", "one"]);
}
