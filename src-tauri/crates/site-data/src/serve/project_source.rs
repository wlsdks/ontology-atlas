//! The connected-code commands, answered by the crate the app's commands call. The caller sends the
//! notes of the project and the binding file instead of a folder, and what a probe of the code
//! found instead of a path to walk; they are laid in a temporary folder for the length of one line.

use std::collections::BTreeMap;
use std::path::{Component, Path};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use confined_files::VaultRoot;
use project_source::{
    ProjectSourceScope, SOURCE_STATE_RELATIVE_PATH, SourceFolderStanding, SourceKind, SourceProbe,
    declared_source, measure_project_source, propose_project_source, read_project_source,
    read_project_source_bindings,
};
use serde::{Deserialize, Serialize};
use tempfile::TempDir;

/// The folder's files by their path in it, each in base64.
pub(super) type SentFiles = BTreeMap<String, String>;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ProjectAsked {
    files: SentFiles,
    project_slug: String,
    scope: ProjectSourceScope,
    /// What the app's `inspect_project_source` answers for the folder, or `null` where it fails.
    inspection: Option<Inspection>,
    /// The code folders that are not on the disk, and those there that the app may not read.
    #[serde(default)]
    gone: Vec<String>,
    #[serde(default)]
    unreadable: Vec<String>,
}

impl ProjectAsked {
    fn standing(&self, folder: &Path) -> SourceFolderStanding {
        if names(&self.gone, folder) {
            SourceFolderStanding::Gone
        } else if names(&self.unreadable, folder) {
            SourceFolderStanding::Unreadable
        } else {
            SourceFolderStanding::Readable
        }
    }
}

fn names(folders: &[String], folder: &Path) -> bool {
    folders.iter().any(|named| Path::new(named) == folder)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct MeasureAsked {
    #[serde(flatten)]
    project: ProjectAsked,
    root_path: Option<String>,
    measured_at: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Inspection {
    root_path: String,
    source_id: String,
    kind: String,
    revision: String,
    fingerprint: String,
    dirty: Option<bool>,
    truncated: bool,
    files: Vec<String>,
}

impl Inspection {
    fn into_probe(self) -> Option<SourceProbe> {
        Some(SourceProbe {
            kind: SourceKind::from_word(&self.kind)?,
            root_path: self.root_path,
            source_id: self.source_id,
            revision: self.revision,
            fingerprint: self.fingerprint,
            dirty: self.dirty,
            truncated: self.truncated,
            files: self.files,
            vault_excluded: None,
        })
    }
}

/// The sent files as a folder, gone when this is dropped.
pub(super) struct LaidFolder {
    folder: TempDir,
    pub(super) root: VaultRoot,
}

/// Lays `files` in a temporary folder. O(their bytes). A path that climbs out is refused.
pub(super) fn lay(files: &SentFiles) -> Result<LaidFolder, String> {
    let said = |error: &dyn std::fmt::Display| format!("request-malformed: {error}");
    let folder = tempfile::tempdir().map_err(|error| said(&error))?;
    for (path, bytes) in files {
        let plain = Path::new(path)
            .components()
            .all(|part| matches!(part, Component::Normal(_)));
        if path.is_empty() || !plain {
            return Err(said(&format_args!("{path} is not a path in the folder")));
        }
        let bytes = STANDARD.decode(bytes).map_err(|error| said(&error))?;
        let file = folder.path().join(path);
        if let Some(parent) = file.parent() {
            std::fs::create_dir_all(parent).map_err(|error| said(&error))?;
        }
        std::fs::write(file, bytes).map_err(|error| said(&error))?;
    }
    let root = VaultRoot::open(folder.path()).map_err(|error| said(&error))?;
    Ok(LaidFolder { folder, root })
}

pub(super) fn answer_bindings(
    files: &SentFiles,
    gone: &[String],
) -> Result<impl Serialize, String> {
    let laid = lay(files)?;
    Ok(read_project_source_bindings(
        laid.root.path(),
        |_| true,
        |folder| names(gone, folder),
    ))
}

pub(super) fn answer_reading(mut asked: ProjectAsked) -> Result<impl Serialize, String> {
    let laid = lay(&asked.files)?;
    let probe = asked.inspection.take().and_then(Inspection::into_probe);
    Ok(read_project_source(
        &laid.root,
        &asked.project_slug,
        &asked.scope,
        |folder| asked.standing(folder),
        |_| probe,
    ))
}

pub(super) fn answer_proposal(asked: ProjectAsked) -> Result<impl Serialize, String> {
    let laid = lay(&asked.files)?;
    let declared = declared_source(&laid.root, &asked.project_slug, &asked.scope);
    let probe = asked.inspection.and_then(Inspection::into_probe);
    Ok(probe.and_then(|probe| propose_project_source(&declared, &asked.project_slug, &probe)))
}

/// What the press did, and the binding file it left for the caller to keep.
#[derive(Debug, Serialize)]
struct Measured<T> {
    reply: T,
    state: Option<String>,
}

pub(super) fn answer_measurement(asked: MeasureAsked) -> Result<impl Serialize, String> {
    let MeasureAsked {
        mut project,
        root_path,
        measured_at,
    } = asked;
    let laid = lay(&project.files)?;
    let probe = project.inspection.take().and_then(Inspection::into_probe);
    let reply = measure_project_source(
        &laid.root,
        &project.project_slug,
        &project.scope,
        root_path.as_deref().map(Path::new),
        &measured_at,
        |folder| project.standing(folder),
        |_| probe,
    );
    let state = std::fs::read_to_string(laid.folder.path().join(SOURCE_STATE_RELATIVE_PATH)).ok();
    Ok(Measured { reply, state })
}
