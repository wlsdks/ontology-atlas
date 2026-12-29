//! The `git` runs this crate makes before the one it was asked for: what the config says, and which
//! repositories lie inside this one.
//!
//! They run with the same base hardening as any other run, as local reads, and fail closed: a
//! pre-read that does not finish, prints more than its bound or is stopped by a signal is an error,
//! so no `git` runs without its guard. An included named pipe never answers.

use std::ffi::{OsStr, OsString};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use crate::HardeningError;
use crate::argv::{BASE_HARDENING, subcommand_at};
use crate::environment::git_env;
use crate::last_moment::at_most;
use crate::program::git_program;
use crate::runner::{Ending, hide_console};

const READ_TIMEOUT: Duration = Duration::from_millis(5000);
/// What the caller waits past the deadline for a run to be ended.
const ENDING: Duration = Duration::from_secs(1);

/// The environment a run starts from, so a pre-read finds the same `git` and the same config of
/// the person.
pub(crate) type Environment = [(OsString, OsString)];

/// How `git` is told which repository a pre-read is about.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(crate) enum Place {
    /// The one `git` finds from this folder, as the run itself does.
    Around(PathBuf),
    /// The one the run names from this folder, with these options of its own. What a repository's
    /// settings say can depend on which of its worktrees asks.
    Named(PathBuf, Vec<String>),
    /// The one checked out in this folder, named the way `git` names it to the run it starts there:
    /// without a search, so without the owner check that belongs to one.
    CheckedOut(PathBuf),
    /// The one whose own folder this is, whose files may not be checked out anywhere.
    GitDir(PathBuf),
}

impl Place {
    /// The repository of the run `args` in `cwd`.
    pub(crate) fn of<S: AsRef<str>>(cwd: &Path, args: &[S]) -> Self {
        let before = args.iter().take(subcommand_at(args).unwrap_or(args.len()));
        let naming: Vec<String> = before
            .map(AsRef::as_ref)
            .filter(|word| word.starts_with("--git-dir=") || word.starts_with("--work-tree="))
            .map(str::to_string)
            .collect();
        if naming.is_empty() {
            Self::Around(cwd.to_path_buf())
        } else {
            Self::Named(cwd.to_path_buf(), naming)
        }
    }

    pub(crate) fn path(&self) -> &Path {
        match self {
            Self::Around(path)
            | Self::Named(path, _)
            | Self::CheckedOut(path)
            | Self::GitDir(path) => path,
        }
    }

    fn arguments(&self) -> Vec<OsString> {
        let folder = crate::git_folder::git_folder(self.path());
        let path = folder.as_os_str();
        let joined = |flag: &str| {
            let mut argument = OsString::from(flag);
            argument.push(path);
            argument
        };
        match self {
            Self::Around(_) => vec!["-C".into(), path.into()],
            Self::Named(_, options) => {
                let mut arguments = vec![OsString::from("-C"), path.into()];
                arguments.extend(options.iter().map(OsString::from));
                arguments
            }
            Self::CheckedOut(_) => vec!["-C".into(), path.into(), "--git-dir=.git".into()],
            // A kept submodule's config names the folder it was checked out in, which may be gone,
            // and `git` stops there unless another one is given.
            Self::GitDir(_) => vec![joined("--git-dir="), joined("--work-tree=")],
        }
    }
}

/// How a pre-read ended, when it ended on its own.
pub(crate) struct PreRead<T> {
    pub(crate) code: i32,
    pub(crate) output: T,
}

/// Runs `git` with `args` about `place`. `collect` reads what it prints and answers whether that
/// went past its bound, which ends the run. `Ok(None)` only when there is nothing to guard: the
/// folder does not exist or no `git` is installed, and the run itself then fails the same way. Any
/// other failure to start may pass by the time of the run, so it is an error.
pub(crate) fn pre_read<T, C>(
    place: &Place,
    environment: &Environment,
    args: &[impl AsRef<OsStr>],
    collect: C,
) -> Result<Option<PreRead<T>>, HardeningError>
where
    T: Send + 'static,
    C: FnOnce(std::process::ChildStdout) -> (T, bool) + Send + 'static,
{
    if !place.path().is_dir() {
        return Ok(None);
    }
    let mut command = Command::new(git_program(environment, false));
    hide_console(&mut command);
    command
        .args(BASE_HARDENING)
        .args(place.arguments())
        .args(args)
        .env_clear()
        .envs(git_env(environment.iter().cloned(), false))
        // In a UTF-8 locale a pattern's `.` matches no byte outside UTF-8, so a name with one would
        // be missing from the answer instead of refused.
        .env("LC_ALL", "C")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    answer_of(command, collect)
}

/// The path `program` prints for `argument`, about no repository.
#[cfg(target_os = "macos")]
pub(crate) fn printed_by(
    program: &str,
    argument: &str,
    environment: &Environment,
) -> Option<PathBuf> {
    let mut command = Command::new(program);
    command
        .arg(argument)
        .env_clear()
        .envs(git_env(environment.iter().cloned(), false))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let read = answer_of(command, |stdout| read_up_to(stdout, 64 * 1024)).ok()??;
    let printed = read.output.strip_suffix(b"\n")?;
    printed_path(printed).filter(|_| read.code == 0)
}

fn answer_of<T, C>(command: Command, collect: C) -> Result<Option<PreRead<T>>, HardeningError>
where
    T: Send + 'static,
    C: FnOnce(std::process::ChildStdout) -> (T, bool) + Send + 'static,
{
    let longest = at_most(READ_TIMEOUT);
    if longest.is_zero() {
        return Err(HardeningError::ConfigReadUnfinished);
    }
    // Run on a thread of its own, since a start the system holds passes any deadline. One left
    // behind only reads, and ends at the deadline it then has.
    let (answer, answered) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = answer.send(read_to_end(command, longest, collect));
    });
    answered
        .recv_timeout(longest + ENDING)
        .unwrap_or(Err(HardeningError::ConfigReadUnfinished))
}

fn read_to_end<T, C>(
    mut command: Command,
    longest: Duration,
    collect: C,
) -> Result<Option<PreRead<T>>, HardeningError>
where
    T: Send + 'static,
    C: FnOnce(std::process::ChildStdout) -> (T, bool) + Send + 'static,
{
    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(HardeningError::ConfigReadUnfinished),
    };
    let Some(stdout) = child.stdout.take() else {
        let _ = child.kill();
        let _ = child.wait();
        return Err(HardeningError::ConfigUnreadable);
    };
    let (collected, answer) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = collected.send(collect(stdout));
    });
    let deadline = Instant::now() + longest;
    let mut ending = Ending::new();
    // The output closes as `git` ends, so waiting for that loses no time to a clock. Past the bound
    // nothing more is waited for: what was not read cannot be guarded, and the exit status of a
    // command stopped by a closed pipe says nothing about that.
    let output = match answer.recv_timeout(longest) {
        Ok((output, false)) => Some(output),
        _ => None,
    };
    let ended = output.and_then(|output| {
        loop {
            match child.try_wait() {
                Ok(Some(status)) => return Some((status, output)),
                Ok(None) if Instant::now() < deadline => ending.wait(),
                _ => return None,
            }
        }
    });
    let Some((status, output)) = ended else {
        let _ = child.kill();
        let _ = child.wait();
        return Err(HardeningError::ConfigReadUnfinished);
    };
    match status.code() {
        // Ended by a signal.
        None => Err(HardeningError::ConfigReadUnfinished),
        Some(code) => Ok(Some(PreRead { code, output })),
    }
}

/// `git config --get-regexp` ends with 1 when no key matches.
pub(crate) const NO_MATCHING_KEY: i32 = 1;

/// One entry of the config, as `git config --show-scope --show-origin -z --get-regexp` prints it.
pub(crate) struct ConfigEntry<'a> {
    pub(crate) scope: &'a [u8],
    /// `file:` and the file that holds it, for an entry of a file.
    pub(crate) origin: &'a [u8],
    /// Section and last part in lower case, the name between them as written.
    pub(crate) key: &'a [u8],
    pub(crate) value: &'a [u8],
}

/// Every entry whose key matches `pattern`, of every scope, given to `each` in the order `git`
/// reads them. Every scope with its scope named, instead of `--local`, so a folder outside any
/// repository answers "no key" and only a config `git` cannot read fails.
///
/// Answers whether a `git` said this. What Apple's launcher ends with when its tools are gone is
/// also what `git` ends with when no key matches, and a broken helper can end well and print
/// nothing. So the read asks as well for a setting this crate gives every run
/// ([`BASE_HARDENING`]): a `git` that ran always has that one to print.
pub(crate) fn read_config(
    place: &Place,
    environment: &Environment,
    pattern: &str,
    limit: u64,
    mut each: impl FnMut(ConfigEntry<'_>) -> Result<(), HardeningError>,
) -> Result<bool, HardeningError> {
    let pattern = format!("^core\\.fsmonitor$|{pattern}");
    let args = [
        "config",
        "--show-scope",
        "--show-origin",
        "--includes",
        "-z",
        "--get-regexp",
        pattern.as_str(),
    ];
    let collect = move |stdout| read_up_to(stdout, limit);
    let Some(read) = pre_read(place, environment, &args, collect)? else {
        return Ok(false);
    };
    match read.code {
        0 => {}
        NO_MATCHING_KEY => return Ok(false),
        _ => return Err(HardeningError::ConfigUnreadable),
    }
    // `<scope> NUL <origin> NUL <key> LF <value> NUL`, and no line feed for a key written without a
    // value. A name holds any byte but these two.
    let mut fields = read.output.split(|byte| *byte == 0);
    let mut is_said_by_git = false;
    while let (Some(scope), Some(origin), Some(entry)) =
        (fields.next(), fields.next(), fields.next())
    {
        let mut parts = entry.splitn(2, |byte| *byte == b'\n');
        let key = parts.next().unwrap_or_default();
        let value = parts.next().unwrap_or_default();
        // A repository's own is turned off for every run, so nobody needs to hear of it either.
        if key == b"core.fsmonitor" {
            is_said_by_git = true;
            continue;
        }
        each(ConfigEntry {
            scope,
            origin,
            key,
            value,
        })?;
    }
    Ok(is_said_by_git)
}

/// Reads up to `limit` bytes and reports whether more was waiting: one extra byte is read to tell
/// a stream that ends exactly at the limit from one that goes past it.
pub(crate) fn read_up_to(source: impl Read, limit: u64) -> (Vec<u8>, bool) {
    let mut text = Vec::new();
    let _ = source.take(limit.saturating_add(1)).read_to_end(&mut text);
    let exceeded = u64::try_from(text.len()).map_or(true, |length| length > limit);
    if exceeded {
        text.truncate(usize::try_from(limit).unwrap_or(usize::MAX));
    }
    (text, exceeded)
}

#[cfg_attr(
    unix,
    expect(
        clippy::unnecessary_wraps,
        reason = "on Unix every byte string is a path; elsewhere it can fail"
    )
)]
/// A path `git` printed. Bytes that are no text name a file on Unix only; elsewhere the path cannot
/// be followed, so `None`.
pub(crate) fn printed_path(bytes: &[u8]) -> Option<PathBuf> {
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStrExt;
        Some(PathBuf::from(OsStr::from_bytes(bytes)))
    }
    #[cfg(not(unix))]
    {
        std::str::from_utf8(bytes)
            .ok()
            .map(|text| PathBuf::from(OsStr::new(text)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A `git` that is there and does not start, as when the computer is out of processes.
    #[cfg(unix)]
    #[test]
    fn only_a_missing_git_leaves_nothing_to_guard() {
        let folder = tempfile::tempdir().expect("folder");
        let place = Place::Around(folder.path().to_path_buf());
        let environment = [(OsString::from("PATH"), folder.path().into())];
        let read = || {
            let collect = |stdout| read_up_to(stdout, 1);
            pre_read(&place, &environment, &["--version"], collect).map(|read| read.is_some())
        };
        assert!(matches!(read(), Ok(false)), "no git at all");
        std::fs::write(folder.path().join("git"), "").expect("no program");
        assert!(matches!(read(), Err(HardeningError::ConfigReadUnfinished)));
    }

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
