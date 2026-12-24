//! The files of a Git diff, and which of them a change gave the text of a file it took away.

use std::collections::BTreeSet;
use std::path::Path;

use super::super::super::runner::run_git;
use super::super::is_inside;
use super::is_secret_name;
use crate::coded_error::coded;

/// Old files times new ones that Git compares for a rename, as the square of this: its own default,
/// given on every run because a repository's config may set another.
const RENAME_LIMIT: usize = 1_000;
const LIMIT_OPTION: &str = "-l1000";
/// Renames, as every read of one change pairs them.
pub(in super::super::super) const RENAMES: [&str; 2] = ["-M", LIMIT_OPTION];
/// Renames over a file that was there before, too: Git reads such a file as deleted and written new.
pub(super) const RENAMES_OVER: [&str; 3] = ["-M", "-B", LIMIT_OPTION];
/// No rename, which costs Git no look at any text.
pub(in super::super::super) const UNPAIRED: [&str; 1] = ["--no-renames"];
/// The files whose old text went from under their name, as cheaply.
pub(super) const TEXTS_GONE: [&str; 2] = ["--no-renames", "--diff-filter=DMT"];
/// The mode of a commit of another repository, which is no text of this one.
pub(super) const SUBMODULE: &str = "160000";

/// One file of a diff: its name, or its old and new name when Git reads a rename.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(in super::super::super) struct DiffedFile {
    /// Git's status letter, with a likeness for a rename and for a file it read as rewritten.
    pub(in super::super::super) code: String,
    pub(super) old_mode: String,
    pub(super) new_mode: String,
    pub(super) old_id: String,
    pub(super) new_id: String,
    pub(in super::super::super) names: Vec<String>,
}

impl DiffedFile {
    /// Whether it lies, or lay before a move, outside the folder.
    pub(in super::super::super) fn is_outside(&self, vault_spec: &str) -> bool {
        !self.names.iter().all(|name| is_inside(name, vault_spec))
    }

    pub(super) fn names_in(&self, vault_spec: &str) -> impl Iterator<Item = &str> {
        self.names
            .iter()
            .map(String::as_str)
            .filter(move |name| is_inside(name, vault_spec))
    }

    pub(super) fn old_name_of(&self, path: &str) -> Option<&str> {
        match self.names.as_slice() {
            [old, new] if new == path => Some(old),
            _ => None,
        }
    }

    /// The name that the old text is no longer under: the file went, was renamed, or holds another
    /// text now, as when a new file took the name of a moved one.
    pub(super) fn name_left(&self) -> Option<&str> {
        let is_gone = self.code.starts_with(['D', 'R', 'M', 'T']) && self.old_mode != SUBMODULE;
        self.names.first().filter(|_| is_gone).map(String::as_str)
    }

    /// The ids of its texts, before and after; another repository's commit is none.
    pub(super) fn texts(&self) -> impl Iterator<Item = &str> {
        let sides = [
            (&self.old_mode, &self.old_id),
            (&self.new_mode, &self.new_id),
        ];
        let is_text = |(mode, id): &(&String, &String)| {
            *mode != SUBMODULE && id.bytes().any(|digit| digit != b'0')
        };
        sides.into_iter().filter(is_text).map(|(_, id)| id.as_str())
    }

    /// Read by Git as the old file gone and a new one written in its place.
    fn is_rewritten(&self) -> bool {
        self.code.len() > 1 && self.code.starts_with('M')
    }
}

/// One commit's files, or a diff's, which has no hash.
#[derive(Debug, Default)]
pub(super) struct Change {
    pub(super) hash: String,
    pub(super) files: Vec<DiffedFile>,
}

/// The changes of `args`, a `diff` or a `log` whose format is `%x00%H`, one for each commit.
pub(super) fn read_changes(
    repo_root: &Path,
    args: &[&str],
    ends: &[&str],
    paths: &[&str],
) -> Result<Vec<Change>, String> {
    let raw = ["--raw", "-z", "--no-abbrev"];
    let run = [args, &raw, ends, &["--"], paths].concat();
    let out = run_git(repo_root, &run)?;
    if out.success {
        Ok(changes_in(&out.stdout))
    } else {
        Err(coded("git-command-failed", out.stderr))
    }
}

/// The names of `files`, read with [`RENAMES_OVER`], that hold the old text of one that left its
/// name ([`DiffedFile::name_left`]), a secret name or one of `also`: a rename of it, the same bytes under any name, and, when Git
/// had too many files to compare, every new text.
pub(super) fn moved_names(files: &[DiffedFile], also: &BTreeSet<String>) -> BTreeSet<String> {
    let is_secret = |name: &str| also.contains(name) || is_secret_name(name);
    let gone: Vec<&DiffedFile> = files
        .iter()
        .filter(|file| file.name_left().is_some_and(is_secret))
        .collect();
    if gone.is_empty() {
        return BTreeSet::new();
    }
    let ids: BTreeSet<&str> = gone.iter().map(|file| file.old_id.as_str()).collect();
    let is_unread = is_past_limit(files);
    let holds_it = files.iter().filter(|file| {
        ids.contains(file.new_id.as_str())
            || file
                .names
                .first()
                .is_some_and(|name| file.names.len() > 1 && is_secret(name))
    });
    let is_new = |file: &&DiffedFile| file.code.starts_with('A') || file.is_rewritten();
    let any_new = files.iter().filter(is_new).filter(|_| is_unread);
    gone.into_iter()
        .chain(holds_it)
        .chain(any_new)
        .flat_map(|file| file.names.clone())
        .collect()
}

/// The names whose text one of `names` took over among `files`: [`moved_names`] read from its end,
/// for every file that left its name and not only for a secret one.
pub(super) fn origins<'a>(files: &'a [DiffedFile], names: &[&str]) -> Vec<&'a str> {
    let gone = || files.iter().filter(|file| file.name_left().is_some());
    let is_unread = is_past_limit(files);
    let taken = files
        .iter()
        .filter(|file| file.names.iter().any(|name| names.contains(&name.as_str())))
        .flat_map(|file| {
            let old_name = file.names.first().filter(|_| file.names.len() > 1);
            let is_new = is_unread && (file.code.starts_with('A') || file.is_rewritten());
            gone()
                .filter(move |gone| is_new || gone.old_id == file.new_id)
                .filter_map(|gone| gone.names.first())
                .chain(old_name)
        });
    taken.map(String::as_str).collect()
}

/// Whether Git had too many files gone and new to compare each with each.
fn is_past_limit(files: &[DiffedFile]) -> bool {
    let unpaired = |letter: char| {
        let is_one = |file: &&DiffedFile| file.code.starts_with(letter) || file.is_rewritten();
        files.iter().filter(is_one).count()
    };
    unpaired('D') * unpaired('A') > RENAME_LIMIT * RENAME_LIMIT
}

/// `--raw -z` output: `:<mode> <mode> <old id> <new id> <status>`, then one name or two, each ended
/// by a NUL. Any other token is the hash that starts a commit; a plain diff has none.
fn changes_in(stdout: &str) -> Vec<Change> {
    let mut changes: Vec<Change> = Vec::new();
    let mut tokens = stdout.split('\0');
    while let Some(token) = tokens.next() {
        let token = token.trim_matches('\n');
        let Some(entry) = token.strip_prefix(':') else {
            if !token.is_empty() {
                changes.push(Change {
                    hash: token.to_string(),
                    files: Vec::new(),
                });
            }
            continue;
        };
        let fields: Vec<&str> = entry.split(' ').collect();
        let &[old_mode, new_mode, old_id, new_id, code] = fields.as_slice() else {
            continue;
        };
        let count = if code.starts_with(['R', 'C']) { 2 } else { 1 };
        let file = DiffedFile {
            code: code.to_string(),
            old_mode: old_mode.to_string(),
            new_mode: new_mode.to_string(),
            old_id: old_id.to_string(),
            new_id: new_id.to_string(),
            names: tokens.by_ref().take(count).map(str::to_string).collect(),
        };
        if changes.is_empty() {
            changes.push(Change::default());
        }
        if let Some(change) = changes.last_mut() {
            change.files.push(file);
        }
    }
    changes
}
