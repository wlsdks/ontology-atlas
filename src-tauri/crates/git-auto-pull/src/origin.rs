//! Origin asked for its new commits, and what the files of Git say of the last time somebody did.

use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Duration;

use act_door::Turn;
use atlas_contract::Moment;
use confined_files::epoch_milliseconds;
use git_calls::classify::{classified_error_string, classify_git_error, git_error_text};
use git_calls::runner::{StoppableRun, run_network_git_until};
use git_calls::worktree_places::{modified, open_regular_no_follow};

use crate::looking::{Main, is_a_refusal, is_written_elsewhere, lock_at};
use crate::rules::GitLock;

/// `fetch.bundleURI` has a fetch load from an address beside the one it is given.
pub(crate) const NO_OTHER_ADDRESS: &str = "fetch.bundleURI=";
/// Before one refspec, so nothing but that branch comes: one of the person's that came too would have
/// `push --force-with-lease` pass over commits nobody saw. It takes no name away, and leaves `FETCH_HEAD` to
/// their own `git pull`. A helper that signs in is told that nobody is there to ask.
const FETCH: [&str; 12] = [
    "-c",
    "credential.interactive=false",
    "-c",
    NO_OTHER_ADDRESS,
    "fetch",
    "--no-write-fetch-head",
    "--no-tags",
    "--no-prune",
    "--no-prune-tags",
    "--no-recurse-submodules",
    // Else the repository's own refspecs have a say as well.
    "--refmap=",
    "origin",
];
const NOBODY_TO_ASK: &str = "unable to get password from user";
/// How long a try may take, the next one after a try that ran out of time.
pub(crate) const LONGEST: [Duration; 3] = [
    Duration::from_mins(1),
    Duration::from_mins(5),
    Duration::from_mins(10),
];
const FETCH_NOTE_LIMIT: u64 = 4 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Asked {
    Answered,
    /// It answered, and has no such branch.
    HasNoSuchBranch,
    /// A press waited for its turn, Auto-pull was switched off, or the name to write came to stand for a
    /// branch.
    Stopped,
    /// Git did not say what a fetch would write, so none was made.
    Unread,
    SignInRefused,
    /// The repository's own settings keep Atlas from asking.
    BySettings,
    /// It could not be reached.
    NoAnswer,
    /// Another Git moves the same names, or died on the way: its lock.
    Locked(Option<GitLock>),
    TooLong,
    /// Any other error, with Git's line of it.
    Refused(Option<String>),
}

/// Origin's `branch`, and no other.
pub(crate) fn ask_origin(
    turn: &Turn,
    top: &Path,
    branch: &str,
    longest: Duration,
    stop: &dyn Fn() -> bool,
) -> Asked {
    let name = format!("refs/remotes/origin/{branch}");
    // Read last: through a name that stands for a branch the fetch would write that branch.
    match is_written_elsewhere(top, &name) {
        Ok(false) => {}
        Ok(true) => return Asked::Stopped,
        Err(error) => {
            log::warn!("auto-pull: origin was not fetched: {error}");
            return Asked::Unread;
        }
    }
    let refspec = format!("+refs/heads/{branch}:{name}");
    let fetch = [&FETCH[..], &[&refspec]].concat();
    let asked = match run_network_git_until(turn, top, &fetch, longest, stop) {
        Ok(StoppableRun::Stopped) => Asked::Stopped,
        Ok(StoppableRun::Finished(run)) if run.success => return Asked::Answered,
        Ok(StoppableRun::Finished(run)) if lacks(&run.stderr, branch) => {
            return Asked::HasNoSuchBranch;
        }
        Ok(StoppableRun::Finished(run)) => failure(&git_error_text(&run)),
        Err(error) if error.split(':').next() == Some("git-network-timeout") => Asked::TooLong,
        Err(error) if is_a_refusal(&error) => Asked::BySettings,
        Err(_) => Asked::NoAnswer,
    };
    log::info!("auto-pull: origin was not fetched: {}", asked.word());
    asked
}

impl Asked {
    /// For the log, which holds none of Git's words.
    fn word(&self) -> &'static str {
        match self {
            Self::Answered | Self::HasNoSuchBranch => "answered",
            Self::Stopped => "stopped",
            Self::Unread => "unread",
            Self::SignInRefused => "sign-in",
            Self::BySettings => "settings",
            Self::NoAnswer => "no-answer",
            Self::Locked(_) => "locked",
            Self::TooLong => "too-long",
            Self::Refused(_) => "refused",
        }
    }
}

/// Whether origin answered that it has no `branch`. What a server says stands behind `remote:`.
fn lacks(said: &str, branch: &str) -> bool {
    let tells = format!("fatal: couldn't find remote ref refs/heads/{branch}");
    said.lines().any(|line| line.trim() == tells)
}

/// How Git tells that a remote was not reached, or broke off, in lower case. A person's line is down, or the
/// server is.
const NOT_REACHED: [&str; 21] = [
    "could not resolve",
    "couldn't resolve",
    "name or service not known",
    "nodename nor servname",
    "temporary failure in name resolution",
    "unable to look up",
    "failed to connect",
    "couldn't connect",
    "could not connect",
    "unable to connect",
    "connection refused",
    "connection reset",
    "connection closed",
    "timed out",
    "is unreachable",
    "no route to host",
    "hung up unexpectedly",
    "unexpected disconnect",
    "early eof",
    "returned error: 5",
    "returned error: 429",
];

/// What went wrong, by what Git wrote. It is English (`runner::untranslated`).
fn failure(said: &str) -> Asked {
    let lower = said.to_lowercase();
    let has = |tells: &[&str]| tells.iter().any(|tell| lower.contains(tell));
    // How Git ends where no helper has a sign-in and nobody may be asked for one.
    if said.contains(NOBODY_TO_ASK) || code_of(said) == "remote-auth" {
        return Asked::SignInRefused;
    }
    // A name in the way, such as an old `main/one` of `main`: the next try ends the same.
    let refused = ["exists; cannot create", "[rejected]"];
    let lock = held_lock(said);
    let was_beaten = lock.is_some() || has(&["but expected", "reference already exists"]);
    if !has(&refused) && was_beaten {
        return Asked::Locked(lock.and_then(|file| lock_at(&file)));
    }
    let is_unknown =
        has(&["repository not found"]) || has(&["repository '"]) && has(&["' not found"]);
    if !has(&refused) && !is_unknown && (has(&NOT_REACHED) || code_of(said) == "remote-unreachable")
    {
        return Asked::NoAnswer;
    }
    // Git's summary of the name says more than the error above it.
    let tells = [&refused[..], &["(unable to update local ref)"]].concat();
    let of_a_name = |line: &&str| tells.iter().any(|tell| line.contains(tell));
    let is_an_error = |line: &&str| {
        let line = line.to_lowercase();
        ["error:", "fatal:", "remote:"]
            .iter()
            .any(|it| line.starts_with(it))
    };
    let lines = || said.lines().map(str::trim).filter(|line| !line.is_empty());
    let line = lines()
        .find(of_a_name)
        .or_else(|| lines().find(is_an_error));
    Asked::Refused(line.or_else(|| lines().next()).and_then(without_address))
}

fn code_of(said: &str) -> String {
    let error = classified_error_string(&classify_git_error(said, "fetch"));
    error.split(':').next().unwrap_or_default().to_string()
}

/// `line` as a person may see it: the address can hold a password.
fn without_address(line: &str) -> Option<String> {
    let error = classified_error_string(&classify_git_error(line, "fetch"));
    let (_, said) = error.split_once(": ")?;
    let said = said.strip_prefix("git fetch: ").unwrap_or(said);
    let words: Vec<&str> = said.split_whitespace().collect();
    (!words.is_empty()).then(|| words.join(" "))
}

/// The lock another Git holds: `Unable to create '<file>.lock': File exists.` With any other end, such as
/// `Permission denied`, nobody holds it and no wait helps.
pub(crate) fn held_lock(said: &str) -> Option<PathBuf> {
    let (before, _) = said.split_once(".lock': File exists")?;
    let (_, file) = before.rsplit_once('\'')?;
    Some(format!("{file}.lock").into())
}

/// When another program last fetched `main` from origin, by the `FETCH_HEAD` of each worktree. `common` is
/// the folder all of them share.
pub(crate) fn fetched_by_another(common: &Path, main: &Main) -> Option<Moment> {
    let origin = without_sign_in(&main.origin_url);
    let is_it = |line: &str| {
        let mut words = line.split('\t');
        let commit = words.next();
        let from = words.nth(1).unwrap_or_default();
        let from = from.strip_prefix(&format!("branch '{}' of ", main.branch));
        commit == Some(&main.origins) && from.is_some_and(|url| without_sign_in(url) == origin)
    };
    let fetched = fetch_notes(common)
        .into_iter()
        .filter(|note| text_of(note).is_some_and(|text| text.lines().any(is_it)));
    fetched
        .filter_map(|note| written_at(&note))
        .max_by_key(|at| at.epoch_ms())
}

/// Whether a fetch, a pull or a push of somebody's went through to `origin_url` after `since`: it left its
/// note, or moved a branch of origin's. One that fails leaves an empty note.
pub(crate) fn was_reached_after(common: &Path, origin_url: &str, since: Moment) -> bool {
    let is_after =
        |file: &Path| written_at(file).is_some_and(|at| at.epoch_ms() > since.epoch_ms());
    let origin = without_sign_in(origin_url);
    let is_from_it = |line: &str| {
        let from = line
            .split('\t')
            .nth(2)
            .and_then(|what| what.split_once(" of "));
        // `git fetch <address>` leaves the address alone.
        let from = from.map_or_else(|| line.split('\t').nth(2), |(_, from)| Some(from));
        from.is_some_and(|url| without_sign_in(url) == origin)
    };
    let names_it = |note: &PathBuf| text_of(note).is_some_and(|text| text.lines().any(is_from_it));
    let mut notes = fetch_notes(common).into_iter();
    notes.any(|note| is_after(&note) && names_it(&note))
        || any_file_below(&common.join("logs/refs/remotes/origin"), &is_after)
}

fn fetch_notes(common: &Path) -> Vec<PathBuf> {
    let records = fs::read_dir(common.join("worktrees"));
    let records = records.into_iter().flatten().flatten().map(|it| it.path());
    let folders = std::iter::once(common.to_path_buf()).chain(records);
    folders.map(|folder| folder.join("FETCH_HEAD")).collect()
}

fn text_of(note: &Path) -> Option<String> {
    let mut text = Vec::new();
    let file = open_regular_no_follow(note)?;
    file.take(FETCH_NOTE_LIMIT).read_to_end(&mut text).ok()?;
    Some(String::from_utf8_lossy(&text).into_owned())
}

fn written_at(file: &Path) -> Option<Moment> {
    modified(file).and_then(|at| Moment::at_epoch_ms(epoch_milliseconds(at)))
}

fn any_file_below(folder: &Path, is_it: &dyn Fn(&Path) -> bool) -> bool {
    let entries = fs::read_dir(folder).into_iter().flatten().flatten();
    let mut entries = entries.map(|entry| (entry.path(), entry.file_type()));
    entries.any(|(path, kind)| match kind {
        Ok(kind) if kind.is_dir() => any_file_below(&path, is_it),
        Ok(kind) => kind.is_file() && is_it(&path),
        Err(_) => false,
    })
}

/// An address as Git writes it into `FETCH_HEAD`: without who signs in and without its ending.
pub(crate) fn without_sign_in(url: &str) -> String {
    let (scheme, rest) = match url.split_once("://") {
        Some((scheme, rest)) => (format!("{scheme}://"), rest),
        None => (String::new(), url),
    };
    let host = rest.split('/').next().unwrap_or_default();
    let is_local = scheme.is_empty() && !host.contains(':');
    let rest = match host.rfind('@') {
        Some(at) if !is_local => rest.get(at + 1..).unwrap_or_default(),
        _ => rest,
    };
    let rest = rest.trim_end_matches('/');
    format!("{scheme}{}", rest.strip_suffix(".git").unwrap_or(rest))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// As Git 2.54 and `ssh` write them.
    #[test]
    fn a_line_that_is_down_is_told_apart_from_an_error_that_stays() {
        for said in [
            "fatal: unable to access 'https://host.example/a/': Could not resolve host: host.example",
            "fatal: unable to access 'https://host.example/a/': The requested URL returned error: 503",
            "ssh: connect to host host.example port 22: Operation timed out\nfatal: Could not read \
             from remote repository.",
            "fatal: '/gone' does not appear to be a git repository\nfatal: Could not read from remote \
             repository.",
        ] {
            assert_eq!(failure(said), Asked::NoAnswer, "{said}");
        }
        for said in [
            "error: cannot lock ref 'refs/remotes/origin/main': is at 1 but expected 2",
            "error: cannot lock ref 'refs/remotes/origin/main': Unable to create '/w/.git/main.lock': \
             File exists.",
        ] {
            assert_eq!(failure(said), Asked::Locked(None), "{said}");
        }
        for (said, line) in [
            (
                "From /w/o\n   1..2  main -> origin/main\nerror: cannot lock ref \
                 'refs/remotes/origin/main': Unable to create '/w/.git/main.lock': Permission denied",
                "error: cannot lock ref 'refs/remotes/origin/main': Unable to create \
                 '/w/.git/main.lock': Permission denied",
            ),
            (
                "ERROR: Repository not found.\nfatal: Could not read from remote repository.",
                "ERROR: Repository not found.",
            ),
            (
                "From host.example:a/b\n = [up to date]      main       -> origin/main\n \
                 ! [rejected]        v1         -> v1  (would clobber existing tag)",
                "! [rejected] v1 -> v1 (would clobber existing tag)",
            ),
            (
                "fatal: unable to access 'https://me:secret@host.example/a/': The requested URL \
                 returned error: 403",
                "fatal: unable to access '…': The requested URL returned error: 403",
            ),
        ] {
            assert_eq!(failure(said), Asked::Refused(Some(line.into())), "{said}");
        }
    }

    #[test]
    fn an_address_is_compared_as_git_notes_it() {
        for (set, noted) in [
            (
                "https://me:secret@host.example/a/b.git",
                "https://host.example/a/b",
            ),
            ("git@host.example:a/b.git", "host.example:a/b"),
            ("ssh://git@host.example/a/b/", "ssh://host.example/a/b"),
            ("/work/me@home/a.git", "/work/me@home/a"),
        ] {
            assert_eq!(without_sign_in(set), noted);
            assert_eq!(without_sign_in(noted), noted);
        }
    }
}
