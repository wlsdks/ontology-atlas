use std::ffi::{OsStr, OsString};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use crate::acp::detection::command_lookup::{FsProbe, candidate_bin_dirs};
use crate::acp::detection::search_path::path_without_relative_or_node_modules_bin;
use crate::coded_error::coded;

#[cfg(test)]
mod tests;

// The path comes from the WebView; canonicalized as git's cwd so relative
// pathspecs cannot reach outside the vault.
pub(crate) fn validate_vault_dir(vault_path: &str) -> Result<PathBuf, String> {
    if vault_path.trim().is_empty() {
        return Err(coded("vault-path-empty", ""));
    }
    let path = PathBuf::from(vault_path);
    let metadata = fs::metadata(&path).map_err(|_| coded("vault-path-missing", ""))?;
    if !metadata.is_dir() {
        return Err(coded("vault-path-not-a-folder", ""));
    }
    let canonical = crate::verbatim::canonicalize(&path)
        .map_err(|err| coded("vault-path-unresolvable", err))?;
    // Git runs in the vault's directory; only a root the user granted may be one.
    if !crate::vault::grants::is_vault_granted(&canonical) {
        return Err(coded("vault-root-not-granted", ""));
    }
    Ok(canonical)
}

/// What to call a read Git refused: `git-refused` when one of `folders` holds a `.git`, which is
/// then a repository Git cannot read, and `not-repository` when none does. Neither says that a
/// repository is empty.
pub(crate) fn refusal_status<'a>(mut folders: impl Iterator<Item = &'a Path>) -> &'static str {
    if folders.any(|folder| fs::symlink_metadata(folder.join(".git")).is_ok()) {
        "git-refused"
    } else {
        "not-repository"
    }
}

pub(super) struct GitRun {
    pub(super) success: bool,
    pub(super) stdout: String,
    pub(super) stderr: String,
}

/// A Dock or Finder launch hands the app a minimal PATH, so a commit hook that runs
/// `node` fails with "command not found". Git gets the search path runtime detection
/// rebuilds from known install locations, never from a login shell (see `acp.rs`).
/// Rebuilt for every command (about 40 µs), so a Node installed while the app is open
/// is found by the next commit.
fn git_search_path() -> OsString {
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
        .filter(|value| !value.is_empty())
        .map(PathBuf::from);
    search_path_from(home.as_deref(), std::env::var_os("PATH").as_deref())
}

/// The app's own installs are left out: a hook must behave as it does in the terminal.
fn search_path_from(home: Option<&Path>, path_env: Option<&OsStr>) -> OsString {
    let (is_executable, list_dir, read_text, login_ok) =
        crate::acp::detection::login_probe::real_probe();
    let probe = FsProbe {
        is_executable: &is_executable,
        list_dir: &list_dir,
        read_text: &read_text,
        login_ok: &login_ok,
    };
    let dirs = candidate_bin_dirs(home, path_env, &probe, None, None);
    path_without_relative_or_node_modules_bin(&dirs)
}

/// This process's environment with the rebuilt search path, the one every app `git` starts from.
/// An empty search path keeps the inherited one: Git with an empty PATH searches its working folder.
fn app_environment() -> Option<Vec<(OsString, OsString)>> {
    let search_path = git_search_path();
    (!search_path.is_empty()).then(|| hardened_git::environment_with_search_path(search_path))
}

/// A repository read through `hardened-git`, started with the search path the app's own runs use
/// so a Dock launch still finds `git`.
pub(crate) fn hardened_repository(root: &Path) -> hardened_git::Repository {
    let repository = hardened_git::Repository::at(root);
    let search_path = git_search_path();
    if search_path.is_empty() {
        repository
    } else {
        repository.with_search_path(search_path)
    }
}

/// A config that cannot be read, or that names a program that cannot be turned off, leaves no
/// guard, so the run is refused.
fn refused(error: hardened_git::HardeningError) -> String {
    coded("git-command-failed", error)
}

/// Every app `git` starts here: `hardened-git`'s one table of arguments, environment and config
/// pre-read, from the app's search path. Hooks stay off for every verb but the snapshot `commit`,
/// which runs the user's pre-commit hook (see `classify_git_error`); a local read cannot fetch.
/// The caller adds streams, a deadline and any narrowing setting such as `LC_ALL`.
pub(crate) fn git_command(cwd: &Path, args: &[&str]) -> Result<Command, String> {
    hardened_git::hardened_command(cwd, args, false, app_environment()).map_err(refused)
}

/// `git --version`, the one run that reads no repository and so has no config to guard.
pub(crate) fn git_version_command() -> Command {
    let mut command = Command::new("git");
    crate::child_process::no_console::hide_console(&mut command);
    if let Some(environment) = app_environment() {
        command.env_clear().envs(environment);
    }
    command.arg("--version");
    command
}

/// `Err` only when spawn fails or the config cannot be read; stderr is piped so it stays off the
/// user's terminal.
pub(super) fn run_git(cwd: &Path, args: &[&str]) -> Result<GitRun, String> {
    let output = git_command(cwd, args)?
        .output()
        .map_err(|err| coded("git-not-runnable", err))?;
    Ok(GitRun {
        success: output.status.success(),
        stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
    })
}

/// Generous so a slow first pull finishes; it bounds a remote that accepts the
/// connection and then never answers, since git has no timeout of its own.
const NETWORK_GIT_DEADLINE: std::time::Duration = std::time::Duration::from_secs(120);

/// Spawns so the wait has a deadline and the whole attempt is killed on expiry.
///
/// Every run that reaches a remote starts here. It is refused when the repository's own config, or
/// a submodule's, would start a program in it: one to connect, sign in, sign or move large files
/// with, or one that a pull itself could name on the way. A folder received with its `.git` would
/// choose what runs. The person's own config keeps working.
pub(super) fn run_network_git(cwd: &Path, args: &[&str]) -> Result<GitRun, String> {
    use std::process::Stdio;

    let named =
        hardened_git::repository_network_program(cwd, args, app_environment()).map_err(refused)?;
    if let Some(setting) = named {
        return Err(coded("network-local-command-config", setting));
    }

    // Network verbs are fetch/pull, never commit, so hooks stay off (a `pull` must not
    // run a hostile `post-merge`/`post-checkout` hook just because the user clicked it); they keep
    // transports and lose only `ext::`.
    let mut command =
        hardened_git::hardened_command(cwd, args, true, app_environment()).map_err(refused)?;
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = command
        .spawn()
        .map_err(|err| coded("git-not-runnable", err))?;
    let label = args.first().copied().unwrap_or("command");
    wait_with_deadline(
        &mut child,
        label,
        NETWORK_GIT_DEADLINE,
        "git-network-timeout",
        false,
    )
}

/// A local command that may run the user's hooks (a commit) and so may never return: on Unix
/// it runs in its own process group, and on expiry the group is killed with every hook it started.
pub(super) fn run_git_with_deadline(
    cwd: &Path,
    args: &[&str],
    deadline: std::time::Duration,
) -> Result<GitRun, String> {
    use std::process::Stdio;

    let mut command = git_command(cwd, args)?;
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    let mut child = command
        .spawn()
        .map_err(|err| coded("git-not-runnable", err))?;
    let label = hardened_git::subcommand_of(args).unwrap_or("command");
    wait_with_deadline(&mut child, label, deadline, "git-timeout", true)
}

pub(super) struct BoundedLines {
    pub(super) success: bool,
    /// The first lines, within `max_lines` and `max_bytes`.
    pub(super) kept: String,
    /// Lines read; a lower bound when `complete` is false.
    pub(super) lines: usize,
    pub(super) cut: bool,
    /// False when the output passed `ceiling` bytes and Git was stopped.
    pub(super) complete: bool,
}

/// A local read whose output is kept only up to `max_lines` and `max_bytes` and read at most
/// to `ceiling` bytes, so a huge diff never sits whole in memory.
pub(super) fn run_git_read_lines_bounded(
    cwd: &Path,
    args: &[&str],
    max_lines: usize,
    max_bytes: usize,
    ceiling: usize,
) -> Result<BoundedLines, String> {
    use std::io::BufRead;
    use std::process::Stdio;

    let mut command = git_command(cwd, args)?;
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let mut child = command
        .spawn()
        .map_err(|err| coded("git-not-runnable", err))?;
    let mut answer = BoundedLines {
        success: false,
        kept: String::new(),
        lines: 0,
        cut: false,
        complete: true,
    };
    if let Some(stdout) = child.stdout.take() {
        let mut reader = std::io::BufReader::new(stdout);
        let mut buffer = Vec::new();
        let mut read = 0usize;
        loop {
            buffer.clear();
            match reader.read_until(b'\n', &mut buffer) {
                Ok(0) | Err(_) => break,
                Ok(count) => read += count,
            }
            let text = String::from_utf8_lossy(&buffer);
            let line = text.strip_suffix('\n').unwrap_or(&text);
            let line = line.strip_suffix('\r').unwrap_or(line);
            if !answer.cut {
                if answer.lines >= max_lines || answer.kept.len() + line.len() + 1 > max_bytes {
                    answer.cut = true;
                } else {
                    answer.kept.push_str(line);
                    answer.kept.push('\n');
                }
            }
            answer.lines += 1;
            if read > ceiling {
                answer.complete = false;
                answer.cut = true;
                let _ = child.kill();
                break;
            }
        }
    }
    let status = child.wait().map_err(|err| coded("git-not-runnable", err))?;
    answer.success = status.success() || !answer.complete;
    Ok(answer)
}

/// The pipes drain while waiting, or output past their 64 KiB buffer blocks the child.
fn wait_with_deadline(
    child: &mut std::process::Child,
    label: &str,
    deadline: std::time::Duration,
    timeout_code: &str,
    own_group: bool,
) -> Result<GitRun, String> {
    let stdout = drain_pipe(child.stdout.take());
    let stderr = drain_pipe(child.stderr.take());
    let started = std::time::Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                return Ok(GitRun {
                    success: status.success(),
                    stdout: collect_pipe(stdout),
                    stderr: collect_pipe(stderr),
                });
            }
            Ok(None) => {
                if started.elapsed() >= deadline {
                    kill_child(child, own_group);
                    let _ = child.wait();
                    return Err(coded(
                        timeout_code,
                        format!("git {label} did not finish within {}s", deadline.as_secs()),
                    ));
                }
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
            Err(err) => return Err(coded("git-not-runnable", err)),
        }
    }
}

fn kill_child(child: &mut std::process::Child, own_group: bool) {
    #[cfg(unix)]
    {
        if own_group {
            // The group is the one `process_group(0)` made, named by the child's own pid.
            if crate::child_process::signal::signal_group(
                child.id(),
                crate::child_process::signal::Signal::KILL,
            )
            .is_ok()
            {
                return;
            }
        }
    }
    #[cfg(not(unix))]
    let _ = own_group;
    let _ = child.kill();
}

fn drain_pipe<R: std::io::Read + Send + 'static>(
    pipe: Option<R>,
) -> Option<std::thread::JoinHandle<Vec<u8>>> {
    pipe.map(|mut pipe| {
        std::thread::spawn(move || {
            let mut bytes = Vec::new();
            let _ = pipe.read_to_end(&mut bytes);
            bytes
        })
    })
}

fn collect_pipe(reader: Option<std::thread::JoinHandle<Vec<u8>>>) -> String {
    let bytes = reader
        .and_then(|reader| reader.join().ok())
        .unwrap_or_default();
    String::from_utf8_lossy(&bytes).into_owned()
}
