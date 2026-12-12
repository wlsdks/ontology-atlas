//! Turning off every program a repository's own config names for a run this crate starts.
//!
//! `git` runs programs a config names: a filter on add and checkout, a merge driver on a merge, a
//! hook on many verbs. The repository chooses the names and no `git` flag takes a wildcard, so its
//! config is read, and every name found is given a harmless value on the command line, which `git`
//! reads last. The keys are those of gitattributes(5), git-hook(1) and git-config(1).

use std::collections::{BTreeMap, BTreeSet, HashMap};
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

/// The `-c` pairs that turn a repository's programs off.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct ConfigOverrides {
    /// Carried by every run.
    pub(crate) every_verb: Vec<String>,
    /// Carried by every run but the snapshot commit, which runs the person's hooks.
    pub(crate) hooks_off: Vec<String>,
}

type Cache = Mutex<HashMap<PathBuf, Arc<ConfigOverrides>>>;

fn cache() -> &'static Cache {
    static CACHE: OnceLock<Cache> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Repository config is discovered once per folder; clearing it lets a test rebuild a fixture
/// under the same path.
pub fn clear_config_cache() {
    if let Ok(mut entries) = cache().lock() {
        entries.clear();
    }
}

/// The overrides for a run in `cwd`. `environment` is the one the run starts from, so the pre-read
/// finds the same `git` and the same global config.
///
/// A local read keeps what it found for the folder. A network run reads again and forgets what
/// every folder found: a config may include a file the repository tracks, so a pull can bring a
/// name the last read did not see, and the pull after it would run that program.
pub(crate) fn config_overrides_for(
    cwd: &Path,
    environment: &[(OsString, OsString)],
    network: bool,
) -> Result<Arc<ConfigOverrides>, HardeningError> {
    if network {
        clear_config_cache();
        return discover_config_overrides(cwd, environment, CONFIG_OUTPUT_LIMIT).map(Arc::new);
    }
    if let Some(found) = cache()
        .lock()
        .ok()
        .and_then(|entries| entries.get(cwd).cloned())
    {
        return Ok(found);
    }
    let overrides = Arc::new(discover_config_overrides(
        cwd,
        environment,
        CONFIG_OUTPUT_LIMIT,
    )?);
    if let Ok(mut entries) = cache().lock() {
        entries.insert(cwd.to_path_buf(), Arc::clone(&overrides));
    }
    Ok(overrides)
}

/// The overrides every verb carries in `cwd`, from this process's environment, reading the config
/// up to `limit` bytes. The limit is a parameter so a test can plant a config the read cannot hold.
#[cfg(feature = "test-hooks")]
#[doc(hidden)]
pub fn discover_config_overrides_with_limit(
    cwd: &Path,
    limit: u64,
) -> Result<Vec<String>, HardeningError> {
    let environment: Vec<(OsString, OsString)> = std::env::vars_os().collect();
    discover_config_overrides(cwd, &environment, limit).map(|overrides| overrides.every_verb)
}

/// A merge driver that merges as `git` does without one. No config value unnames a driver, and an
/// empty one stops the merge, so the command is `git`'s own text merge, with the marker length and
/// labels `git` hands a driver (`%L`, `%X`, `%S`, `%Y`) and the diff algorithm its merge uses. The
/// result is written over `%A`, conflict markers included.
///
/// `git merge-file` answers with the number of conflicts; 129 says this `git` is older than 2.44,
/// which had neither the option nor the labels. Any other answer from 128 up is a merge it could
/// not do, a binary file above all: `%A` still holds this side whole, so the answer is "conflict",
/// as `git`'s own merge answers there.
const TEXT_MERGE: &str = "m() { git merge-file --marker-size %L \"$@\" %A %O %B; }; \
     m --diff-algorithm histogram -L %X -L %S -L %Y; s=$?; \
     if [ $s -eq 129 ]; then m -L ours -L base -L theirs; s=$?; fi; \
     if [ $s -ge 128 ]; then s=1; fi; exit $s";

/// The programs a repository's own scopes name, by the name `git` looks them up with.
#[derive(Debug, Default)]
struct NamedPrograms {
    /// Each filter, and whether it defines a process filter.
    filters: BTreeMap<String, bool>,
    merge_drivers: BTreeSet<String>,
    hooks: BTreeSet<String>,
    /// Keys an empty value turns into a failure to start.
    emptied: BTreeSet<String>,
    alternate_refs_command: bool,
    recent_objects_hook: bool,
}

fn push_pair(pairs: &mut Vec<String>, pair: impl Into<String>) {
    pairs.push("-c".to_string());
    pairs.push(pair.into());
}

fn discover_config_overrides(
    cwd: &Path,
    environment: &[(OsString, OsString)],
    limit: u64,
) -> Result<ConfigOverrides, HardeningError> {
    let programs = collect_named_programs(cwd, environment, limit)?;
    let mut overrides = ConfigOverrides::default();
    let every_verb = &mut overrides.every_verb;
    for (name, has_process) in programs.filters {
        // Identity clean and smudge satisfy even a required filter (git-crypt).
        push_pair(every_verb, format!("filter.{name}.clean=cat"));
        push_pair(every_verb, format!("filter.{name}.smudge=cat"));
        // Empty the process filter only when one is defined, so `git` falls back to the identity
        // clean and smudge; an empty `process=` on a clean-only filter breaks a required one.
        if has_process {
            push_pair(every_verb, format!("filter.{name}.process="));
        }
    }
    for name in programs.merge_drivers {
        push_pair(every_verb, format!("merge.{name}.driver={TEXT_MERGE}"));
        // Two common ancestors are merged first, without a person to ask: the built-in merge then
        // keeps the older binary file, which a driver cannot know to do.
        push_pair(every_verb, format!("merge.{name}.recursive=text"));
    }
    for key in programs.emptied {
        push_pair(every_verb, format!("{key}="));
    }
    if programs.alternate_refs_command {
        // Prints no ref, so a fetch offers fewer commits as already held and still succeeds.
        push_pair(every_verb, "core.alternateRefsCommand=:");
    }
    if programs.recent_objects_hook {
        // The hook is a list no value resets, so the clean-up that runs it does not start. The
        // person's own `git` still cleans up.
        push_pair(every_verb, "maintenance.auto=false");
    }
    for name in programs.hooks {
        push_pair(
            &mut overrides.hooks_off,
            format!("hook.{name}.enabled=false"),
        );
    }
    Ok(overrides)
}

/// The config scopes the repository controls. `local` covers a name pulled in with
/// `include.path` or `includeIf`, since an included file reports the scope that included it;
/// `worktree` is `.git/config.worktree`, read only when the repository enables it, as `git` does.
/// The person's own global and system scopes are left alone, so their LFS or git-crypt filters and
/// their merge drivers keep working.
const REPOSITORY_SCOPES: [&[u8]; 2] = [b"local", b"worktree"];

/// The keys that name a program for a verb this crate's callers run, as `git config` prints them:
/// section and last part in lower case.
///
/// `git` starts a remote or credential helper as `git remote-<helper>`, and an alias answers for a
/// helper that is not installed, so an alias by such a name is a program too. The transport,
/// credential and signing keys (`core.sshCommand`, `credential.helper`, `gpg.program` and their
/// like) are absent on purpose: people set them per repository, and without them their own fetch
/// or signature fails.
const PROGRAM_KEYS: &str = "^(filter\\..*|merge\\..*\\.driver|hook\\..*|\
                            alias\\.(remote|credential)-.*|remote\\..*\\.vcs|\
                            core\\.alternaterefscommand|gc\\.recentobjectshook)$";

/// Every program the repository's own scopes name. One read of every scope with its scope named,
/// instead of `--local`, so a folder outside any repository answers "no key" (exit 1) and only a
/// config `git` cannot read fails.
fn collect_named_programs(
    cwd: &Path,
    environment: &[(OsString, OsString)],
    limit: u64,
) -> Result<NamedPrograms, HardeningError> {
    let mut programs = NamedPrograms::default();
    let args = [
        "--show-scope",
        "--includes",
        "-z",
        "--get-regexp",
        PROGRAM_KEYS,
    ];
    let Some(stdout) = read_config(cwd, environment, &args, limit)? else {
        return Ok(programs);
    };
    // `<scope> NUL <key> LF <value> NUL`, and no line feed for a key written without a value. A
    // name holds any byte but these two.
    let mut fields = stdout.split(|byte| *byte == 0);
    while let (Some(scope), Some(entry)) = (fields.next(), fields.next()) {
        if !REPOSITORY_SCOPES.contains(&scope) {
            continue;
        }
        let mut parts = entry.splitn(2, |byte| *byte == b'\n');
        let key = parts.next().unwrap_or_default();
        let value = parts.next().unwrap_or_default();
        programs.add(key, value)?;
    }
    Ok(programs)
}

impl NamedPrograms {
    fn add(&mut self, key: &[u8], value: &[u8]) -> Result<(), HardeningError> {
        // `-c` ends the key at the first `=`, and an argument here is text, so a key with an `=` or
        // with other bytes cannot be turned off, while `git` would still run what it names.
        let key = std::str::from_utf8(key)
            .ok()
            .filter(|key| !key.contains('='))
            .ok_or(HardeningError::ProgramNameUnspeakable)?;
        let Some((section, rest)) = key.split_once('.') else {
            return Ok(());
        };
        // An empty name is a name: `[merge ""]` answers `merge=` in the attributes.
        let named = rest.rsplit_once('.');
        match (section, named) {
            ("filter", Some((name, last))) => {
                *self.filters.entry(name.to_string()).or_default() |= last == "process";
            }
            ("merge", Some((name, _))) => {
                self.merge_drivers.insert(name.to_string());
            }
            ("hook", Some((name, _))) => {
                self.hooks.insert(name.to_string());
            }
            ("alias", _) => {
                self.emptied.insert(key.to_string());
            }
            // A helper is looked up on the search path, where only the person installs, unless its
            // name holds a separator: then `git` starts that file of the working tree.
            ("remote", Some(_)) if value.iter().any(|byte| matches!(byte, b'/' | b'\\')) => {
                self.emptied.insert(key.to_string());
            }
            ("core", None) => self.alternate_refs_command = true,
            ("gc", None) => self.recent_objects_hook = true,
            _ => {}
        }
        Ok(())
    }
}

/// `git config --get-regexp` ends with 1 when no key matches.
const NO_MATCHING_KEY: i32 = 1;

/// One config pre-read, failing closed. `Ok(None)` only when there is nothing to guard: no key
/// matched, the folder does not exist (no config can be there, and the run itself reports the
/// folder), or `git` cannot start (the run itself fails the same way). Every other end is an error,
/// so no `git` runs without its guard: a read that does not finish (an included named pipe
/// never answers), one past `limit` bytes, one a signal ended, and a config `git` cannot read.
fn read_config(
    cwd: &Path,
    environment: &[(OsString, OsString)],
    args: &[&str],
    limit: u64,
) -> Result<Option<Vec<u8>>, HardeningError> {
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
        // In a UTF-8 locale the pattern's `.` matches no byte outside UTF-8, so such a name would
        // be missing from the answer instead of refused.
        .env("LC_ALL", "C")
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
        Some(0) => Ok(Some(text)),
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
