//! Redirecting every filter a repository defines to an identity passthrough.
//!
//! A repository's config may bind an attribute to a filter whose command `git` runs on
//! add, commit and checkout, and no flag takes a wildcard. So the config is read once per folder,
//! every `filter.<name>` it names is found, and `git` is told to run `cat` for it instead.

use std::collections::HashMap;
use std::ffi::OsString;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use crate::argv::{BASE_HARDENING, LITERAL_PATHSPECS};
use crate::environment::git_env;
use crate::runner::hide_console;
use crate::HardeningError;

/// A config pre-read past this is refused: an included named pipe never answers.
const CONFIG_READ_TIMEOUT: Duration = Duration::from_millis(5000);
const CONFIG_READ_POLL: Duration = Duration::from_millis(5);
const CONFIG_OUTPUT_LIMIT: u64 = 1024 * 1024;

type Cache = Mutex<HashMap<PathBuf, Arc<Vec<String>>>>;

fn cache() -> &'static Cache {
    static CACHE: OnceLock<Cache> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Repository config is discovered once per folder; clearing it lets a test rebuild a fixture
/// under the same path.
pub fn clear_filter_cache() {
    if let Ok(mut entries) = cache().lock() {
        entries.clear();
    }
}

/// `-c` pairs that make every filter the repository defines an identity passthrough. Cached per
/// folder, since a session's repository config is stable. `environment` is the one the run starts
/// from, so the pre-read finds the same `git` and the same global config.
pub(crate) fn filter_overrides_for(
    cwd: &Path,
    environment: &[(OsString, OsString)],
) -> Result<Arc<Vec<String>>, HardeningError> {
    if let Some(found) = cache()
        .lock()
        .ok()
        .and_then(|entries| entries.get(cwd).cloned())
    {
        return Ok(found);
    }
    let overrides = Arc::new(discover_filter_overrides(
        cwd,
        environment,
        CONFIG_OUTPUT_LIMIT,
    )?);
    if let Ok(mut entries) = cache().lock() {
        entries.insert(cwd.to_path_buf(), Arc::clone(&overrides));
    }
    Ok(overrides)
}

struct FilterEntry {
    name: String,
    has_process: bool,
}

/// The filter overrides for `cwd`, from this process's environment, reading the config up to
/// `limit` bytes. The limit is a parameter so a test can plant a config the read cannot hold.
#[cfg(feature = "test-hooks")]
#[doc(hidden)]
pub fn discover_filter_overrides_with_limit(
    cwd: &Path,
    limit: u64,
) -> Result<Vec<String>, HardeningError> {
    let environment: Vec<(OsString, OsString)> = std::env::vars_os().collect();
    discover_filter_overrides(cwd, &environment, limit)
}

fn discover_filter_overrides(
    cwd: &Path,
    environment: &[(OsString, OsString)],
    limit: u64,
) -> Result<Vec<String>, HardeningError> {
    let filters = collect_filter_keys(cwd, environment, limit)?;
    let mut overrides = Vec::with_capacity(filters.len() * 6);
    for FilterEntry { name, has_process } in filters {
        // Identity clean and smudge satisfy even a required filter (git-crypt).
        overrides.push("-c".to_string());
        overrides.push(format!("filter.{name}.clean=cat"));
        overrides.push("-c".to_string());
        overrides.push(format!("filter.{name}.smudge=cat"));
        // Empty the process filter only when one is defined, so `git` falls back to the identity
        // clean and smudge; an empty `process=` on a clean-only filter breaks a required one.
        if has_process {
            overrides.push("-c".to_string());
            overrides.push(format!("filter.{name}.process="));
        }
    }
    Ok(overrides)
}

/// The config scopes the repository controls. `local` covers a filter body pulled in with
/// `include.path` or `includeIf`, since an included file reports the scope that included it;
/// `worktree` is `.git/config.worktree`, read only when the repository enables it, as `git` does.
/// The person's own global and system scopes are left alone, so their LFS or git-crypt filters keep
/// working.
const REPOSITORY_SCOPES: [&str; 2] = ["local", "worktree"];

/// Every `filter.<name>` key the repository's own scopes define, and whether that name defines a
/// process filter. One read of every scope with its scope named, instead of `--local`, so a folder
/// outside any repository answers "no key" (exit 1) and only a config `git` cannot read fails.
fn collect_filter_keys(
    cwd: &Path,
    environment: &[(OsString, OsString)],
    limit: u64,
) -> Result<Vec<FilterEntry>, HardeningError> {
    let mut filters: Vec<FilterEntry> = Vec::new();
    let args = [
        "--show-scope",
        "--includes",
        "--name-only",
        "--get-regexp",
        "^filter\\.",
    ];
    let Some(stdout) = read_config(cwd, environment, &args, limit)? else {
        return Ok(filters);
    };
    for line in stdout.split('\n') {
        let Some((scope, key)) = line.trim().split_once('\t') else {
            continue;
        };
        if !REPOSITORY_SCOPES.contains(&scope) {
            continue;
        }
        let Some(rest) = key.strip_prefix("filter.") else {
            continue;
        };
        let Some(dot) = rest.rfind('.') else {
            continue;
        };
        if dot == 0 {
            continue;
        }
        let (name, last) = rest.split_at(dot);
        let is_process = last.get(1..) == Some("process");
        match filters.iter_mut().find(|entry| entry.name == name) {
            Some(existing) => existing.has_process = existing.has_process || is_process,
            None => filters.push(FilterEntry {
                name: name.to_string(),
                has_process: is_process,
            }),
        }
    }
    Ok(filters)
}

/// `git config --get-regexp` ends with 1 when no key matches.
const NO_MATCHING_KEY: i32 = 1;

/// One config pre-read, failing closed. `Ok(None)` only when there is nothing to guard: no key
/// matched, the folder does not exist (no config can be there, and the run itself reports the
/// folder), or `git` cannot start (the run itself fails the same way). Every other end is an error,
/// so no `git` runs without its filter guard: a read that does not finish (an included named pipe
/// never answers), one past `limit` bytes, one a signal ended, and a config `git` cannot read.
fn read_config(
    cwd: &Path,
    environment: &[(OsString, OsString)],
    args: &[&str],
    limit: u64,
) -> Result<Option<String>, HardeningError> {
    if !cwd.is_dir() {
        return Ok(None);
    }
    let mut command = Command::new("git");
    hide_console(&mut command);
    command
        .args(BASE_HARDENING)
        .arg(LITERAL_PATHSPECS)
        .arg("-C")
        .arg(cwd)
        .arg("config")
        .args(args)
        .env_clear()
        .envs(git_env(environment.iter().cloned(), false))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let Ok(mut child) = command.spawn() else {
        return Ok(None);
    };
    let Some(stdout) = child.stdout.take() else {
        let _ = child.kill();
        let _ = child.wait();
        return Err(HardeningError::ConfigUnreadable);
    };
    let exceeded = Arc::new(AtomicBool::new(false));
    let reader = {
        let exceeded = Arc::clone(&exceeded);
        std::thread::spawn(move || {
            let (text, over) = read_up_to(stdout, limit);
            exceeded.store(over, Ordering::SeqCst);
            text
        })
    };
    let deadline = Instant::now() + CONFIG_READ_TIMEOUT;
    let status = loop {
        if exceeded.load(Ordering::SeqCst) {
            // A config that names more than the pre-read can hold cannot be neutralised. The exit
            // status of a command stopped by a closed pipe says nothing about that, so it is
            // never consulted.
            let _ = child.kill();
            let _ = child.wait();
            return Err(HardeningError::ConfigReadUnfinished);
        }
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => std::thread::sleep(CONFIG_READ_POLL),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(HardeningError::ConfigReadUnfinished);
            }
        }
    };
    let text = reader.join().unwrap_or_default();
    if exceeded.load(Ordering::SeqCst) {
        return Err(HardeningError::ConfigReadUnfinished);
    }
    match status.code() {
        // Ended by a signal.
        None => Err(HardeningError::ConfigReadUnfinished),
        Some(0) => Ok(Some(String::from_utf8_lossy(&text).into_owned())),
        Some(NO_MATCHING_KEY) => Ok(None),
        Some(_) => Err(HardeningError::ConfigUnreadable),
    }
}

/// Reads up to `limit` bytes and reports whether more was waiting: one extra byte is read to tell
/// a stream that ends exactly at the limit from one that goes past it.
fn read_up_to(source: impl Read, limit: u64) -> (Vec<u8>, bool) {
    let mut text = Vec::new();
    let _ = source.take(limit.saturating_add(1)).read_to_end(&mut text);
    let exceeded = u64::try_from(text.len()).map_or(true, |length| length > limit);
    if exceeded {
        text.truncate(usize::try_from(limit).unwrap_or(usize::MAX));
    }
    (text, exceeded)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_stream_ending_exactly_at_the_limit_is_whole() {
        let (text, exceeded) = read_up_to(&b"12345"[..], 5);
        assert_eq!((text.as_slice(), exceeded), (&b"12345"[..], false));
    }

    #[test]
    fn a_stream_one_byte_past_the_limit_is_exceeded_and_cut_at_the_limit() {
        let (text, exceeded) = read_up_to(&b"123456"[..], 5);
        assert_eq!((text.as_slice(), exceeded), (&b"12345"[..], true));
    }

    #[test]
    fn a_zero_limit_exceeds_on_any_output_and_not_on_none() {
        assert!(read_up_to(&b"x"[..], 0).1);
        assert!(!read_up_to(&b""[..], 0).1);
    }
}
