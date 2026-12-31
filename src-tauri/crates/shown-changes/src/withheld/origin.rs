//! Whether one file's text came from a secret-named one, read backwards from the file. Following
//! every secret forwards ([`super::moves_among`]) pairs the renames of each commit that touched one,
//! in the whole repository; backwards only the commits where this file could take a text over are
//! paired. Both find the same names, since both follow the same renames.

use std::collections::{BTreeSet, HashMap};
use std::path::Path;

use hardened_git::CommitId;

use super::raw_diff::{
    Change, DiffedFile, RENAMES_OVER, SUBMODULE, TEXTS_GONE, UNPAIRED, origins, read_changes,
};
use super::{COMMITS_PER_RUN, LOG_OF_FILES, is_secret_name, read_together};
use crate::named_commit::is_file_at;
use crate::runner::hardened_repository;
use atlas_contract::coded_error::coded;

#[cfg(test)]
mod tests;

/// Past this many commits to pair, following the secrets forwards is the shorter way.
const MOST_PAIRED: usize = 200;
/// Told how to compare a merge, Git takes three times as long, though it shows none.
const LOG_OF_PAST: [&str; 5] = [
    "-c",
    "log.showRoot=true",
    "log",
    "--no-merges",
    "--format=%x00%H",
];
/// Edits whose two texts one reader holds at a time.
const EDITS_PER_RUN: usize = 16;

/// Which commits a file's origin is looked for in.
#[derive(Clone, Copy)]
enum Span<'a> {
    /// All of a range, a merge against its first parent too.
    Range(&'a str),
    /// Those that gave the file the text it has at one commit. That can be the whole history, so what
    /// costs most and tells least is left out: a side whose text the file did not keep, the merges,
    /// whose files show in the commits they brought in, and an edited file that holds another one's
    /// exact bytes though little of it changed.
    UpTo(&'a str),
    /// The same for a name that the file had before, which nobody has at that commit: with no text to
    /// follow back from there, every commit that touched the name is asked for.
    Earlier(&'a str),
}

/// Whether `path`, or a file its text came from in a commit of `range`, has a secret name. `None`
/// when this way cannot tell: a folder, a text of this file that is not on this computer, a name Git
/// does not find when it is asked for it, or too much to pair. Of other files' texts it says nothing:
/// the caller asks for them ([`super::SecretLines::are_all_here`]).
pub fn came_from_secret(repo_root: &Path, range: &str, path: &str) -> Option<bool> {
    let mut followed = BTreeSet::new();
    let mut next = BTreeSet::from([path.to_string()]);
    while !next.is_empty() {
        if next.iter().any(|name| is_secret_name(name)) {
            return Some(true);
        }
        let names: Vec<&str> = next.iter().map(String::as_str).collect();
        let sources = sources_of(repo_root, Span::Range(range), &names).ok()??;
        followed.append(&mut next);
        next = sources.difference(&followed).cloned().collect();
    }
    Some(false)
}

/// The secret names that the text of `path` came from in a commit up to `end`; those found so far
/// where this way cannot tell.
pub(super) fn secret_origins(repo_root: &Path, end: &str, path: &str) -> BTreeSet<String> {
    let mut secret = BTreeSet::new();
    let mut followed = BTreeSet::new();
    let mut next = BTreeSet::from([path.to_string()]);
    let mut span = Span::UpTo(end);
    loop {
        secret.extend(next.extract_if(.., |name| is_secret_name(name)));
        // Asked of no name, Git tells of every file.
        if next.is_empty() {
            return secret;
        }
        let names: Vec<&str> = next.iter().map(String::as_str).collect();
        let Ok(Some(sources)) = sources_of(repo_root, span, &names) else {
            return secret;
        };
        span = Span::Earlier(end);
        followed.append(&mut next);
        next = sources.difference(&followed).cloned().collect();
    }
}

/// The names whose text one of `names` took over in a commit of `span`.
fn sources_of(
    repo_root: &Path,
    span: Span<'_>,
    names: &[&str],
) -> Result<Option<BTreeSet<String>>, String> {
    // In a range every commit is asked: Git leaves out what one side of a merge already held unless
    // told not to.
    let (range, log) = match span {
        Span::Range(range) => {
            let every = ["--full-history", "--sparse"];
            (range, [&LOG_OF_FILES[..], &every, &UNPAIRED].concat())
        }
        Span::UpTo(end) => (end, [&LOG_OF_PAST[..], &UNPAIRED].concat()),
        Span::Earlier(end) => {
            let every = ["--full-history"];
            (end, [&LOG_OF_PAST[..], &every, &UNPAIRED].concat())
        }
    };
    let mut touched = read_changes(repo_root, &log, &[range], names)?;
    touched.retain(|change| !change.files.is_empty());
    let files = || touched.iter().flat_map(|change| &change.files);
    if files().any(|file| !file.names.iter().any(|name| names.contains(&name.as_str()))) {
        return Ok(None);
    }
    // Git composes a name it is given on macOS, and one that is no UTF-8 is not known here: asked
    // for such a file, it says nothing of it.
    let found: BTreeSet<&str> = files()
        .flat_map(|file| &file.names)
        .map(String::as_str)
        .collect();
    let is_found =
        |name: &&str| found.contains(name) && !name.contains(char::REPLACEMENT_CHARACTER);
    let unfound: Vec<&str> = names
        .iter()
        .filter(|name| !is_found(name))
        .copied()
        .collect();
    if !unfound.is_empty() && !are_untouched_files(repo_root, range, &unfound)? {
        return Ok(None);
    }
    let rewritten = maybe_rewritten(repo_root, files().filter(|file| is_edit(file)))?;
    let (paired, edited): (Vec<&Change>, Vec<&Change>) = touched.iter().partition(|change| {
        let mut files = change.files.iter();
        files.any(|file| !is_edit(file) || rewritten.contains(&ids_of(file)))
    });
    if paired.len() > MOST_PAIRED {
        return Ok(None);
    }
    // One large merge takes as long to pair as ten commits, so each has a run of its own. An edited
    // file can only be another one by holding its exact bytes, which costs no look at them.
    let pair = [&LOG_OF_FILES[..], &["--no-walk"], &RENAMES_OVER].concat();
    let same = [&LOG_OF_FILES[..], &["--no-walk"], &TEXTS_GONE].concat();
    let edited = match span {
        Span::Range(_) => edited,
        Span::UpTo(_) | Span::Earlier(_) => Vec::new(),
    };
    let mut runs: Vec<(&[&str], Vec<&str>)> = Vec::new();
    for (args, changes, size) in [(&pair, paired, 1), (&same, edited, COMMITS_PER_RUN)] {
        let hashes: Vec<&str> = changes.iter().map(|change| change.hash.as_str()).collect();
        runs.extend(
            hashes
                .chunks(size)
                .map(|run| (args.as_slice(), run.to_vec())),
        );
    }
    let read = read_together(&runs, |(args, hashes)| {
        let changes = read_changes(repo_root, args, hashes, &[])?;
        let from = changes
            .iter()
            .flat_map(|change| origins(&change.files, names));
        Ok(from.map(str::to_string).collect::<BTreeSet<_>>())
    });
    let read: Result<Vec<_>, String> = read.into_iter().collect();
    Ok(Some(read?.into_iter().flatten().collect()))
}

/// Whether each of `names`, which no commit of `range` changed as far as Git told, stands as a file
/// at the end of `range` under exactly this name. Such a file took no text over in any of them. A
/// name beyond ASCII may be the file's in another spelling, so nothing is said of it.
fn are_untouched_files(repo_root: &Path, range: &str, names: &[&str]) -> Result<bool, String> {
    let Some((_, end)) = range.split_once("..") else {
        return Ok(false);
    };
    for name in names {
        if !name.is_ascii() || is_file_at(repo_root, end, name)? != Some(true) {
            return Ok(false);
        }
    }
    Ok(true)
}

fn is_edit(file: &DiffedFile) -> bool {
    file.code == "M" && file.old_mode != SUBMODULE
}

fn ids_of(file: &DiffedFile) -> (&str, &str) {
    (&file.old_id, &file.new_id)
}

/// Of `edits`, by their two texts, those that Git could read as a new file in place of the old one.
/// It counts equal runs of up to 64 bytes within lines, so whole lines find at least as much change.
fn maybe_rewritten<'a>(
    repo_root: &Path,
    edits: impl Iterator<Item = &'a DiffedFile>,
) -> Result<BTreeSet<(&'a str, &'a str)>, String> {
    let edits: BTreeSet<(&str, &str)> = edits.map(ids_of).collect();
    let edits: Vec<_> = edits.into_iter().collect();
    let runs: Vec<_> = edits.chunks(EDITS_PER_RUN).collect();
    let read = read_together(&runs, |edits| {
        let failed = |error| coded("git-command-failed", error);
        let ids: BTreeSet<&str> = edits.iter().flat_map(|(old, new)| [*old, *new]).collect();
        let asked: Option<Vec<CommitId>> = ids.iter().map(|id| CommitId::new(id)).collect();
        let asked = asked.ok_or_else(|| failed("an id that is none".to_string()))?;
        let texts = hardened_repository(repo_root)
            .blobs_by_id(&asked)
            .map_err(|error| failed(error.to_string()))?;
        let texts: Option<Vec<Vec<u8>>> = texts.into_iter().collect();
        let texts = texts.ok_or_else(|| failed("a text is not here".to_string()))?;
        let texts: HashMap<&str, Vec<u8>> = ids.into_iter().zip(texts).collect();
        let is_rewritten = |(old, new): &(&str, &str)| match (texts.get(old), texts.get(new)) {
            (Some(old), Some(new)) => is_half_new(old, new),
            _ => true,
        };
        Ok(edits
            .iter()
            .copied()
            .filter(is_rewritten)
            .collect::<Vec<_>>())
    });
    let read: Result<Vec<_>, String> = read.into_iter().collect();
    Ok(read?.into_iter().flatten().collect())
}

/// Git's measure of a rewrite: over half of the old text gone, or changes half as long as the
/// longer text.
fn is_half_new(old: &[u8], new: &[u8]) -> bool {
    let mut lines: HashMap<&[u8], isize> = HashMap::new();
    for line in old.split_inclusive(|byte| *byte == b'\n') {
        *lines.entry(line).or_default() += 1;
    }
    for line in new.split_inclusive(|byte| *byte == b'\n') {
        *lines.entry(line).or_default() -= 1;
    }
    let (mut gone, mut added) = (0, 0);
    for (line, count) in lines {
        let bytes = line.len() * count.unsigned_abs();
        if count > 0 {
            gone += bytes;
        } else {
            added += bytes;
        }
    }
    gone * 2 > old.len() || (gone + added) * 2 >= old.len().max(new.len())
}
