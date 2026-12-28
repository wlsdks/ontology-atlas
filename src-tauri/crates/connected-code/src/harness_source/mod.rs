//! Read-only harness files of a vault project's one bound folder, or, for a map that has no
//! connection, of the code opened with it or of its own folder. The page names a vault and never a source path; a scan derives the root once and checks every request and its link target.

mod experiments;
pub(crate) mod read;
pub use agent_file_scan::read_scope as scope;
#[cfg(test)]
mod tests;

pub use experiments::{read_experiment_records, read_experiment_text};

use granted_vault::{normalize_relative_path, resolve_binding_metadata};
use scope::{ReadClass, is_denied_name, list_class, read_class};
use std::fs;
use std::path::{Component, Path, PathBuf};

const LISTING_MAX_ENTRIES: usize = 20_000;
const PROJECT_SLUG_MAX_BYTES: usize = 256;

#[derive(Debug)]
pub struct HarnessSourceEntry {
    pub name: String,
    pub kind: &'static str,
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
            "source_missing" | "source_unavailable" => "harness-source-missing",
            "unsupported_platform" => "harness-unsupported-platform",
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
/// is still being drawn) it is the granted project a `<project>/atlas` vault sits in.
pub fn connected_code_folder(vault_root: &Path) -> Option<PathBuf> {
    let vault = granted_vault::GrantedVault::named(&vault_root.to_string_lossy()).ok()?;
    let projects = bound_projects(&vault);
    match projects.as_slice() {
        [] => granted_vault::project_root(&vault),
        [project] => authorized_source_root(&vault.to_string_lossy(), project).ok(),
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
    let is_unrecorded = fs::symlink_metadata(vault.join(CONNECTIONS_RECORD))
        .is_err_and(|error| error.kind() == std::io::ErrorKind::NotFound);
    let root = is_unrecorded
        .then(|| root_of(&vault))
        .flatten()
        .ok_or("harness-no-opened-project")?;
    if cfg!(unix) {
        Ok(root)
    } else {
        Err("harness-unsupported-platform".into())
    }
}

/// `class` is the link target's class, not the request's.
struct Resolved {
    canonical: PathBuf,
    relative: PathBuf,
    class: ReadClass,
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

fn resolve_inside(root: &Path, relative_path: &str, want: &Want) -> Result<Resolved, String> {
    check_class(want, relative_path)?;
    let requested =
        normalize_relative_path(relative_path).map_err(|_| "harness-path-invalid".to_string())?;
    let canonical =
        confined_files::verbatim::canonicalize(root.join(&requested)).map_err(|error| {
            if is_missing(&error) {
                "harness-path-missing".to_string()
            } else {
                format!("harness-read-failed: {relative_path}: {error}")
            }
        })?;
    let relative = canonical
        .strip_prefix(root)
        .map_err(|_| "harness-path-missing".to_string())?
        .to_path_buf();
    // The canonical target also catches case folding that the request check cannot see.
    let target = relative_text(&relative).ok_or("harness-path-invalid")?;
    let class = check_class(want, &target)?;
    Ok(Resolved {
        canonical,
        relative,
        class,
    })
}

pub fn list_directory(root: &Path, relative_path: &str) -> Result<Vec<HarnessSourceEntry>, String> {
    let target = resolve_inside(root, relative_path, &Want::List)?;
    if !target.canonical.is_dir() {
        return Err("harness-not-a-directory".into());
    }
    let mut entries = Vec::new();
    let reader = fs::read_dir(&target.canonical)
        .map_err(|error| format!("harness-read-failed: {relative_path}: {error}"))?;
    for entry in reader {
        let entry =
            entry.map_err(|error| format!("harness-read-failed: {relative_path}: {error}"))?;
        if entries.len() >= LISTING_MAX_ENTRIES {
            return Err("harness-listing-too-large".into());
        }
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        let kind = if file_type.is_file() {
            "file"
        } else if file_type.is_dir() {
            "directory"
        } else {
            continue;
        };
        let Some(name) = entry.file_name().to_str().map(str::to_string) else {
            continue;
        };
        if is_denied_name(&name) {
            continue;
        }
        entries.push(HarnessSourceEntry { name, kind });
    }
    entries.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(entries)
}

pub fn read_text(root: &Path, relative_path: &str) -> Result<HarnessSourceText, String> {
    let target = resolve_inside(root, relative_path, &Want::Read)?;
    // An experiment file's text leaves only through `read_experiment_text`, which first checks that
    // the file declares itself a record; this general read would send any `.md` there.
    if target.class == ReadClass::ExperimentRecord
        || read_class(relative_path) == ReadClass::ExperimentRecord
    {
        return Err("harness-path-not-allowed".into());
    }
    let file = read::read_bounded_text(root, &target.relative)?;
    Ok(HarnessSourceText {
        text: agent_file_scan::project(target.class, &file.text),
        bytes: file.bytes,
    })
}

pub fn path_exists(root: &Path, relative_path: &str) -> Result<bool, String> {
    match read_class(relative_path) {
        ReadClass::Invalid => return Err("harness-path-invalid".into()),
        ReadClass::Denied => return Ok(false),
        _ => {}
    }
    let requested =
        normalize_relative_path(relative_path).map_err(|_| "harness-path-invalid".to_string())?;
    let Ok(canonical) = confined_files::verbatim::canonicalize(root.join(requested)) else {
        return Ok(false);
    };
    let Ok(relative) = canonical.strip_prefix(root) else {
        return Ok(false);
    };
    Ok(relative_text(relative).is_some_and(|target| read_class(&target) != ReadClass::Denied))
}
