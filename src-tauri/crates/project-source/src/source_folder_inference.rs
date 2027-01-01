//! The folder a call without `rootPath` binds: the git repository around the vault, else the
//! nearest folder above it that holds a project manifest. Never the home folder or one that holds
//! it, a binding too wide to measure anything and more likely an accident. It only proposes: a
//! person or `confirm` writes the binding.

use std::path::{Path, PathBuf};

use confined_files::{ProbeFolder, is_same_folder, recorded_home_folder};

use crate::git_state::{NoRepository, repository_around};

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
/// and what the account records, since a host may start a server with an environment of its own.
fn home_folders() -> Vec<PathBuf> {
    ["HOME", "USERPROFILE"]
        .into_iter()
        .filter_map(std::env::var_os)
        .map(PathBuf::from)
        .chain(recorded_home_folder())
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

/// Whether `folder` leads to the filesystem root or to a home folder itself. One that cannot be
/// opened counts too.
pub fn is_root_or_home(folder: &Path) -> bool {
    real_folder(folder).is_none_or(|real| {
        real.parent().is_none()
            || home_folders()
                .iter()
                .any(|home| is_same_folder(home, &real))
    })
}

/// Whether `folder` is too wide to stand for code that nobody named: the filesystem root, the home
/// folder or one that holds it, by where the path leads. One that cannot be opened counts too.
pub fn is_too_wide_to_infer(folder: &Path) -> bool {
    real_folder(folder).is_none_or(|real| too_wide(&real, &home_folders()))
}

/// The repository around `folder` that may stand for the code though nobody named it. Git answers
/// with a home folder kept in Git from any folder below it, and that one never does.
pub fn repository_to_infer(folder: &Path) -> Result<PathBuf, NoRepository> {
    let top = repository_around(folder)?;
    if is_too_wide_to_infer(&top) {
        return Err(NoRepository::HoldsHome);
    }
    Ok(top)
}

fn holds_manifest(folder: &Path) -> bool {
    ProbeFolder::open(folder)
        .is_ok_and(|open| MANIFEST_FILES.iter().any(|name| open.has_file(name)))
}

/// The proposal for `vault`; `None` when no enclosing code folder exists.
pub fn infer_source_folder(vault: &Path) -> Option<InferredFolder> {
    let vault = real_folder(vault)?;
    if let Ok(root) = repository_to_infer(&vault) {
        return Some(InferredFolder {
            root,
            marker: InferenceMarker::EnclosingGitRepository,
        });
    }
    let homes = home_folders();
    let mut cursor = vault;
    for _ in 0..=MAX_ANCESTOR_DEPTH {
        if holds_manifest(&cursor) && !too_wide(&cursor, &homes) {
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
    clippy::disallowed_types,
    reason = "a test builds its folders and starts its programs with the standard library"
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

    /// A host may start the server with a `HOME` of its own. The environment belongs to the whole
    /// process, so the question is asked in a second run of this test.
    #[test]
    fn the_accounts_own_home_folder_is_too_wide_though_the_environment_names_another() {
        const ASKED: &str = "ATLAS_TEST_RECORDED_HOME";
        if let Some(home) = std::env::var_os(ASKED) {
            assert!(is_too_wide_to_infer(Path::new(&home)));
            return;
        }
        let home = recorded_home_folder().expect("this account has a home folder");
        let elsewhere = tempfile::tempdir().expect("folder");
        let answer = std::process::Command::new(std::env::current_exe().expect("this program"))
            .args(["--exact", "source_folder_inference::tests::the_accounts_own_home_folder_is_too_wide_though_the_environment_names_another"])
            .env("HOME", elsewhere.path())
            .env("USERPROFILE", elsewhere.path())
            .env(ASKED, &home)
            .output()
            .expect("the second run");
        let said = String::from_utf8_lossy(&answer.stdout);
        assert!(answer.status.success(), "{said}");
        assert!(said.contains("1 passed"), "{said}");
    }

    /// The settings of a repository name no folder outside it, though Git repeats what they name.
    #[test]
    fn a_folder_that_the_repositorys_own_settings_name_is_not_proposed() {
        let top = tempfile::tempdir().expect("folder");
        let vault = top.path().join("vault");
        let beside = top.path().join("beside");
        std::fs::create_dir_all(&vault).expect("vault");
        std::fs::create_dir_all(&beside).expect("beside");
        let git = |arguments: &[&str]| {
            let status = std::process::Command::new("git")
                .args(arguments)
                .current_dir(&vault)
                .status();
            assert!(status.expect("git runs").success(), "{arguments:?}");
        };
        git(&["init", "-q"]);
        let real = real_folder(&vault).expect("real");
        assert_eq!(repository_to_infer(&vault), Ok(real));
        git(&["config", "core.worktree", &beside.to_string_lossy()]);
        let refused = Err(NoRepository::NamesAnotherFolder);
        assert_eq!(repository_to_infer(&vault), refused);
        assert_eq!(infer_source_folder(&vault), None);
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
