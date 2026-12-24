//! What a watcher batch means for a folder: which files to read again, which left, or that the
//! folder must be listed again.

use std::collections::HashSet;

use confined_files::{
    ConfinedPath, NamesOnDisk, VAULT_BUILD_OUTPUT_FOLDERS, VAULT_CACHE_DIR_TAG,
    VAULT_WALK_MAX_DEPTH, VaultRoot, WalkedKind, ensure_vault_root, vault_walk_lists,
    vault_walk_skips_folder, vault_walk_skips_name,
};

use crate::files::NoteFile;
use crate::named_by::nfc;
use crate::rows::WalkNotice;

/// Paths a watcher says changed, below the folder and `/` separated. What is there now is looked
/// at here: a watcher's word may be old.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct PathBatch {
    pub paths: Vec<String>,
    /// The paths are not the whole story: list the folder again.
    pub rescan: bool,
    /// The notes among the changes the app itself just wrote, by path.
    pub own_writes: Vec<String>,
}

/// A file of the folder as it is now.
pub(crate) enum ChangedFile {
    Note(NoteFile),
    Source {
        relative: String,
        bytes: u64,
        mtime: i64,
    },
    Image(String),
    /// The path, in NFC, no longer names a file the walk lists.
    Gone(String),
}

pub(crate) enum Plan {
    Files(Vec<ChangedFile>),
    /// A folder came, went or changed what it holds in a way its paths do not say.
    ListAgain,
}

/// What the plan asks of the folder as it is held, by NFC path.
pub(crate) trait HeldPaths {
    fn holds(&self, path: &str) -> bool;
    /// Every path held, notes, sources and images.
    fn each_path(&self) -> Box<dyn Iterator<Item = &str> + '_>;
}

/// O(paths · depth) looks at the disk; a path no row has also costs one pass over the held paths.
pub(crate) fn plan(
    root: &VaultRoot,
    held: &dyn HeldPaths,
    notice: &WalkNotice,
    batch: &PathBatch,
) -> Plan {
    // A walk that stopped early lists other files once any file comes or goes.
    if batch.rescan || notice.walk_truncated || notice.pruned_dirs.iter().any(|dir| dir == ".") {
        return Plan::ListAgain;
    }
    let names = NamesOnDisk::of(root);
    let mut files = Vec::new();
    let mut unknown: Vec<String> = Vec::new();
    for relative in &batch.paths {
        if vault_walk_lists(root.path(), relative) == Some(WalkedKind::Source)
            && shares_its_name(root, &names, relative)
        {
            return Plan::ListAgain;
        }
        match judge(root, held, notice, relative) {
            Verdict::File(file) => {
                let path = nfc(relative);
                if !held.holds(&path) {
                    unknown.push(path.into_owned());
                }
                files.push(file);
            }
            Verdict::NotListed => {}
            Verdict::MaybeFolder => unknown.push(nfc(relative).into_owned()),
            Verdict::ListAgain => return Plan::ListAgain,
        }
    }
    if names_a_folder_or_a_spelling(held, &unknown) {
        return Plan::ListAgain;
    }
    Plan::Files(files)
}

/// Whether another file of the folder has the source's name in the other Unicode form, so one path
/// does not say what its row is.
fn shares_its_name(root: &VaultRoot, names: &NamesOnDisk, relative: &str) -> bool {
    let is_there = || {
        let file = root.confined_file(relative.as_ref());
        file.is_some_and(|file| file.exists())
    };
    names
        .find(relative)
        .map_or(true, |spelled| spelled != relative && !is_there())
}

/// Whether a path no row has is a folder of rows (which left with it), or another spelling of one:
/// a file system that folds case answers for both names.
fn names_a_folder_or_a_spelling(held: &dyn HeldPaths, unknown: &[String]) -> bool {
    if unknown.is_empty() {
        return false;
    }
    let folded: HashSet<String> = unknown.iter().map(|path| path.to_lowercase()).collect();
    if folded.len() < unknown.len() {
        return true;
    }
    held.each_path().any(|path| {
        let folded_path = path.to_lowercase();
        folded.contains(&folded_path)
            || folded_path.match_indices('/').any(|(at, _)| {
                folded_path
                    .get(..at)
                    .is_some_and(|dir| folded.contains(dir))
            })
    })
}

enum Verdict {
    File(ChangedFile),
    /// No row can come of it.
    NotListed,
    /// Nothing the walk lists is there, but rows may have been below it.
    MaybeFolder,
    ListAgain,
}

fn judge(root: &VaultRoot, held: &dyn HeldPaths, notice: &WalkNotice, relative: &str) -> Verdict {
    let segments: Vec<&str> = relative.split('/').collect();
    let is_inside = !relative.contains(['\\', '\0'])
        && segments
            .iter()
            .all(|segment| !matches!(*segment, "" | "." | ".."));
    if !is_inside
        || segments
            .iter()
            .any(|segment| vault_walk_skips_name(segment))
    {
        return Verdict::NotListed;
    }
    if segments.last() == Some(&VAULT_CACHE_DIR_TAG) {
        return Verdict::ListAgain;
    }
    if let Some(at) = segments
        .iter()
        .position(|segment| vault_walk_skips_folder(segment))
    {
        return judge_below_skipped(root, notice, relative, &segments, at);
    }
    let is_folder = || ensure_vault_root(&root.path().join(relative)).is_ok();
    let path = nfc(relative);
    match vault_walk_lists(root.path(), relative) {
        Some(kind) => match file_at(root, relative, kind) {
            Some(file) => Verdict::File(file),
            None if held.holds(&path) => Verdict::File(ChangedFile::Gone(path.into_owned())),
            None => Verdict::MaybeFolder,
        },
        None if segments.len() > VAULT_WALK_MAX_DEPTH + 1 || held.holds(&path) || is_folder() => {
            Verdict::ListAgain
        }
        None => Verdict::MaybeFolder,
    }
}

/// The listed file at `relative` now, or `None` when there is none.
fn file_at(root: &VaultRoot, relative: &str, kind: WalkedKind) -> Option<ChangedFile> {
    let file: ConfinedPath = root.confined_file(relative.as_ref())?;
    let stamp = file.stamp().ok()??;
    Some(match kind {
        WalkedKind::Note => ChangedFile::Note(NoteFile {
            path: nfc(relative).into(),
            file,
        }),
        WalkedKind::Source => ChangedFile::Source {
            relative: relative.to_string(),
            bytes: stamp.size(),
            mtime: stamp.modified_whole_milliseconds(),
        },
        WalkedKind::Image => ChangedFile::Image(nfc(relative).into_owned()),
    })
}

/// A change below a folder the walk never enters matters only to the walk notice: whether the
/// folder is there, and whether a build output folder holds a note.
fn judge_below_skipped(
    root: &VaultRoot,
    notice: &WalkNotice,
    relative: &str,
    segments: &[&str],
    at: usize,
) -> Verdict {
    let folder = nfc(&segments.get(..=at).unwrap_or_default().join("/")).into_owned();
    let is_pruned = notice.pruned_dirs.contains(&folder);
    let exists = ensure_vault_root(&root.path().join(&folder)).is_ok();
    let is_note = relative.ends_with(".md");
    let is_build_output = segments
        .get(at)
        .is_some_and(|name| VAULT_BUILD_OUTPUT_FOLDERS.contains(name));
    let may_change_notes = is_note && is_build_output && {
        let is_there = root
            .confined_file(relative.as_ref())
            .and_then(|file| file.stamp().ok().flatten())
            .is_some();
        is_there != notice.skipped_note_dirs.contains(&folder)
    };
    if is_pruned == exists && !may_change_notes {
        Verdict::NotListed
    } else {
        Verdict::ListAgain
    }
}
