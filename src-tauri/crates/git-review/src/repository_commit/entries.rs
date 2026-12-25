//! The entries of an index and of a commit, as Git prints them and reads them back.

use std::collections::BTreeMap;
use std::path::Path;

use act_door::Turn;

use super::{locked_file, while_locked};
use crate::repository_files::{printed, printed_by_write};
use atlas_contract::coded_error::coded;
use shown_changes::held_files::readable;

/// What stands under a name, each part as Git spells it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Entry {
    mode: String,
    id: String,
    /// `0`, or a side of a conflict.
    stage: String,
}

impl Entry {
    fn settled(mode: &str, id: &str) -> Self {
        Self {
            mode: mode.to_string(),
            id: id.to_string(),
            stage: "0".to_string(),
        }
    }

    /// Nothing, where object names have `id_length` letters.
    pub(super) fn nothing(id_length: usize) -> Self {
        Self::settled("000000", &"0".repeat(id_length))
    }

    fn is_nothing(&self) -> bool {
        self.mode == "000000"
    }

    /// Whether it holds no text, as `git add -N` leaves a name.
    pub(super) fn is_empty(&self) -> bool {
        const EMPTY: [&str; 2] = [
            "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391",
            "473a0f4c3be8a93681a267e3b1e9a7dcda1185436fe141f7749120a303721813",
        ];
        EMPTY.contains(&self.id.as_str())
    }

    pub(super) fn id_length(&self) -> usize {
        self.id.len()
    }

    /// The line that puts it under `path` in [`put_in_the_index`], or takes the name out.
    pub(super) fn line(&self, path: &str) -> Vec<u8> {
        let Self { mode, id, stage } = self;
        format!("{mode} {id} {stage}\t{path}\0").into_bytes()
    }
}

/// Every name of the person's index; one in conflict has an entry for each side.
pub(super) type Index = BTreeMap<String, Vec<Entry>>;

/// Lists what [`read`] reads.
pub(super) const LIST: [&str; 4] = ["ls-files", "--stage", "-z", "--full-name"];

pub(super) fn index(repo_root: &Path) -> Result<Index, String> {
    read(&printed(repo_root, &LIST, b"")?)
}

pub(super) fn read(answer: &[u8]) -> Result<Index, String> {
    let mut index = Index::new();
    for line in answer.split(|byte| *byte == 0).filter(|it| !it.is_empty()) {
        let line = readable(line);
        let read = line.split_once('\t').and_then(|(entry, path)| {
            let mut parts = entry.split(' ').map(str::to_string);
            let (mode, id, stage) = (parts.next()?, parts.next()?, parts.next()?);
            Some((path.to_string(), Entry { mode, id, stage }))
        });
        let (path, entry) = read.ok_or_else(|| coded("git-command-failed", "ls-files"))?;
        index.entry(path).or_default().push(entry);
    }
    Ok(index)
}

/// Writes `lines` into the person's index, and tries again for a moment while another Git has it.
/// Entries it does not name keep every mark.
pub(super) fn put_in_the_index(turn: &Turn, repo_root: &Path, lines: &[u8]) -> Result<(), String> {
    let put = ["update-index", "-z", "--index-info"];
    while_locked(
        || printed_by_write(turn, repo_root, &put, lines).map(|_| ()),
        |put| put.as_ref().is_err_and(|said| locked_file(said).is_some()),
    )
}

/// How one name differs between two sides.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Change {
    pub(super) path: String,
    pub(super) old: Entry,
}

impl Change {
    /// Whether the old side is what `index` has under the name.
    pub(super) fn starts_from(&self, index: &Index) -> bool {
        match index.get(&self.path).map(Vec::as_slice) {
            None => self.old.is_nothing(),
            Some([entry]) => *entry == self.old,
            Some(_) => false,
        }
    }
}

const RAW: [&str; 5] = [
    "--raw",
    "-z",
    "--no-renames",
    "--no-abbrev",
    "--ignore-submodules=none",
];

/// The arguments that compare the index in use with `commit`, whose side is the old one.
pub(super) fn index_against(commit: &str) -> Vec<&str> {
    [&["diff", "--cached"], &RAW[..], &[commit, "--"]].concat()
}

/// What `commit` changed since the commit `before`, or all it holds when that is `None`.
pub(super) fn held_by(
    repo_root: &Path,
    before: Option<&str>,
    commit: &str,
) -> Result<Vec<Change>, String> {
    let sides = before.map_or_else(
        || vec!["--root", "--no-commit-id", commit],
        |before| vec![before, commit],
    );
    let args = [&["diff-tree", "-r"], &RAW[..], &sides].concat();
    changes(&printed(repo_root, &args, b"")?)
}

/// The changes in an answer of `--raw -z --no-renames`: `:mode mode id id status`, then the name.
pub(super) fn changes(answer: &[u8]) -> Result<Vec<Change>, String> {
    let mut fields = answer.split(|byte| *byte == 0).map(readable);
    let mut found = Vec::new();
    while let Some(field) = fields.next().filter(|field| !field.is_empty()) {
        let mut parts = field.trim_start_matches(':').split(' ');
        let (mode, id) = (parts.next(), parts.nth(1));
        let (Some(mode), Some(id), Some(path)) = (mode, id, fields.next()) else {
            return Err(coded("git-command-failed", "diff --raw"));
        };
        found.push(Change {
            path,
            old: Entry::settled(mode, id),
        });
    }
    Ok(found)
}
