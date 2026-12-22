//! The files of a Git diff with their renames, and which of them hold a secret file's text.

use std::collections::BTreeSet;
use std::path::Path;

use super::super::super::runner::run_git;
use super::super::is_inside;
use super::is_secret_name;
use crate::coded_error::coded;

/// Old files times new ones that Git compares for a rename, as the square of this: its own default,
/// given on every run because a repository's config may set another.
const RENAME_LIMIT: usize = 1_000;

/// One file of a diff: its name, or its old and new name when Git reads a rename.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(in super::super::super) struct DiffedFile {
    /// Git's status letter, with a likeness for a rename and for a file it read as rewritten.
    pub(super) code: String,
    pub(super) old_id: String,
    pub(super) new_id: String,
    pub(super) names: Vec<String>,
    pub(super) withheld: bool,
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

    /// The secret name that no longer stands, deleted or renamed.
    pub(super) fn secret_name_left(&self) -> Option<&str> {
        let name = self.names.first()?;
        (self.code.starts_with(['D', 'R']) && is_secret_name(name)).then_some(name)
    }

    /// Read by Git as the old file gone and a new one written in its place.
    fn is_rewritten(&self) -> bool {
        self.code.len() > 1 && self.code.starts_with('M')
    }
}

/// One commit's files, or a diff's.
#[derive(Debug, Default)]
pub(super) struct Change {
    pub(super) files: Vec<DiffedFile>,
}

/// The changes `options` list between or at `ends`, one for each commit. When one leaves a secret
/// name behind, a second read looks for its text in files that were there before, too.
pub(super) fn read_changes(
    repo_root: &Path,
    options: &[&str],
    ends: &[&str],
) -> Result<Vec<Change>, String> {
    let limit = format!("-l{RENAME_LIMIT}");
    let read = |rewritten: &[&str]| -> Result<Vec<Change>, String> {
        let detect = ["--raw", "-z", "--no-abbrev", "-M", &limit];
        let run = [options, &detect, rewritten, ends, &["--"]].concat();
        let out = run_git(repo_root, &run)?;
        if out.success {
            Ok(changes_in(&out.stdout))
        } else {
            Err(coded("git-command-failed", out.stderr))
        }
    };
    let mut changes = read(&[])?;
    let is_deleted = |file: &DiffedFile| file.code == "D" && file.withheld;
    if changes
        .iter()
        .flat_map(|change| &change.files)
        .any(is_deleted)
    {
        for (change, rewritten) in changes.iter_mut().zip(read(&["-B"])?) {
            change.withhold_moved(&rewritten.files);
        }
    }
    Ok(changes)
}

impl Change {
    /// Withholds what holds the text of a secret file this change deletes: the same bytes under any
    /// name, a rename in `rewritten`, and, when Git compared too few files to say, every new text.
    pub(super) fn withhold_moved(&mut self, rewritten: &[DiffedFile]) {
        let deleted: BTreeSet<String> = self
            .files
            .iter()
            .filter(|file| file.withheld && file.code == "D")
            .map(|file| file.old_id.clone())
            .collect();
        if deleted.is_empty() {
            return;
        }
        let mut moved: BTreeSet<&str> = rewritten
            .iter()
            .filter(|file| file.withheld)
            .flat_map(|file| &file.names)
            .map(String::as_str)
            .collect();
        let unpaired = |letter: char| {
            let of_letter =
                move |file: &&DiffedFile| file.code.starts_with(letter) || file.is_rewritten();
            rewritten.iter().filter(of_letter)
        };
        if unpaired('D').count() * unpaired('A').count() > RENAME_LIMIT * RENAME_LIMIT {
            moved.extend(
                unpaired('A')
                    .flat_map(|file| &file.names)
                    .map(String::as_str),
            );
        }
        for file in &mut self.files {
            file.withheld |= deleted.contains(&file.new_id)
                || file.names.iter().any(|name| moved.contains(name.as_str()));
        }
    }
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
                changes.push(Change::default());
            }
            continue;
        };
        let mut fields = entry.split(' ').skip(2).map(str::to_string);
        let (Some(old_id), Some(new_id), Some(code)) =
            (fields.next(), fields.next(), fields.next())
        else {
            continue;
        };
        let count = if code.starts_with(['R', 'C']) { 2 } else { 1 };
        let names: Vec<String> = tokens.by_ref().take(count).map(str::to_string).collect();
        let withheld = names.iter().any(|name| is_secret_name(name));
        if changes.is_empty() {
            changes.push(Change::default());
        }
        if let Some(change) = changes.last_mut() {
            change.files.push(DiffedFile {
                code,
                old_id,
                new_id,
                names,
                withheld,
            });
        }
    }
    changes
}
