use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;

/// What a folder holds, as a row offering to open it and the rail beside it say: read from its
/// notes at this revision and nothing else, since a stored choice could disagree with files a
/// teammate pulled.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct FolderContents {
    /// Every note, wiki pages among them.
    pub doc_count: u32,
    /// The concepts the map draws, as its own count says: every project, domain, capability and
    /// element, a name no note defines among them.
    pub concept_count: u32,
    /// The organization documents with one of the seven types.
    pub organization_document_count: u32,
    /// The jobs a person taught the AI, `organization/rules/<job>.md`.
    pub taught_job_count: u32,
    /// The names of the taught jobs, by name: at most `JOB_NAMES`, each at most `JOB_NAME_CHARS` long.
    pub taught_job_names: Vec<String>,
    /// The files under `sources/`.
    pub source_count: u32,
    /// `None` for an empty folder.
    pub folder_kind: Option<FolderKind>,
    pub shape: FolderShape,
}

/// What a chooser calls the folder.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "lowercase")]
pub enum FolderKind {
    /// Any folder with notes that is not an organization's.
    Code,
    /// An organization folder.
    Fde,
}

#[expect(
    clippy::struct_excessive_bools,
    reason = "each flag is an independent fact the answer reports, not a state of one machine"
)]
/// What the rail, the landing and the settings ask of a folder. None of them means an empty
/// folder, or none.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct FolderShape {
    /// Any note with a `kind:` outside `wiki/`, `organization/`, `deliverables/` and
    /// `automations/`; the vault's own README is none.
    pub map: bool,
    /// Any note under `wiki/`, `_template.md` included.
    pub wiki: bool,
    /// Any note under `organization/`, `_template.md` included. With `map` it is a codebase
    /// folder still.
    pub organization: bool,
    /// An organization document with one of the seven types: there is something to draw.
    pub organization_documents: bool,
    /// Any file under `sources/`: a wiki is made from it, before its first page is written.
    pub sources: bool,
}
