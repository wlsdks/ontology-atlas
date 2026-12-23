//! The code folders of a held folder, kept to place a file an agent names: the repository around it
//! and those connected for its projects, each with its worktrees. A worktree an agent makes while the
//! folder is open is found by the time Git's records of them changed, one look per repository.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use std::time::SystemTime;

use folder_answers::evidence::{CodeFolders, SourceChoice};

use crate::git::code_sources::CodeSources;
use crate::git::evidence::folder_history::repository_around;
use crate::work_status::{modified, worktree_folders, worktree_records};

pub(super) struct HeldCodeFolders {
    choice: SourceChoice,
    known: Mutex<Known>,
}

struct Known {
    repositories: Vec<Repository>,
    /// A worktree stays after it is removed: what an agent did there keeps its place.
    folders: CodeFolders,
}

/// One code folder, by its place in [`CodeSources`].
struct Repository {
    source: usize,
    root: PathBuf,
    /// Git's records of its worktrees; `None` for a folder that is no repository.
    records: Option<PathBuf>,
    read_at: Option<SystemTime>,
}

impl HeldCodeFolders {
    /// Without a repository around it, the folder `root` is its own code folder.
    pub(super) fn of(root: &Path) -> Self {
        let around = repository_around(root).unwrap_or_else(|_| root.to_path_buf());
        let code = CodeSources::of(root, &around);
        let mut folders = CodeFolders::default();
        let mut repositories = Vec::new();
        for (source, folder) in code.sources.iter().enumerate() {
            folders.add(&folder.root, source);
            let root = PathBuf::from(&folder.root);
            let records = worktree_records(&root);
            let read_at = records.as_deref().and_then(modified);
            add_worktrees(&mut folders, &root, source);
            repositories.push(Repository {
                source,
                root,
                records,
                read_at,
            });
        }
        folders.set_ontology(&root.to_string_lossy());
        Self {
            choice: code.choice,
            known: Mutex::new(Known {
                repositories,
                folders,
            }),
        }
    }

    pub(super) fn choice(&self) -> &SourceChoice {
        &self.choice
    }

    /// What `ask` answers from the folders as they are now.
    pub(super) fn with_current<T>(&self, ask: impl FnOnce(&CodeFolders) -> T) -> T {
        let mut known = self.known.lock().unwrap_or_else(PoisonError::into_inner);
        let Known {
            repositories,
            folders,
        } = &mut *known;
        for repository in repositories {
            let changed_at = repository.records.as_deref().and_then(modified);
            if changed_at != repository.read_at {
                repository.read_at = changed_at;
                add_worktrees(folders, &repository.root, repository.source);
            }
        }
        ask(folders)
    }
}

fn add_worktrees(folders: &mut CodeFolders, root: &Path, source: usize) {
    for (folder, _) in worktree_folders(root) {
        folders.add(&folder.to_string_lossy(), source);
    }
}
