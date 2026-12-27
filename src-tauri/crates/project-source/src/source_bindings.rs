//! The file that binds projects to code folders, `.ontology-atlas/project-sources.json` beside the
//! vault: read whole, and replaced whole with every other project's binding kept as it was found.
//! The file holds the absolute folder; the sidecar's own `.gitignore`, which `confined-files` puts
//! there with the folder, keeps it out of the repository.
//! A file that does not parse is never treated as empty: replacing it would destroy another
//! project's measurement. One of a larger `contractVersion` was written by a newer Atlas and is
//! never replaced, not even by `repair`.

use std::path::Path;

use confined_files::{
    FormatStanding, Replaces, Rewritten, SidecarError, StoodThere, VaultSidecar, format_standing,
};
use serde::Serialize;
use serde_json::Value;

use crate::ordered_json::OrderedJson;
use crate::source_probe::SourceKind;
use crate::source_receipt::{SOURCE_RECEIPT_VERSION, SourceReceipt};

pub const SOURCE_STATE_RELATIVE_PATH: &str = ".ontology-atlas/project-sources.json";
const SOURCE_STATE_FILENAME: &str = "project-sources.json";
/// Larger than any state a vault produces; a file past it is malformed, not held in memory.
const SOURCE_STATE_MAX_BYTES: u64 = 64 * 1024 * 1024;

/// One project's stored binding, as much as the tools read of it.
#[derive(Debug, Clone)]
pub struct StoredBinding {
    pub project_slug: String,
    pub source_id: String,
    pub root_path: String,
    pub kind: SourceKind,
    pub bound_at: String,
    /// The receipt exactly as stored, to be judged by the reader that needs it.
    pub receipt: Option<Value>,
    kept_as_found: OrderedJson,
}

impl StoredBinding {
    pub fn measured_at(&self) -> Option<&str> {
        self.receipt.as_ref()?.get("measuredAt")?.as_str()
    }
}

#[derive(Debug)]
pub enum BindingsRead {
    Missing,
    /// The file is behind a link or a folder that is not the vault's own.
    UnsafePath,
    Malformed,
    /// A larger `contractVersion`: written by a newer Atlas, and replaced by no write here.
    Newer,
    Ok(Vec<StoredBinding>),
}

impl BindingsRead {
    /// The bindings this project holds; none unless the file read cleanly.
    pub fn bound_to(&self, project_slug: &str) -> Vec<&StoredBinding> {
        match self {
            Self::Ok(bindings) => bindings
                .iter()
                .filter(|binding| binding.project_slug == project_slug)
                .collect(),
            _ => Vec::new(),
        }
    }

    /// The word the answers of the script server used for the file's state.
    pub fn status_word(&self) -> &'static str {
        match self {
            Self::Missing => "missing",
            Self::UnsafePath => "unsafe_path",
            Self::Malformed => "malformed",
            Self::Newer => "newer",
            Self::Ok(_) => "ok",
        }
    }
}

fn non_empty_text(value: &Value, key: &str) -> Option<String> {
    value
        .get(key)?
        .as_str()
        .filter(|text| !text.is_empty())
        .map(str::to_string)
}

fn read_binding(value: &Value, kept: OrderedJson) -> Option<StoredBinding> {
    let kind = SourceKind::from_word(value.get("kind")?.as_str()?)?;
    Some(StoredBinding {
        project_slug: non_empty_text(value, "projectSlug")?,
        source_id: non_empty_text(value, "sourceId")?,
        root_path: non_empty_text(value, "rootPath")?,
        kind,
        bound_at: non_empty_text(value, "boundAt")?,
        receipt: value
            .get("receipt")
            .filter(|receipt| !receipt.is_null())
            .cloned(),
        kept_as_found: kept,
    })
}

enum Parsed {
    Current(Vec<StoredBinding>),
    Newer,
    Malformed,
}

fn parse_state(text: &str) -> Parsed {
    let Ok(value) = serde_json::from_str::<Value>(text) else {
        return Parsed::Malformed;
    };
    match format_standing(&value, "contractVersion", SOURCE_RECEIPT_VERSION.into()) {
        FormatStanding::Newer => Parsed::Newer,
        FormatStanding::Own => {
            current_bindings(&value, text).map_or(Parsed::Malformed, Parsed::Current)
        }
        FormatStanding::Absent | FormatStanding::Older | FormatStanding::NotANumber => {
            Parsed::Malformed
        }
    }
}

fn current_bindings(value: &Value, text: &str) -> Option<Vec<StoredBinding>> {
    let listed = value.get("bindings")?.as_array()?;
    let OrderedJson::List(kept) = serde_json::from_str::<OrderedJson>(text)
        .ok()?
        .get("bindings")?
        .clone()
    else {
        return None;
    };
    listed
        .iter()
        .zip(kept)
        .map(|(binding, kept)| read_binding(binding, kept))
        .collect()
}

/// The file's text before it is judged, for a reader with its own rule of what it trusts.
pub(crate) enum SourceStateText {
    Missing,
    /// Behind a link, too large, changed while it was read, or refused by the file system.
    Unreadable,
    Text(String),
}

pub(crate) fn read_source_state_text(vault: &Path) -> SourceStateText {
    let sidecar = VaultSidecar::new(vault.to_path_buf());
    match sidecar.read_text(SOURCE_STATE_FILENAME, SOURCE_STATE_MAX_BYTES) {
        Ok(Some(stored)) => SourceStateText::Text(stored.text),
        Ok(None) => SourceStateText::Missing,
        Err(_) => SourceStateText::Unreadable,
    }
}

struct Snapshot {
    read: BindingsRead,
    /// What a write made from this read replaces.
    replaces: Replaces,
    stood: StoodThere,
}

fn snapshot(vault: &Path) -> Snapshot {
    let sidecar = VaultSidecar::new(vault.to_path_buf());
    let stored = match sidecar.read_text(SOURCE_STATE_FILENAME, SOURCE_STATE_MAX_BYTES) {
        Ok(stored) => stored,
        Err(SidecarError::Unsafe(_)) => {
            return Snapshot {
                read: BindingsRead::UnsafePath,
                replaces: Replaces::Unreadable,
                stood: StoodThere::NotRead,
            };
        }
        Err(_) => {
            return Snapshot {
                read: BindingsRead::Malformed,
                replaces: Replaces::Unreadable,
                stood: StoodThere::NotRead,
            };
        }
    };
    let Some(stored) = stored else {
        return Snapshot {
            read: BindingsRead::Missing,
            replaces: Replaces::NoFile,
            stood: StoodThere::NoFile,
        };
    };
    let read = match parse_state(&stored.text) {
        Parsed::Current(bindings) => BindingsRead::Ok(bindings),
        Parsed::Newer => BindingsRead::Newer,
        Parsed::Malformed => BindingsRead::Malformed,
    };
    Snapshot {
        read,
        replaces: Replaces::Read(stored.revision),
        stood: StoodThere::Text(stored.text),
    }
}

pub fn read_source_bindings(vault: &Path) -> BindingsRead {
    snapshot(vault).read
}

/// The binding a connect writes. The key order is the order every writer of this file uses.
#[derive(Debug, Serialize)]
pub struct NewBinding {
    #[serde(rename = "projectSlug")]
    pub project_slug: String,
    #[serde(rename = "sourceId")]
    pub source_id: String,
    #[serde(rename = "rootPath")]
    pub root_path: String,
    pub kind: &'static str,
    #[serde(rename = "boundAt")]
    pub bound_at: String,
    pub receipt: SourceReceipt,
}

#[derive(Serialize)]
#[serde(untagged)]
enum Written<'a> {
    Kept(&'a OrderedJson),
    New(&'a NewBinding),
}

#[derive(Serialize)]
struct State<'a> {
    #[serde(rename = "contractVersion")]
    contract_version: u8,
    bindings: Vec<Written<'a>>,
}

/// Why the file was not changed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BindingWriteFailure {
    UnsafePath,
    Malformed,
    /// The file was written by a newer Atlas; `repair` does not replace it either.
    Newer,
    Persistence,
}

fn commit(
    vault: &Path,
    bindings: Vec<Written<'_>>,
    replaces: Replaces,
    stood: StoodThere,
) -> Result<Rewritten, BindingWriteFailure> {
    let text = answer_format::json::to_string_indented(
        &State {
            contract_version: SOURCE_RECEIPT_VERSION,
            bindings,
        },
        2,
    )
    .map_err(|_| BindingWriteFailure::Persistence)?;
    let sidecar = VaultSidecar::new(vault.to_path_buf());
    let failed = |error: SidecarError| match error {
        SidecarError::Unsafe(_) => BindingWriteFailure::UnsafePath,
        _ => BindingWriteFailure::Persistence,
    };
    let leaves = format!("{text}\n");
    sidecar
        .replace_text(SOURCE_STATE_FILENAME, &leaves, replaces)
        .map_err(failed)?;
    Ok(Rewritten {
        over: stood,
        leaves,
    })
}

/// Replaces this project's binding and keeps every other. A malformed file blocks the write unless
/// `repair` states the intent to discard it; a newer build's file blocks it always.
pub fn write_source_binding(
    vault: &Path,
    binding: &NewBinding,
    repair: bool,
) -> Result<Rewritten, BindingWriteFailure> {
    let current = snapshot(vault);
    let kept: Vec<&StoredBinding> = match &current.read {
        BindingsRead::UnsafePath => return Err(BindingWriteFailure::UnsafePath),
        BindingsRead::Newer => return Err(BindingWriteFailure::Newer),
        BindingsRead::Malformed if !repair => return Err(BindingWriteFailure::Malformed),
        BindingsRead::Ok(bindings) => bindings
            .iter()
            .filter(|stored| stored.project_slug != binding.project_slug)
            .collect(),
        BindingsRead::Missing | BindingsRead::Malformed => Vec::new(),
    };
    let mut written: Vec<Written<'_>> = kept
        .iter()
        .map(|stored| Written::Kept(&stored.kept_as_found))
        .collect();
    written.push(Written::New(binding));
    commit(vault, written, current.replaces, current.stood)
}

#[derive(Debug, PartialEq, Eq)]
pub enum Removal {
    Removed { count: usize, file: Rewritten },
    NotBound,
}

/// Undo: removes every binding of one project and leaves the rest untouched.
pub fn remove_source_bindings(
    vault: &Path,
    project_slug: &str,
) -> Result<Removal, BindingWriteFailure> {
    let current = snapshot(vault);
    let bindings = match &current.read {
        BindingsRead::UnsafePath => return Err(BindingWriteFailure::UnsafePath),
        BindingsRead::Malformed => return Err(BindingWriteFailure::Malformed),
        BindingsRead::Newer => return Err(BindingWriteFailure::Newer),
        BindingsRead::Missing => return Ok(Removal::NotBound),
        BindingsRead::Ok(bindings) => bindings,
    };
    let kept: Vec<Written<'_>> = bindings
        .iter()
        .filter(|stored| stored.project_slug != project_slug)
        .map(|stored| Written::Kept(&stored.kept_as_found))
        .collect();
    let removed = bindings.len() - kept.len();
    if removed == 0 {
        return Ok(Removal::NotBound);
    }
    let file = commit(vault, kept, current.replaces, current.stood)?;
    Ok(Removal::Removed {
        count: removed,
        file,
    })
}

#[cfg(test)]
#[expect(
    clippy::disallowed_methods,
    reason = "a test builds its folders with the standard library"
)]
mod tests {
    use super::*;
    use crate::source_receipt::{ActionRef, Diagnostics, WitnessSummary};

    fn receipt(project: &str) -> SourceReceipt {
        SourceReceipt {
            contract_version: 1,
            project_slug: project.to_string(),
            source_id: "sha256:id".to_string(),
            source_kind: "folder".to_string(),
            source_revision: "sha256:rev".to_string(),
            source_fingerprint: "sha256:fp".to_string(),
            graph_hash: "project-graph-v1:00000000".to_string(),
            measured_at: "2026-01-01T00:00:00.000Z".to_string(),
            status: "needs_evidence".to_string(),
            currentness: "current",
            top_gap: None,
            next_action: ActionRef::of("record_source_role"),
            witness_summary: WitnessSummary {
                total: 0,
                supported: 0,
                missing: 0,
            },
            witnesses: Vec::new(),
            diagnostics: Diagnostics {
                dirty: None,
                truncated: false,
            },
        }
    }

    fn binding(project: &str) -> NewBinding {
        NewBinding {
            project_slug: project.to_string(),
            source_id: "sha256:id".to_string(),
            root_path: "/code".to_string(),
            kind: "folder",
            bound_at: "2026-01-01T00:00:00.000Z".to_string(),
            receipt: receipt(project),
        }
    }

    #[test]
    fn a_write_replaces_one_projects_binding_and_leaves_the_text_of_the_others_as_it_was() {
        let vault = tempfile::tempdir().expect("vault");
        write_source_binding(vault.path(), &binding("a"), false).expect("first");
        write_source_binding(vault.path(), &binding("b"), false).expect("second");
        let sidecar = vault.path().join(".ontology-atlas");
        let before = std::fs::read_to_string(sidecar.join(SOURCE_STATE_FILENAME)).expect("file");
        write_source_binding(vault.path(), &binding("b"), false).expect("again");
        let after = std::fs::read_to_string(sidecar.join(SOURCE_STATE_FILENAME)).expect("file");
        assert_eq!(before, after);
        assert!(after.starts_with(
            "{\n  \"contractVersion\": 1,\n  \"bindings\": [\n    {\n      \"projectSlug\": \"a\""
        ));
        assert!(after.ends_with("}\n"));
        assert_eq!(
            std::fs::read_to_string(sidecar.join(".gitignore")).expect("ignore"),
            confined_files::SIDECAR_IGNORE_TEXT
        );
        let removal = remove_source_bindings(vault.path(), "a").expect("removes");
        let left = std::fs::read_to_string(sidecar.join(SOURCE_STATE_FILENAME)).expect("file");
        let file = Rewritten {
            over: StoodThere::Text(after),
            leaves: left,
        };
        assert_eq!(removal, Removal::Removed { count: 1, file });
        assert_eq!(
            remove_source_bindings(vault.path(), "a").expect("none"),
            Removal::NotBound
        );
        assert_eq!(read_source_bindings(vault.path()).bound_to("b").len(), 1);
    }

    #[test]
    fn a_malformed_file_blocks_a_write_until_repair_discards_it() {
        let vault = tempfile::tempdir().expect("vault");
        let sidecar = vault.path().join(".ontology-atlas");
        std::fs::create_dir(&sidecar).expect("folder");
        std::fs::write(sidecar.join(SOURCE_STATE_FILENAME), "{not json").expect("planted");
        assert!(matches!(
            read_source_bindings(vault.path()),
            BindingsRead::Malformed
        ));
        assert_eq!(
            write_source_binding(vault.path(), &binding("a"), false),
            Err(BindingWriteFailure::Malformed)
        );
        write_source_binding(vault.path(), &binding("a"), true).expect("repair writes");
        assert_eq!(read_source_bindings(vault.path()).bound_to("a").len(), 1);
    }

    const NEWER_SOURCES: &[u8] =
        include_bytes!("../../../tests/fixtures/format-plus-one/project-sources.json");

    #[test]
    fn a_newer_project_sources_file_is_kept_as_it_is() {
        let vault = tempfile::tempdir().expect("vault");
        let sidecar = vault.path().join(".ontology-atlas");
        std::fs::create_dir(&sidecar).expect("folder");
        let path = sidecar.join(SOURCE_STATE_FILENAME);
        std::fs::write(&path, NEWER_SOURCES).expect("a newer build's bindings");
        assert!(matches!(
            read_source_bindings(vault.path()),
            BindingsRead::Newer
        ));
        for repair in [false, true] {
            assert_eq!(
                write_source_binding(vault.path(), &binding("a"), repair),
                Err(BindingWriteFailure::Newer),
                "repair: {repair}"
            );
        }
        assert_eq!(
            remove_source_bindings(vault.path(), "atlas"),
            Err(BindingWriteFailure::Newer)
        );
        assert_eq!(std::fs::read(&path).expect("kept"), NEWER_SOURCES);
    }
}
