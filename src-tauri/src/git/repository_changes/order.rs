//! The order the files are drawn in: what is in conflict, the open folder's documents, the other
//! files folder by folder, and the files at the top of the repository last.

use std::path::Path;

use confined_files::{WalkedKind, vault_walk_lists};

use crate::git::repo::vault_pathspec;
use crate::git::repository_files::{ChangedFile, How};

/// Which changed files are documents of the open folder.
pub(super) struct Documents<'a> {
    vault_dir: &'a Path,
    /// The open folder from the top of the repository, ending in `/`, or empty for the top itself.
    below: String,
}

impl<'a> Documents<'a> {
    pub(super) fn of(repo_root: &Path, vault_dir: &'a Path) -> Self {
        let spec = vault_pathspec(repo_root, vault_dir);
        Self {
            vault_dir,
            below: if spec == "." {
                String::new()
            } else {
                format!("{spec}/")
            },
        }
    }

    /// As the reader of the folder lists them: no hidden name and no build output.
    pub(super) fn holds(&self, path: &str) -> bool {
        path.strip_prefix(&self.below).is_some_and(|relative| {
            vault_walk_lists(self.vault_dir, relative) == Some(WalkedKind::Note)
        })
    }
}

#[derive(PartialEq, Eq, PartialOrd, Ord)]
enum Group {
    Conflict,
    Document,
    InAFolder,
    AtTheTop,
}

/// The group, the folders from the top, and the name.
type Place = (Group, Vec<String>, String);

/// Sorts `files` and says of each whether it is a document of the open folder.
pub(super) fn sort(files: &mut Vec<ChangedFile>, documents: &Documents<'_>) -> Vec<bool> {
    let mut sorted: Vec<(Place, bool, ChangedFile)> = files
        .drain(..)
        .map(|file| {
            let is_document = documents.holds(&file.path);
            let (folder, name) = file.path.rsplit_once('/').unwrap_or(("", &file.path));
            let group = if file.how == How::Conflict {
                Group::Conflict
            } else if is_document {
                Group::Document
            } else if folder.is_empty() {
                Group::AtTheTop
            } else {
                Group::InAFolder
            };
            // Part by part: as one text `src-tauri` stands between `src` and `src/app`.
            let folders = folder.split('/').map(str::to_string).collect();
            let key = (group, folders, name.to_string());
            (key, is_document, file)
        })
        .collect();
    sorted.sort_by(|(a, _, _), (b, _, _)| a.cmp(b));
    let mut are_documents = Vec::with_capacity(sorted.len());
    for (_, is_document, file) in sorted {
        are_documents.push(is_document);
        files.push(file);
    }
    are_documents
}
