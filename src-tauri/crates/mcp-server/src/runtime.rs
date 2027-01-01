//! What the process knows before it reads a request: which tools it exposes, and the vault it was
//! opened for: the three modes and the vault root, named as the JavaScript server named them.

use crate::error::ToolError;
use crate::write_receipts::FILE_VARIABLE;
use std::path::PathBuf;

use confined_files::ScanRoots;
use confined_files::confined_root::{VaultRootError, ensure_vault_root, resolve_path};
use project_source::{NoRepository, is_too_wide_to_infer, repository_to_infer};

use answer_format::whitespace::trim;

/// Which tools `tools/list` shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolProfile {
    Full,
    /// Only the tools a first build of a vault needs.
    Construction,
}

/// The three switches that change what the server answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Modes {
    /// Write tools leave `tools/list` and are refused when called from a cached list.
    pub read_only: bool,
    pub profile: ToolProfile,
    /// Every write asks a person first (`elicitation/create`); off unless the launcher asks.
    pub write_consent: bool,
}

#[cfg(test)]
impl Modes {
    pub const FULL: Self = Self {
        read_only: false,
        profile: ToolProfile::Full,
        write_consent: false,
    };
}

/// Why the process cannot start. The text is what it prints before it exits with status 1.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StartupError {
    InvalidProfile(String),
    VaultRoot {
        reason: VaultRootError,
        root: PathBuf,
    },
}

impl StartupError {
    /// The stderr lines, each without its newline.
    pub fn lines(&self) -> Vec<String> {
        match self {
            Self::InvalidProfile(value) => {
                let quoted = answer_format::json::quote(value);
                vec![format!(
                    "Error: Invalid OATLAS_TOOL_PROFILE {quoted}; use full or construction, or unset it, then restart the server."
                )]
            }
            Self::VaultRoot { reason, root } => vec![
                format!("[ontology-atlas-mcp] vault root validation failed: {reason}"),
                format!(
                    "[ontology-atlas-mcp] Point the OATLAS_VAULT environment variable at a markdown vault directory. (currently: {})",
                    root.display()
                ),
            ],
        }
    }
}

/// The same vocabulary for both switches, so they read alike.
fn is_on(value: Option<&str>) -> bool {
    value.is_some_and(|text| {
        matches!(
            trim(text).to_lowercase().as_str(),
            "1" | "true" | "yes" | "on"
        )
    })
}

impl Modes {
    /// Reads the modes from `lookup`, a view of the environment.
    pub fn from_lookup(lookup: impl Fn(&str) -> Option<String>) -> Result<Self, StartupError> {
        let profile = match lookup("OATLAS_TOOL_PROFILE").as_deref() {
            None | Some("full") => ToolProfile::Full,
            Some("construction") => ToolProfile::Construction,
            Some(other) => return Err(StartupError::InvalidProfile(other.to_string())),
        };
        Ok(Self {
            read_only: is_on(lookup("OATLAS_READ_ONLY").as_deref()),
            profile,
            write_consent: is_on(lookup("OATLAS_WRITE_CONSENT").as_deref()),
        })
    }
}

/// What a resolution says when the root is the folder the server was started in.
const START_FOLDER: &str = "process.cwd";
/// What `repo_resolution` says when the start found no repository: `repo_root` is then the vault.
const NO_REPOSITORY: &str = "none";

/// Everything the process resolves once, at start.
#[derive(Debug, Clone)]
pub struct Config {
    pub modes: Modes,
    pub vault_root: PathBuf,
    /// The code repository the vault belongs to, which `connection_info` reports. Every tool that
    /// takes a folder may read below it, so it is never wider than what was named or what Git
    /// calls a repository: without either it is the vault, or the folder in it the server
    /// started in.
    pub repo_root: PathBuf,
    /// The folder the server was started in, where an agent usually works, or the one named instead of it.
    pub start_folder: PathBuf,
    /// How each root was found: the variable that named it (the vault's may be `OATLAS_REPO_ROOT`), `git.rev-parse`, `process.cwd`, or
    /// `none` for a repository nothing pointed at.
    pub vault_resolution: &'static str,
    pub repo_resolution: &'static str,
    /// Nobody named a folder and the server was started in the disk root, the home folder or one that
    /// holds it: it answers the handshake and [`Config::refuse_unnamed_wide_vault`] stops every read.
    pub is_unnamed_wide_vault: bool,
    /// Why no repository is known; `None` when one is, named or found by Git.
    pub no_repository: Option<NoRepository>,
    /// Whether the code at `repo_root` is the code this vault describes: the launcher named the
    /// root, or the vault is inside that repository. A repository found only from the folder the
    /// server was started in is reported but never measured: the user never pointed at its files.
    pub repo_grounded: bool,
    /// Where each write tool leaves its receipts ([`crate::write_receipts`]).
    pub receipts: Option<PathBuf>,
}

/// An environment variable that is set to something: an empty one counts as unset, as it does for
/// the launcher that exports it blank.
fn set_variable(lookup: &impl Fn(&str) -> Option<String>, name: &str) -> Option<PathBuf> {
    lookup(name)
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
}

/// Whether the start folder may stand for the code: only in the vault, by the rule a scan is held
/// to, where it widens nothing, and not when the vault is itself the home folder or holds it.
fn start_folder_counts(vault: &std::path::Path, folder: &std::path::Path) -> bool {
    let in_vault = ScanRoots::new(vault.to_path_buf(), vault.to_path_buf())
        .is_ok_and(|roots| roots.allow(folder, "cwd").is_ok());
    in_vault && !is_too_wide_to_infer(vault)
}

impl Config {
    /// Reads the modes and the vault root from `lookup`, resolving a relative root against `cwd`,
    /// and checks that the root is a folder. The tool profile is checked first, as the JavaScript
    /// server fails on it before it looks at the vault.
    pub fn from_lookup(
        lookup: impl Fn(&str) -> Option<String>,
        cwd: &std::path::Path,
    ) -> Result<Self, StartupError> {
        let modes = Modes::from_lookup(&lookup)?;
        let named_vault = set_variable(&lookup, "OATLAS_VAULT");
        let named_repository = set_variable(&lookup, "OATLAS_REPO_ROOT");
        // A start folder too wide for anybody to have meant it gives way to the one other folder that the
        // launcher named.
        let gives_way = named_vault.is_none() && is_too_wide_to_infer(&resolve_path(cwd, cwd));
        let named_instead = named_repository.as_ref().filter(|_| gives_way);
        let named_instead = named_instead
            .map(|named| resolve_path(cwd, named))
            .filter(|named| ensure_vault_root(named).is_ok());
        let is_unnamed_wide_vault = gives_way && named_instead.is_none();
        let start_folder = named_instead.clone().unwrap_or_else(|| cwd.to_path_buf());
        let (vault_root, vault_resolution) = match (&named_vault, named_instead) {
            (Some(value), _) => (resolve_path(cwd, value), "OATLAS_VAULT"),
            (None, Some(named)) => (named, "OATLAS_REPO_ROOT"),
            (None, None) => (resolve_path(cwd, cwd), START_FOLDER),
        };
        ensure_vault_root(&vault_root).map_err(|reason| StartupError::VaultRoot {
            reason,
            root: vault_root.clone(),
        })?;
        // The repository root is the one the launcher named, else the repository the vault is in,
        // else the one the server was started in (an agent opened in its project, with the vault
        // elsewhere). It is found once, here, and never again. Only the first two are grounded.
        // The start folder itself is no evidence of a repository, since a host may start the server
        // anywhere.
        let mut no_repository = None;
        let (repo_root, repo_resolution, repo_grounded) = match named_repository {
            Some(named) => (named, "OATLAS_REPO_ROOT", true),
            None => match repository_to_infer(&vault_root) {
                Ok(found) => (found, "git.rev-parse", true),
                Err(around_vault) => match repository_to_infer(cwd) {
                    Ok(found) => (found, "git.rev-parse", false),
                    Err(around_start) => {
                        no_repository = Some(match around_vault {
                            NoRepository::NotInOne => around_start,
                            told => told,
                        });
                        if start_folder_counts(&vault_root, cwd) {
                            (cwd.to_path_buf(), START_FOLDER, false)
                        } else {
                            (vault_root.clone(), NO_REPOSITORY, false)
                        }
                    }
                },
            },
        };
        Ok(Self {
            no_repository,
            is_unnamed_wide_vault,
            modes,
            repo_root: resolve_path(cwd, &repo_root),
            start_folder,
            vault_root,
            vault_resolution,
            repo_resolution,
            repo_grounded,
            receipts: set_variable(&lookup, FILE_VARIABLE),
        })
    }

    /// A configuration for the vault folder alone: the vault is also the repository root, and the
    /// environment is not read.
    #[cfg(test)]
    pub fn at_vault(modes: Modes, vault_root: PathBuf) -> Self {
        Self {
            modes,
            repo_root: vault_root.clone(),
            start_folder: vault_root.clone(),
            vault_root,
            vault_resolution: "OATLAS_VAULT",
            repo_resolution: "OATLAS_REPO_ROOT",
            no_repository: None,
            is_unnamed_wide_vault: false,
            repo_grounded: true,
            receipts: None,
        }
    }

    /// Refuses when the vault is the whole disk or holds the home folder and nobody asked for that.
    pub fn refuse_unnamed_wide_vault(&self) -> Result<(), ToolError> {
        if !self.is_unnamed_wide_vault {
            return Ok(());
        }
        Err(ToolError::failed(format!(
            "No folder was read: nobody named a vault, and this server was started in {}, which is the whole disk, the home folder or a folder that holds it. In the server's registration set OATLAS_VAULT to the absolute path of the Markdown folder to read, then restart the server.",
            self.vault_root.display()
        )))
    }

    /// Whether a scan that names no folder has one to read. Without it `repo_root` is the vault: a
    /// tool that needs the code must say so instead of scanning the vault for it.
    pub fn has_default_scan_root(&self) -> bool {
        self.repo_resolution != NO_REPOSITORY
    }

    /// The repository `absorb_document` judges a file against: its hidden folders are allowed only
    /// where the program was pointed at the repository, never in a folder it merely started in.
    pub fn absorb_repository(&self) -> confined_files::AbsorbRepository<'_> {
        if self.repo_grounded {
            confined_files::AbsorbRepository::Grounded(&self.repo_root)
        } else {
            confined_files::AbsorbRepository::Guessed(&self.repo_root)
        }
    }

    pub fn from_environment() -> Result<Self, StartupError> {
        let cwd = std::env::current_dir().unwrap_or_default();
        Self::from_lookup(|name| std::env::var(name).ok(), &cwd)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn modes(pairs: &[(&str, &str)]) -> Result<Modes, StartupError> {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        Modes::from_lookup(|name| map.get(name).cloned())
    }

    #[test]
    fn the_switches_accept_the_words_the_javascript_server_accepts() {
        for on in ["1", "true", "TRUE", " yes ", "On", "\u{a0}on\u{a0}"] {
            assert!(
                modes(&[("OATLAS_READ_ONLY", on)]).expect("valid").read_only,
                "{on:?}"
            );
            assert!(
                modes(&[("OATLAS_WRITE_CONSENT", on)])
                    .expect("valid")
                    .write_consent,
                "{on:?}"
            );
        }
        for off in ["", "0", "false", "no", "off", "2", "enabled"] {
            assert!(
                !modes(&[("OATLAS_READ_ONLY", off)])
                    .expect("valid")
                    .read_only,
                "{off:?}"
            );
        }
    }

    #[test]
    fn an_unknown_profile_stops_the_start_and_an_empty_one_is_unknown() {
        assert_eq!(
            modes(&[("OATLAS_TOOL_PROFILE", "construction")])
                .expect("valid")
                .profile,
            ToolProfile::Construction
        );
        assert_eq!(
            modes(&[("OATLAS_TOOL_PROFILE", "full")])
                .expect("valid")
                .profile,
            ToolProfile::Full
        );
        for bad in ["bogus", "", "Full"] {
            assert_eq!(
                modes(&[("OATLAS_TOOL_PROFILE", bad)]),
                Err(StartupError::InvalidProfile(bad.to_string()))
            );
        }
        assert_eq!(
            StartupError::InvalidProfile("a\"b".to_string()).lines(),
            [
                "Error: Invalid OATLAS_TOOL_PROFILE \"a\\\"b\"; use full or construction, or unset it, then restart the server."
            ]
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_missing_vault_prints_the_two_lines_the_javascript_server_prints() {
        let cwd = std::env::temp_dir();
        let error = Config::from_lookup(
            |name| (name == "OATLAS_VAULT").then(|| "/definitely/not/here/".to_string()),
            &cwd,
        )
        .expect_err("missing vault");
        assert_eq!(
            error.lines(),
            [
                "[ontology-atlas-mcp] vault root validation failed: Vault root not found: /definitely/not/here",
                "[ontology-atlas-mcp] Point the OATLAS_VAULT environment variable at a markdown vault directory. (currently: /definitely/not/here)",
            ]
        );
    }

    #[test]
    fn the_profile_is_judged_before_the_vault() {
        let cwd = std::env::temp_dir();
        let error = Config::from_lookup(
            |name| match name {
                "OATLAS_VAULT" => Some("/definitely/not/here".to_string()),
                "OATLAS_TOOL_PROFILE" => Some("bogus".to_string()),
                _ => None,
            },
            &cwd,
        )
        .expect_err("invalid profile");
        assert!(matches!(error, StartupError::InvalidProfile(_)));
    }

    #[cfg(windows)]
    #[test]
    fn a_vault_named_with_backslashes_forward_slashes_or_a_verbatim_prefix_is_a_folder() {
        let folder = std::env::temp_dir();
        let backslashes = folder.to_string_lossy().into_owned();
        let forward = backslashes.replace('\\', "/");
        let verbatim = format!(r"\\?\{backslashes}");
        for named in [backslashes, forward, verbatim] {
            let config = Config::from_lookup(
                |name| (name == "OATLAS_VAULT").then(|| named.clone()),
                &folder,
            );
            assert!(config.is_ok(), "{named}: {config:?}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn a_missing_vault_on_a_drive_is_reported_with_the_path_as_written() {
        let error = Config::from_lookup(
            |name| (name == "OATLAS_VAULT").then(|| r"C:\definitely\not\here".to_string()),
            &std::env::temp_dir(),
        )
        .expect_err("missing vault");
        let lines = error.lines();
        assert!(
            lines
                .first()
                .is_some_and(|line| line.contains("vault root validation failed"))
        );
        assert!(
            lines
                .get(1)
                .is_some_and(|line| line.contains(r"definitely\not\here"))
        );
    }

    #[test]
    fn an_unset_vault_is_the_working_folder() {
        let cwd = std::env::temp_dir();
        let config = Config::from_lookup(|_| None, &cwd).expect("the temp folder exists");
        assert_eq!(config.vault_root, resolve_path(&cwd, &cwd));
    }

    #[test]
    fn a_named_repository_root_wins_and_is_resolved_against_the_working_folder() {
        let cwd = std::env::temp_dir();
        let config = Config::from_lookup(
            |name| (name == "OATLAS_REPO_ROOT").then(|| "elsewhere".to_string()),
            &cwd,
        )
        .expect("the temp folder exists");
        assert_eq!(config.repo_root, cwd.join("elsewhere"));
        assert_eq!(config.repo_resolution, "OATLAS_REPO_ROOT");
        assert!(config.repo_grounded);
        // An empty name is no name.
        let config =
            Config::from_lookup(|name| (name == "OATLAS_REPO_ROOT").then(String::new), &cwd)
                .expect("the temp folder exists");
        assert_ne!(config.repo_resolution, "OATLAS_REPO_ROOT");
    }

    #[test]
    fn a_vault_inside_a_repository_finds_the_top_of_that_repository_once() {
        let here = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
        let config = Config::from_lookup(
            |name| (name == "OATLAS_VAULT").then(|| here.to_string_lossy().into_owned()),
            &std::env::temp_dir(),
        )
        .expect("the crate folder exists");
        assert_eq!(config.repo_resolution, "git.rev-parse");
        assert!(config.repo_grounded);
        // Both sides resolved: on Windows a resolved path starts `\\?\`, and `starts_with` never
        // matches a path with that prefix against one without it.
        assert!(
            here.canonicalize()
                .expect("the crate folder exists")
                .starts_with(
                    config
                        .repo_root
                        .canonicalize()
                        .expect("the top of the repository exists")
                )
        );
        assert!(config.repo_root.join(".git").exists());
        assert_ne!(config.repo_root, here, "the crate is not the top");
    }

    #[test]
    fn outside_any_repository_the_root_is_the_working_folder_only_inside_the_vault() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        let vault = folder.path().join("vault");
        let below = vault.join("notes");
        std::fs::create_dir_all(&below).expect("the vault");
        let started_in = |cwd: &std::path::Path| {
            Config::from_lookup(
                |name| (name == "OATLAS_VAULT").then(|| vault.to_string_lossy().into_owned()),
                cwd,
            )
            .expect("the vault exists")
        };
        for inside in [&vault, &below] {
            let config = started_in(inside);
            assert_eq!(config.repo_resolution, "process.cwd");
            assert_eq!(&config.repo_root, inside);
            assert!(config.has_default_scan_root());
            assert_eq!(config.no_repository, Some(NoRepository::NotInOne));
            assert!(!config.repo_grounded);
        }
        let config = started_in(folder.path());
        assert_eq!(config.repo_resolution, "none");
        assert_eq!(config.repo_root, vault);
        assert!(!config.has_default_scan_root());
        assert_eq!(config.no_repository, Some(NoRepository::NotInOne));
        assert!(!config.repo_grounded);
    }

    #[test]
    fn a_repository_found_only_from_the_working_folder_is_reported_but_not_grounded() {
        let vault = tempfile::tempdir().expect("a vault outside any repository");
        let inside = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
        let config = Config::from_lookup(
            |name| (name == "OATLAS_VAULT").then(|| vault.path().to_string_lossy().into_owned()),
            inside,
        )
        .expect("the vault exists");
        assert_eq!(config.repo_resolution, "git.rev-parse");
        assert!(config.repo_root.join(".git").exists());
        assert!(!config.repo_grounded);
    }
}
