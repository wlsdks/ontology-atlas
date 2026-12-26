//! Whether the person's own `git`, run without this crate, only reads in a checkout: an agent asks to run it,
//! and nothing of this crate stands before that run. Answered from the repository's own files, without a
//! start of `git`. What a file says that is not known here to be harmless is not.

use std::fs;
use std::path::{Path, PathBuf};

use crate::direct_read::{is_surely_a_repository, read_index, read_whole};
use crate::repository_files::{INDEX_LIMIT, pointed_path};

const CONFIG_LIMIT: u64 = 256 * 1024;

/// The settings a repository may have, each by its section and its last word, none of which names a program, a
/// file or a folder, or a form to print in that starts one (`log.showSignature`, `format.pretty`).
const HARMLESS: &[(&str, &[&str])] = &[
    ("advice", &[]),
    (
        "branch",
        &[
            "autosetuprebase",
            "description",
            "gh-merge-base",
            "github-pr-owner-number",
            "merge",
            "pushremote",
            "rebase",
            "remote",
            "vscode-merge-base",
        ],
    ),
    ("color", &["branch", "diff", "status", "ui"]),
    ("commit", &["gpgsign"]),
    (
        "core",
        &[
            "abbrev",
            "autocrlf",
            "bare",
            "commentchar",
            "compression",
            "eol",
            "filemode",
            "ignorecase",
            "logallrefupdates",
            "longpaths",
            "precomposeunicode",
            "preloadindex",
            "quotepath",
            "repositoryformatversion",
            "safecrlf",
            "symlinks",
            "untrackedcache",
        ],
    ),
    (
        "diff",
        &["algorithm", "colormoved", "mnemonicprefix", "renames"],
    ),
    ("extensions", &["worktreeconfig"]),
    (
        "fetch",
        &["parallel", "prune", "prunetags", "writecommitgraph"],
    ),
    ("gc", &["auto", "autodetach"]),
    ("index", &["version"]),
    ("init", &["defaultbranch"]),
    ("lfs", &["repositoryformatversion"]),
    ("maintenance", &["auto", "strategy"]),
    ("merge", &["conflictstyle", "ff"]),
    ("pull", &["ff", "rebase"]),
    ("push", &["autosetupremote", "default", "followtags"]),
    ("rebase", &["autosquash", "autostash", "updaterefs"]),
    (
        "remote",
        &[
            "fetch",
            "gh-resolved",
            "prune",
            "push",
            "pushurl",
            "skipdefaultupdate",
            "tagopt",
            "url",
        ],
    ),
    ("rerere", &["autoupdate", "enabled"]),
    ("status", &["branch", "short", "showuntrackedfiles"]),
    ("tag", &["gpgsign", "sort"]),
    ("user", &["email", "name", "signingkey"]),
];

/// Whether `git` finds the repository of `checkout` in that very folder, and no form of it that reads starts a
/// program the repository names, reads another repository, or fetches what is missing here. The person's own
/// settings are theirs: they say the same in every terminal. `git status` and `git diff` still write the times
/// they saw into the index, unless the run is told not to. False says nothing.
pub fn only_reads_here(checkout: &Path) -> bool {
    let Some((git_dir, shared)) = folders_of(checkout) else {
        return false;
    };
    let configs = [shared.join("config"), git_dir.join("config.worktree")];
    let is_plain =
        |config: &PathBuf| read_whole(config, CONFIG_LIMIT).is_some_and(|text| is_harmless(&text));
    let is_absent = |file: PathBuf| {
        fs::symlink_metadata(file).is_err_and(|error| error.kind() == std::io::ErrorKind::NotFound)
    };
    let records_none = || {
        read_whole(&git_dir.join("index"), INDEX_LIMIT).is_some_and(|index| {
            index.is_empty() || read_index(&index).is_some_and(|index| !index.records_a_repository)
        })
    };
    configs.iter().all(is_plain)
        && is_absent(shared.join("objects/info/alternates"))
        && is_absent(shared.join("hooks/post-index-change"))
        && records_none()
}

/// The folder `git` keeps for the checkout, and the one it shares with the others of the repository. Of a
/// worktree the repository has to name the checkout too, or a file would lead to any repository.
fn folders_of(checkout: &Path) -> Option<(PathBuf, PathBuf)> {
    let dot_git = checkout.join(".git");
    let kind = fs::symlink_metadata(&dot_git).ok()?.file_type();
    if kind.is_dir() {
        // Of one that is none `git` goes on to the folder above.
        return is_surely_a_repository(&dot_git).then(|| (dot_git.clone(), dot_git));
    }
    if !kind.is_file() {
        return None;
    }
    let git_dir = pointed_path(&dot_git, "gitdir: ", checkout)?;
    let shared = pointed_path(&git_dir.join("commondir"), "", &git_dir)?;
    let back = pointed_path(&git_dir.join("gitdir"), "", &git_dir)?;
    let real = |path: &Path| fs::canonicalize(path).ok();
    let is_its_own = real(&back)? == real(&dot_git)?
        && real(git_dir.parent()?)? == real(&shared.join("worktrees"))?;
    is_its_own.then_some((git_dir, shared))
}

fn is_harmless(config: &[u8]) -> bool {
    let Ok(text) = str::from_utf8(config) else {
        return false;
    };
    let mut known: Option<&[&str]> = None;
    text.lines().all(|line| {
        let line = line.trim();
        // `git` reads on in the next line after it, so a line would be judged for another.
        if line.ends_with('\\') || line.contains('\0') {
            return false;
        }
        if line.is_empty() || line.starts_with(['#', ';']) {
            return true;
        }
        if let Some(section) = line.strip_prefix('[') {
            known = section_named(section);
            return known.is_some();
        }
        let name = line.split(['=', ' ', '\t']).next().unwrap_or_default();
        let name = name.to_ascii_lowercase();
        known.is_some_and(|known| known.is_empty() || known.contains(&name.as_str()))
    })
}

/// `core]` or `remote "origin"]`, with nothing behind it.
fn section_named(rest: &str) -> Option<&'static [&'static str]> {
    let inner = rest.strip_suffix(']')?;
    let (name, of) = inner.split_once(' ').unwrap_or((inner, "\"\""));
    let of = of.trim().strip_prefix('"')?.strip_suffix('"')?;
    if of.contains(['"', '\\', ']']) {
        return None;
    }
    let name = name.to_ascii_lowercase();
    let mut known = HARMLESS.iter();
    known
        .find(|(section, _)| *section == name)
        .map(|(_, last)| *last)
}

#[cfg(test)]
mod tests;
