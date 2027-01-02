//! Read-only harness files of a vault project's one bound folder, or, for a map that has no
//! connection, of the code opened with it or of its own folder. The page names a vault and never a source path; a scan derives the root once and checks every request and its link target.

mod experiments;
#[cfg(not(windows))]
mod folder;
#[cfg(windows)]
#[path = "folder_on_windows.rs"]
mod folder;
pub(crate) mod read;
pub use agent_file_scan::read_scope as scope;
#[cfg(test)]
mod tests;

pub use experiments::{read_experiment_records, read_experiment_text};
pub use folder::CodeFolder;
pub(crate) use folder::Place;

use granted_vault::{normalize_relative_path, resolve_binding_metadata};
use scope::{ReadClass, is_denied_name, list_class, read_class};
use std::path::{Component, Path, PathBuf};

const LISTING_MAX_ENTRIES: usize = 20_000;
const PROJECT_SLUG_MAX_BYTES: usize = 256;

/// What a listed name of the code folder is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SourceEntryKind {
    File,
    Directory,
    /// A link, which is not read on Windows. Elsewhere a listing leaves links out.
    Link,
    /// It is only in the cloud, so that reading it would download it. Only Windows tells it here.
    InTheCloud,
    /// A special file Windows keeps for another program. Elsewhere a listing leaves those out.
    Unreadable,
}

#[derive(Debug)]
pub struct HarnessSourceEntry {
    pub name: String,
    pub kind: SourceEntryKind,
}

/// Why a name of the code folder has no place in it.
#[derive(Debug)]
pub(crate) enum NotThere {
    Missing,
    /// A link leads out of the folder.
    #[cfg_attr(windows, expect(dead_code, reason = "no link is followed there"))]
    Outside,
    /// A link stands on the way. Where it leads was not asked.
    #[cfg_attr(not(windows), expect(dead_code, reason = "links are followed here"))]
    Link,
    #[cfg_attr(not(windows), expect(dead_code, reason = "only Windows marks them so"))]
    InTheCloud,
    /// It moved while it was opened.
    #[cfg_attr(not(windows), expect(dead_code, reason = "the open after it tells"))]
    Changed,
    Failed(std::io::Error),
}

/// What a folder's listing says of one name.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum NameOf {
    File,
    Folder,
    #[cfg_attr(
        not(windows),
        expect(dead_code, reason = "a listing here leaves links out")
    )]
    Link,
    #[cfg_attr(not(windows), expect(dead_code, reason = "only Windows marks them so"))]
    InTheCloud,
    /// A special file, or an entry that did not open to tell what it is.
    #[cfg_attr(
        not(windows),
        expect(dead_code, reason = "a listing here leaves those out")
    )]
    Unreadable,
    /// A link, a pipe or another special file where a listing leaves them out.
    #[cfg_attr(
        windows,
        expect(dead_code, reason = "a listing there tells every entry")
    )]
    Unlisted,
}

/// Why a listing ended early.
#[derive(Debug)]
pub(crate) enum NotListed {
    Failed(std::io::Error),
    /// Whoever takes the names wants no more of them, for this reason.
    Refused(String),
}

impl NotListed {
    fn code(self, path: &str) -> String {
        match self {
            Self::Failed(error) => format!("harness-read-failed: {path}: {error}"),
            Self::Refused(code) => code,
        }
    }
}

#[derive(Debug)]
pub struct HarnessSourceText {
    pub text: String,
    pub bytes: u64,
}

/// The repository a vault's project binding names, after every check a harness read relies on.
pub fn authorized_source_root(vault_path: &str, project_slug: &str) -> Result<PathBuf, String> {
    let vault = granted_vault::GrantedVault::named(vault_path)?;
    if project_slug.is_empty()
        || project_slug.len() > PROJECT_SLUG_MAX_BYTES
        || project_slug.contains('\0')
    {
        return Err("harness-binding-invalid".into());
    }
    let binding =
        resolve_binding_metadata(&vault, project_slug).map_err(|code| match code.as_str() {
            "binding_invalid" | "binding_record_invalid" | "binding_record_newer" => {
                "harness-binding-invalid"
            }
            // The page asks only for a project it saw connected, so a record gone since is one that
            // names no single folder any more.
            "binding_missing" | "binding_ambiguous" => "harness-binding-ambiguous",
            "binding_identity_changed" => "harness-binding-changed",
            "source_missing" => "harness-source-missing",
            "source_unavailable" => "harness-source-unavailable",
            _ => "harness-binding-unreadable",
        })?;
    if let Some(reason) = binding.rejection() {
        return Err(format!("source-root-rejected: {reason}"));
    }
    if binding.is_hidden_below_its_grant() {
        return Err("harness-source-root-hidden".into());
    }
    binding
        .granted()
        .map(granted_vault::GrantedSource::into_path)
}

/// The code folder of the vault's one project binding, after every check a Harness read relies
/// on (`authorized_source_root`); none when it binds more than one. Before any binding (a first map
/// is still being drawn) it is the granted project a `<project>/atlas` vault sits in. Spelled as other
/// programs take it.
pub fn connected_code_folder(vault_root: &Path) -> Option<PathBuf> {
    let vault = granted_vault::GrantedVault::named(&vault_root.to_string_lossy()).ok()?;
    let projects = bound_projects(&vault);
    match projects.as_slice() {
        [] => granted_vault::project_root(&vault),
        [project] => authorized_source_root(&vault.to_string_lossy(), project)
            .ok()
            .map(|root| confined_files::verbatim::as_recorded(&root).to_path_buf()),
        _ => None,
    }
}

/// The distinct project slugs `.ontology-atlas/project-sources.json` binds; empty when it is absent
/// or unreadable.
fn bound_projects(vault: &granted_vault::GrantedVault) -> Vec<String> {
    let Ok(text) = vault.read_text(Path::new(CONNECTIONS_RECORD)) else {
        return Vec::new();
    };
    let Ok(data) = serde_json::from_str::<serde_json::Value>(&text) else {
        return Vec::new();
    };
    let mut projects: Vec<String> = data
        .get("bindings")
        .and_then(serde_json::Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|binding| Some(binding.get("projectSlug")?.as_str()?.to_string()))
        .collect();
    projects.sort_unstable();
    projects.dedup();
    projects
}

const CONNECTIONS_RECORD: &str = ".ontology-atlas/project-sources.json";

/// The project the person opened around a map that has recorded no connection yet, as
/// `<project>/atlas` stands in it, or the folder itself when it is code opened as it is. A record, even an empty or a damaged one, says which folder may
/// be read, so beside one this answers nothing.
pub fn opened_source_root(vault_path: &str) -> Result<PathBuf, String> {
    unrecorded_root(vault_path, granted_vault::opened_code)
}

/// The opened folder itself, whose own agent files are read while it has recorded no connection.
pub fn own_folder_root(vault_path: &str) -> Result<PathBuf, String> {
    unrecorded_root(vault_path, granted_vault::own_folder)
}

fn unrecorded_root(
    vault_path: &str,
    root_of: impl FnOnce(&Path) -> Option<PathBuf>,
) -> Result<PathBuf, String> {
    let vault = granted_vault::GrantedVault::named(vault_path)?;
    is_unrecorded(&vault)
        .then(|| root_of(&vault))
        .flatten()
        .ok_or_else(|| "harness-no-opened-project".into())
}

#[cfg(not(windows))]
fn is_unrecorded(vault: &Path) -> bool {
    std::fs::symlink_metadata(vault.join(CONNECTIONS_RECORD))
        .is_err_and(|error| error.kind() == std::io::ErrorKind::NotFound)
}

/// Asked below the vault's own handle, so that a link in place of the record's folder is not followed to
/// find out: it is there, and the record behind it is nobody's.
#[cfg(windows)]
fn is_unrecorded(vault: &Path) -> bool {
    use confined_files::{WalkRefusal, WalkedFolder, WalkedFor};
    WalkedFolder::open(vault)
        .and_then(|folder| folder.at(Path::new(CONNECTIONS_RECORD), WalkedFor::Asking))
        .is_err_and(|refusal| matches!(refusal, WalkRefusal::Missing))
}

enum Want {
    Read,
    List,
}

pub fn relative_text(relative: &Path) -> Option<String> {
    let mut parts = Vec::new();
    for component in relative.components() {
        let Component::Normal(part) = component else {
            return None;
        };
        parts.push(part.to_str()?);
    }
    Some(parts.join("/"))
}

fn check_class(want: &Want, path: &str) -> Result<ReadClass, String> {
    let class = read_class(path);
    let refusal = match want {
        Want::Read => class.refusal(),
        Want::List => list_class(path).refusal(),
    };
    refusal.map_or(Ok(class), |code| Err(code.into()))
}

pub(crate) fn is_missing(error: &std::io::Error) -> bool {
    error.kind() == std::io::ErrorKind::NotFound
        || error.raw_os_error() == Some(if cfg!(windows) { 267 } else { 20 })
}

/// Where `relative_path` is in the folder, and the class of what it names there, which is not always the
/// one of the name asked for.
fn resolve_inside(
    folder: &CodeFolder,
    relative_path: &str,
    want: &Want,
) -> Result<(Place, ReadClass), String> {
    check_class(want, relative_path)?;
    let requested =
        normalize_relative_path(relative_path).map_err(|_| "harness-path-invalid".to_string())?;
    let place = folder
        .place(&requested)
        .map_err(|not_there| match not_there {
            NotThere::Missing | NotThere::Outside => "harness-path-missing".to_string(),
            NotThere::Link => "harness-path-link".to_string(),
            NotThere::InTheCloud => "harness-path-in-the-cloud".to_string(),
            NotThere::Changed => "harness-path-changed".to_string(),
            NotThere::Failed(error) => format!("harness-read-failed: {relative_path}: {error}"),
        })?;
    // The canonical target also catches case folding that the request check cannot see.
    let target = relative_text(place.relative()).ok_or("harness-path-invalid")?;
    let class = check_class(want, &target)?;
    Ok((place, class))
}

pub fn list_directory(
    folder: &CodeFolder,
    relative_path: &str,
) -> Result<Vec<HarnessSourceEntry>, String> {
    let (place, _) = resolve_inside(folder, relative_path, &Want::List)?;
    if !place.is_folder() {
        return Err("harness-not-a-directory".into());
    }
    let mut entries = Vec::new();
    let listed = place.each_name(|name, what| {
        if entries.len() >= LISTING_MAX_ENTRIES {
            return Err("harness-listing-too-large".into());
        }
        let kind = match what {
            NameOf::File => SourceEntryKind::File,
            NameOf::Folder => SourceEntryKind::Directory,
            NameOf::Link => SourceEntryKind::Link,
            NameOf::InTheCloud => SourceEntryKind::InTheCloud,
            NameOf::Unreadable => SourceEntryKind::Unreadable,
            NameOf::Unlisted => return Ok(()),
        };
        if let Some(name) = name.filter(|name| !is_denied_name(name)) {
            let name = name.to_string();
            entries.push(HarnessSourceEntry { name, kind });
        }
        Ok(())
    });
    listed.map_err(|ended| ended.code(relative_path))?;
    entries.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(entries)
}

pub fn read_text(folder: &CodeFolder, relative_path: &str) -> Result<HarnessSourceText, String> {
    let (place, class) = resolve_inside(folder, relative_path, &Want::Read)?;
    // An experiment file's text leaves only through `read_experiment_text`, which first checks that
    // the file declares itself a record; this general read would send any `.md` there.
    if class == ReadClass::ExperimentRecord
        || read_class(relative_path) == ReadClass::ExperimentRecord
    {
        return Err("harness-path-not-allowed".into());
    }
    let file = read::read_bounded_text(&place)?;
    Ok(HarnessSourceText {
        text: agent_file_scan::project(class, &file.text),
        bytes: file.bytes,
    })
}

/// Whether something stands at the path. `None` for a link there or on the way where none is followed, for a
/// file only in the cloud and for one that moved meanwhile: nothing says it is missing.
pub fn path_exists(folder: &CodeFolder, relative_path: &str) -> Result<Option<bool>, String> {
    match read_class(relative_path) {
        ReadClass::Invalid => return Err("harness-path-invalid".into()),
        ReadClass::Denied => return Ok(Some(false)),
        _ => {}
    }
    let requested =
        normalize_relative_path(relative_path).map_err(|_| "harness-path-invalid".to_string())?;
    Ok(match folder.asked(&requested) {
        Ok(relative) => Some(
            relative_text(&relative).is_some_and(|target| read_class(&target) != ReadClass::Denied),
        ),
        Err(NotThere::Link | NotThere::InTheCloud | NotThere::Changed) => None,
        // A special file is there, and told as one that did not open.
        Err(NotThere::Failed(_)) if cfg!(windows) => None,
        Err(_) => Some(false),
    })
}
