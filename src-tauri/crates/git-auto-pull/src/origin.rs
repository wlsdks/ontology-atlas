//! Origin asked for its new commits, and what the files of Git say of the last time somebody did.

use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Duration;

use act_door::Turn;
use atlas_contract::Moment;
use confined_files::epoch_milliseconds;
use git_calls::classify::{classified_error_string, classify_git_error, git_error_text};
use git_calls::runner::{StoppableRun, is_refused_by_settings, run_network_git_until};
use git_calls::worktree_places::{modified, open_regular_no_follow};

use crate::looking::Main;

/// All branches, so that the last fetch is one of all. It takes no name away, which can be the last hold
/// on somebody's commits, and leaves `FETCH_HEAD` to the person's own `git pull`. A helper that signs in
/// is told that nobody is there to ask.
const FETCH: [&str; 8] = [
    "-c",
    "credential.interactive=false",
    "fetch",
    "--no-write-fetch-head",
    "--no-prune",
    "--no-prune-tags",
    "--no-recurse-submodules",
    "origin",
];
const NOBODY_TO_ASK: &str = "unable to get password from user";
const LONGEST: Duration = Duration::from_mins(1);
const FETCH_NOTE_LIMIT: u64 = 4 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Asked {
    Answered,
    /// A press waited for its turn, or Auto-pull was switched off.
    Stopped,
    SignInRefused,
    /// The repository's own settings keep Atlas from asking.
    BySettings,
    NoAnswer,
}

pub(crate) fn ask_origin(turn: &Turn, top: &Path, stop: &dyn Fn() -> bool) -> Asked {
    let error = match run_network_git_until(turn, top, &FETCH, LONGEST, stop) {
        Ok(StoppableRun::Stopped) => return Asked::Stopped,
        Ok(StoppableRun::Finished(run)) if run.success => return Asked::Answered,
        // How Git ends where no helper has a sign-in and nobody may be asked for one.
        Ok(StoppableRun::Finished(run)) if run.stderr.contains(NOBODY_TO_ASK) => {
            return Asked::SignInRefused;
        }
        Ok(StoppableRun::Finished(run)) => {
            classified_error_string(&classify_git_error(&git_error_text(&run), "fetch"))
        }
        Err(error) => error,
    };
    let is = |code: &str| error.split(':').next() == Some(code);
    log::info!(
        "auto-pull: origin was not fetched: {}",
        error.split(':').next().unwrap_or_default()
    );
    if is("remote-auth") {
        Asked::SignInRefused
    } else if is("network-local-command-config") || is_refused_by_settings(&error) {
        Asked::BySettings
    } else {
        Asked::NoAnswer
    }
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

/// Whether a fetch, a pull or a push of somebody's went through after `since`: it left its note, or moved
/// a branch of origin's.
pub(crate) fn was_reached_after(common: &Path, since: Moment) -> bool {
    let is_after =
        |file: &Path| written_at(file).is_some_and(|at| at.epoch_ms() > since.epoch_ms());
    // A fetch that fails leaves an empty one.
    let has_text = |note: &PathBuf| fs::metadata(note).is_ok_and(|note| note.len() > 0);
    let mut notes = fetch_notes(common).into_iter().filter(has_text);
    notes.any(|note| is_after(&note))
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
fn without_sign_in(url: &str) -> String {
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
