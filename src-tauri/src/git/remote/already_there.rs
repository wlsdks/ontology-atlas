//! Files that are already what the merge would write. Git writes over an ignored one, and nothing is
//! lost by it.

use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

use crate::git::held_files::{HeldFiles, bytes_of};
use crate::git::runner::{NetworkQuestion, ask_with_network, run_git_with_input};

/// A file or link that Git does not hold, where the merge would write another.
pub(super) struct Met<'a> {
    pub(super) name: &'a [u8],
    pub(super) is_link: bool,
    /// What the merge would write, by its id in Git.
    pub(super) id: &'a str,
    pub(super) writes_a_link: bool,
}

/// The names of `met` that are ignored and hold the bytes the merge would write. Not an untracked
/// one, which Git refuses to replace whatever its bytes. One that cannot be compared is left out, so
/// the pull stops for it.
pub(super) fn already_there(
    repo_root: &Path,
    held: &HeldFiles<'_>,
    met: &[Met<'_>],
) -> BTreeSet<Vec<u8>> {
    let is_same_link = |it: &&Met<'_>| {
        let target = fs::read_link(held.path(it.name));
        let written = printed(repo_root, &["blob", it.id]);
        target.is_ok_and(|target| Some(bytes_of(&target.into_os_string())) == written)
    };
    let links = met.iter().filter(|it| it.is_link && it.writes_a_link);
    let mut same: BTreeSet<&[u8]> = links.filter(is_same_link).map(|it| it.name).collect();

    let files = met.iter().filter(|it| !it.is_link && !it.writes_a_link);
    let files: Vec<_> = files.collect();
    let in_git = with_their_id(repo_root, &["hash-object", "--no-filters"], &files);
    same.extend(in_git.iter().map(|it| it.name));
    // Git may write the bytes in another form, with other line ends for example. Those that are
    // stored alike are compared with what it writes.
    let rest: Vec<_> = files
        .into_iter()
        .filter(|it| !same.contains(it.name))
        .collect();
    let stored_alike = with_their_id(repo_root, &["hash-object"], &rest);
    let is_as_written = |it: &&Met<'_>| {
        let Ok(name) = std::str::from_utf8(it.name) else {
            return false;
        };
        let path = format!("--path={name}");
        let written = printed(repo_root, &["--filters", &path, it.id]);
        fs::read(held.path(it.name)).is_ok_and(|there| Some(there) == written)
    };
    let as_written = stored_alike.into_iter().filter(is_as_written);
    same.extend(as_written.map(|it| it.name));

    ignored(repo_root, &same)
}

/// Those of `files` whose bytes `hash`, a `git hash-object`, gives the id the merge writes.
fn with_their_id<'m, 'a>(
    repo_root: &Path,
    hash: &[&str],
    files: &[&'m Met<'a>],
) -> Vec<&'m Met<'a>> {
    if files.is_empty() {
        return Vec::new();
    }
    // One name a line, in quotes, so that a line break or a quote in one is read as part of it.
    let mut names = Vec::new();
    for it in files {
        names.push(b'"');
        for byte in it.name {
            match byte {
                b'\n' => names.extend(b"\\n"),
                b'"' | b'\\' => names.extend([b'\\', *byte]),
                _ => names.push(*byte),
            }
        }
        names.extend(b"\"\n");
    }
    let args = [hash, &["--stdin-paths"]].concat();
    let ids = match run_git_with_input(repo_root, &args, &names) {
        Ok(out) if out.success() => out.stdout_text(),
        _ => return Vec::new(),
    };
    let pairs = files.iter().copied().zip(ids.lines());
    pairs
        .filter(|(it, id)| it.id == *id)
        .map(|(it, _)| it)
        .collect()
}

fn ignored(repo_root: &Path, names: &BTreeSet<&[u8]>) -> BTreeSet<Vec<u8>> {
    if names.is_empty() {
        return BTreeSet::new();
    }
    let asked: Vec<u8> = names
        .iter()
        .flat_map(|name| [name, &b"\0"[..]].concat())
        .collect();
    let out = run_git_with_input(repo_root, &["check-ignore", "-z", "--stdin"], &asked);
    let said = out.ok().filter(hardened_git::GitOutput::success);
    let said = said.map_or_else(Vec::new, |out| out.stdout);
    said.split(|byte| *byte == 0)
        .filter(|name| names.contains(name))
        .map(<[u8]>::to_vec)
        .collect()
}

fn printed(repo_root: &Path, args: &[&str]) -> Option<Vec<u8>> {
    let out = ask_with_network(repo_root, NetworkQuestion::CatFile, args).ok()?;
    out.success().then_some(out.stdout)
}
