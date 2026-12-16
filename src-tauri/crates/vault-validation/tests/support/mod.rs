//! A throwaway repository whose vault is its `map/` folder, and the check run on it.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests start git and plant the files a repository holds"
)]

use std::path::{Path, PathBuf};
use std::process::Command;

use confined_files::{DiskSource, ScanRoots, VaultRoot};
use hardened_git::{RepoPath, Repository};
use vault_document::{DocumentCache, LoadedVault};
use vault_validation::{EvidenceHistory, KeptHistory, MapCheck, check_map};

const NULL_DEVICE: &str = if cfg!(windows) { "NUL" } else { "/dev/null" };

pub struct Mapped {
    _scratch: tempfile::TempDir,
    folder: PathBuf,
}

impl Mapped {
    pub fn new() -> Self {
        let scratch = tempfile::tempdir().expect("scratch");
        let folder = std::fs::canonicalize(scratch.path()).expect("real");
        let mapped = Self {
            _scratch: scratch,
            folder,
        };
        mapped.git(&["init", "-q", "-b", "main"], "2026-01-01");
        mapped
    }

    pub fn git(&self, args: &[&str], day: &str) {
        let date = format!("{day}T09:00:00+00:00");
        let output = Command::new("git")
            .args(["-c", "user.name=test", "-c", "commit.gpgsign=false"])
            .args(["-c", "user.email=test@example.invalid"])
            .args(["-c", "core.autocrlf=false"])
            .args(args)
            .current_dir(&self.folder)
            .env("GIT_CONFIG_GLOBAL", NULL_DEVICE)
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_AUTHOR_DATE", &date)
            .env("GIT_COMMITTER_DATE", &date)
            .output()
            .expect("git runs");
        assert!(
            output.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
    }

    pub fn write(&self, path: &str, text: &str) {
        let file = self.folder.join(path);
        std::fs::create_dir_all(file.parent().expect("a folder")).expect("folder");
        std::fs::write(file, text).expect("file");
    }

    pub fn remove(&self, path: &str) {
        std::fs::remove_file(self.folder.join(path)).expect("removed");
    }

    /// Commits everything in the folder.
    pub fn commit(&self, day: &str) {
        self.git(&["add", "-A"], day);
        self.git(&["commit", "-q", "-m", "change"], day);
    }

    pub fn check(&self) -> MapCheck {
        let vault: &Path = &self.folder.join("map");
        let loaded = LoadedVault::load(
            &VaultRoot::open(vault).expect("vault"),
            &DocumentCache::new(),
        )
        .expect("loaded");
        let repository = Repository::at(&self.folder);
        let root = ScanRoots::new(self.folder.clone(), self.folder.clone())
            .expect("roots")
            .allow(&self.folder, "repository")
            .expect("allowed");
        let head = repository.head().expect("head").expect("a commit");
        check_map(
            loaded.documents(),
            &EvidenceHistory {
                repository: &repository,
                vault_scope: &RepoPath::new("map").expect("a path"),
                repo_scope: &RepoPath::root(),
                repo_files: &DiskSource::new(&root, 1024 * 1024),
                repo_root: &root,
                kept: &KeptHistory::default(),
            },
            Some(&head),
        )
        .expect("checked")
    }
}
