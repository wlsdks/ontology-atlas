//! A throwaway repository whose vault is its `map/` folder, and the check run on it.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests start git and plant the files a repository holds"
)]

use std::path::{Path, PathBuf};
use std::process::Command;
use test_git_settings as _;

use confined_files::{DiskSource, ScanRoots, VaultRoot};
use hardened_git::{RepoPath, Repository};
use vault_document::{DocumentCache, LoadedDocument, LoadedVault};
use vault_validation::{
    EvidenceDrift, EvidenceHistory, KeptHistory, MapCheck, MapCode, check_map, evidence_drift,
};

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

    /// The newest `depth` commits of this repository, as `git clone --depth` fetches them.
    #[allow(dead_code, reason = "shared with test files that clone nothing")]
    pub fn shallow_clone(&self, depth: usize) -> Self {
        let scratch = tempfile::tempdir().expect("scratch");
        let folder = std::fs::canonicalize(scratch.path())
            .expect("real")
            .join("clone");
        let from = self.folder.to_string_lossy().into_owned();
        // Windows' own spelling of a real path is no address to git.
        let from = from
            .strip_prefix(r"\\?\")
            .unwrap_or(&from)
            .replace('\\', "/");
        let address = format!("file://{}{from}", if cfg!(windows) { "/" } else { "" });
        let shown = folder.to_string_lossy();
        self.git(
            &[
                "clone",
                "-q",
                "--depth",
                &depth.to_string(),
                &address,
                shown.strip_prefix(r"\\?\").unwrap_or(&shown),
            ],
            "2026-01-01",
        );
        Self {
            _scratch: scratch,
            folder,
        }
    }

    #[allow(
        dead_code,
        reason = "shared with test files that read through a check alone"
    )]
    pub fn folder(&self) -> &Path {
        &self.folder
    }

    pub fn git(&self, args: &[&str], day: &str) {
        let date = format!("{day}T09:00:00+00:00");
        let output = Command::new("git")
            .args(["-c", "user.name=test", "-c", "commit.gpgsign=false"])
            .args(["-c", "user.email=test@example.invalid"])
            .args(["-c", "core.autocrlf=false"])
            .args(args)
            .current_dir(&self.folder)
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

    /// Takes the object `spec` (`HEAD:path`) names away, as a clone that never fetched it.
    #[allow(
        dead_code,
        reason = "shared with test files whose repositories are whole"
    )]
    pub fn lose_object(&self, spec: &str) {
        let output = Command::new("git")
            .args(["rev-parse", spec])
            .current_dir(&self.folder)
            .output()
            .expect("git runs");
        assert!(output.status.success());
        let name = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let (fan, rest) = name.split_at(2);
        let object = self.folder.join(".git/objects").join(fan).join(rest);
        // Renamed, because Windows deletes no read-only file and git makes its objects so.
        std::fs::rename(&object, object.with_extension("lost")).expect("a loose object");
    }

    #[allow(
        dead_code,
        reason = "shared with test files that read through a check alone"
    )]
    pub fn documents(&self) -> Vec<LoadedDocument> {
        self.loaded().0.documents().to_vec()
    }

    fn loaded(&self) -> (LoadedVault, Vec<String>) {
        LoadedVault::load_readable(
            &VaultRoot::open(&self.folder.join("map")).expect("vault"),
            &DocumentCache::new(),
        )
        .expect("loaded")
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

    #[allow(
        dead_code,
        reason = "shared with test files that read through a check alone"
    )]
    pub fn drift(&self, kept: &KeptHistory, repository: &Repository) -> EvidenceDrift {
        let root = ScanRoots::new(self.folder.clone(), self.folder.clone())
            .expect("roots")
            .allow(&self.folder, "repository")
            .expect("allowed");
        evidence_drift(
            &self.documents(),
            Ok(EvidenceHistory {
                repository,
                vault_scope: &RepoPath::new("map").expect("a path"),
                repo_scope: &RepoPath::root(),
                repo_files: &DiskSource::new(&root, 1024 * 1024),
                repo_root: &root,
                kept,
            }),
            "/repository",
        )
    }

    pub fn check(&self) -> MapCheck {
        let (loaded, unreadable) = self.loaded();
        let repository = Repository::at(&self.folder);
        let root = ScanRoots::new(self.folder.clone(), self.folder.clone())
            .expect("roots")
            .allow(&self.folder, "repository")
            .expect("allowed");
        let head = repository.head().expect("head").expect("a commit");
        check_map(
            loaded.documents(),
            &unreadable,
            &EvidenceHistory {
                repository: &repository,
                vault_scope: &RepoPath::new("map").expect("a path"),
                repo_scope: &RepoPath::root(),
                repo_files: &DiskSource::new(&root, 1024 * 1024),
                repo_root: &root,
                kept: &KeptHistory::default(),
            },
            Some(&head),
            &MapCode::default(),
        )
        .expect("checked")
    }
}
