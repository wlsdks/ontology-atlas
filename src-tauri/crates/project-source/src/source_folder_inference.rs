//! The folder a call without `rootPath` binds: the git repository around the vault, else the
//! nearest folder above it that holds a project manifest. Never the home folder or one that holds
//! it, a binding too wide to measure anything and more likely an accident. It only proposes: a
//! person or `confirm` writes the binding.

use std::path::{Path, PathBuf};

use confined_files::{ProbeFolder, is_same_folder};

use crate::git_state::find_git_root;

/// Folder levels walked up from the vault before giving up.
const MAX_ANCESTOR_DEPTH: usize = 12;

/// Files that make a folder a plausible project root without Git.
const MANIFEST_FILES: [&str; 13] = [
    "Cargo.toml",
    "CMakeLists.txt",
    "Gemfile",
    "Package.swift",
    "build.gradle",
    "build.gradle.kts",
    "composer.json",
    "go.mod",
    "mix.exs",
    "package.json",
    "pnpm-workspace.yaml",
    "pom.xml",
    "pyproject.toml",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InferenceMarker {
    EnclosingGitRepository,
    AncestorProjectManifest,
}

impl InferenceMarker {
    /// The word a connect answer prints as `inferredFrom`.
    pub fn word(self) -> &'static str {
        match self {
            Self::EnclosingGitRepository => "enclosing_git_repository",
            Self::AncestorProjectManifest => "ancestor_project_manifest",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InferredFolder {
    pub root: PathBuf,
    pub marker: InferenceMarker,
}

fn real_folder(path: &Path) -> Option<PathBuf> {
    ProbeFolder::open(path)
        .ok()
        .map(|folder| folder.path().to_path_buf())
}

/// Every folder this process may call the person's home, links resolved: what the environment names
/// and, where it names none, the account's record (`std::env::home_dir`), since a host may start a
/// server with an environment of its own.
fn home_folders() -> Vec<PathBuf> {
    ["HOME", "USERPROFILE"]
        .into_iter()
        .filter_map(std::env::var_os)
        .map(PathBuf::from)
        .chain(std::env::home_dir())
        .filter(|home| !home.as_os_str().is_empty())
        .filter_map(|home| real_folder(&home))
        .collect()
}

/// Whether `path` is the filesystem root, a home folder or a folder that holds one.
fn too_wide(path: &Path, homes: &[PathBuf]) -> bool {
    path.parent().is_none()
        || homes
            .iter()
            .flat_map(|home| home.ancestors())
            .any(|above| is_same_folder(above, path))
}

/// Whether `folder` is too wide to stand for code that nobody named: the filesystem root, the home
/// folder or one that holds it, by where the path leads. One that cannot be opened counts too.
pub fn is_too_wide_to_infer(folder: &Path) -> bool {
    real_folder(folder).is_none_or(|real| too_wide(&real, &home_folders()))
}

fn holds_manifest(folder: &Path) -> bool {
    ProbeFolder::open(folder)
        .is_ok_and(|open| MANIFEST_FILES.iter().any(|name| open.has_file(name)))
}

/// The proposal for `vault`; `None` when no enclosing code folder exists.
pub fn infer_source_folder(vault: &Path) -> Option<InferredFolder> {
    let vault = real_folder(vault)?;
    let homes = home_folders();
    let allowed = |path: &Path| !too_wide(path, &homes) && vault.starts_with(path);
    if let Some(root) = find_git_root(&vault).and_then(|found| real_folder(&found))
        && allowed(&root)
    {
        return Some(InferredFolder {
            root,
            marker: InferenceMarker::EnclosingGitRepository,
        });
    }
    let mut cursor = vault.clone();
    for _ in 0..=MAX_ANCESTOR_DEPTH {
        if holds_manifest(&cursor) && allowed(&cursor) {
            return Some(InferredFolder {
                root: cursor,
                marker: InferenceMarker::AncestorProjectManifest,
            });
        }
        cursor = cursor.parent()?.to_path_buf();
    }
    None
}

#[cfg(test)]
#[expect(
    clippy::disallowed_methods,
    reason = "a test builds its folders with the standard library"
)]
mod tests {
    use super::*;

    #[test]
    fn the_filesystem_root_and_a_folder_that_is_gone_are_too_wide_and_a_plain_one_is_not() {
        let top = tempfile::tempdir().expect("folder");
        let filesystem_root = top.path().ancestors().last().expect("a root");
        assert!(is_too_wide_to_infer(filesystem_root));
        assert!(is_too_wide_to_infer(&top.path().join("gone")));
        assert!(!is_too_wide_to_infer(top.path()));
    }

    #[test]
    fn a_home_folder_and_a_folder_that_holds_one_are_too_wide_and_a_project_in_it_is_not() {
        let homes = [PathBuf::from("/people/dana"), PathBuf::from("/people/kim")];
        for wide in ["/", "/people", "/people/dana", "/people/kim"] {
            assert!(too_wide(Path::new(wide), &homes), "{wide}");
        }
        for project in ["/people/dana/shop", "/people/dan", "/srv/shop"] {
            assert!(!too_wide(Path::new(project), &homes), "{project}");
        }
    }

    #[test]
    fn the_nearest_folder_with_a_manifest_above_the_vault_is_proposed() {
        let top = tempfile::tempdir().expect("folder");
        let code = top.path().join("code");
        let vault = code.join("docs/vault");
        std::fs::create_dir_all(&vault).expect("vault");
        std::fs::write(code.join("go.mod"), "module x\n").expect("manifest");
        let proposed = infer_source_folder(&vault).expect("proposed");
        assert_eq!(proposed.marker, InferenceMarker::AncestorProjectManifest);
        assert_eq!(proposed.root, real_folder(&code).expect("real"));
    }

    #[test]
    fn a_vault_with_no_manifest_or_repository_above_it_gets_no_proposal() {
        let top = tempfile::tempdir().expect("folder");
        let vault = top.path().join("vault");
        std::fs::create_dir_all(&vault).expect("vault");
        assert_eq!(infer_source_folder(&vault).map(|found| found.marker), None);
    }
}
