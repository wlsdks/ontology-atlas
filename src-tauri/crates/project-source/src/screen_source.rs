//! What the app's screens say about one project's connected code: the stored receipt judged for a
//! person who is looking at the map, the folder the app may propose, and the measurement a press
//! writes.
//!
//! It is not [`crate::read_source_view`], which answers agents. A person repairs the file the
//! bindings are in, so one entry that cannot be trusted, whoever it belongs to, says the whole file
//! must be repaired; a folder with no receipt is named as unmeasured instead of damaged; and the
//! folder is walked only when the walk can change what is said.

use std::path::Path;

use confined_files::VaultRoot;
use serde::de::IntoDeserializer;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use vault_document::{LoadedDocument, LoadedVault};

use crate::project_graph_hash::project_graph_hash;
use crate::source_bindings::{
    BindingWriteFailure, NewBinding, SourceStateText, read_source_state_text, write_source_binding,
};
use crate::source_probe::{SourceKind, SourceProbe};
use crate::source_receipt::{
    MintInput, SOURCE_RECEIPT_VERSION, SourceReceipt, Witness, WitnessSummary, mint_source_receipt,
};
use crate::source_receipt_view::sanitize_receipt;
use crate::source_witnesses::{LooseElement, WitnessClaim, derive_screen_claims};

/// A path or slug longer than this is not one a screen opens.
const PORTABLE_LOCATION_MAX_UNITS: usize = 500;
/// Share of the declared paths a proposed folder holds, from which it is proposed with confidence.
const HIGH_SUPPORT: f64 = 0.8;
/// The least share that proposes a folder without a caution.
const MEDIUM_SUPPORT: f64 = 0.5;

/// One document of the project and how many concepts on the map open it.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScopeDocument {
    pub slug: String,
    pub nodes: u32,
}

/// The project as the map draws it. The page names it until the folder itself is held in Rust.
#[derive(Debug, Clone, Default, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProjectSourceScope {
    /// In folder order.
    pub documents: Vec<ScopeDocument>,
    /// Elements a concept lists that have no note of their own.
    pub loose: Vec<LooseElement>,
}

impl ProjectSourceScope {
    /// How many concepts of the project `node_slug` opens. O(the project's concepts).
    fn concepts_at(&self, node_slug: &str) -> u32 {
        let documents = self
            .documents
            .iter()
            .filter(|document| document.slug == node_slug)
            .map(|document| document.nodes)
            .sum::<u32>();
        let loose = self.loose.iter().filter(|element| element.id == node_slug);
        documents.saturating_add(u32::try_from(loose.count()).unwrap_or(u32::MAX))
    }
}

/// What the hash of the project's notes is, which only the whole of them can say.
#[derive(Debug, PartialEq, Eq)]
pub enum DeclaredGraph {
    Hashed(String),
    /// The slugs of the notes that are there, or may be, and could not be read.
    NotesUnread(Vec<String>),
}

/// What the ontology says of a project now: the graph a receipt is dated against and its claims.
#[derive(Debug)]
pub struct DeclaredSource {
    pub graph: DeclaredGraph,
    /// The claims of the notes that were read.
    pub claims: Vec<WitnessClaim>,
}

impl DeclaredSource {
    /// Whether the concept claims `witness`, or claimed it when measured and cannot be read now.
    fn may_claim(&self, witness: &Witness) -> bool {
        let is_unread = match &self.graph {
            DeclaredGraph::Hashed(_) => false,
            DeclaredGraph::NotesUnread(slugs) => slugs.contains(&witness.node_slug),
        };
        is_unread
            || self.claims.iter().any(|claim| {
                claim.node_slug == witness.node_slug
                    && claim.path == witness.path
                    && claim.role == witness.role
            })
    }
}

/// Reads the project's notes and what they declare. A note that is gone is left out; one that
/// cannot be read is named. O(the bytes of the project's notes).
pub fn declared_source(
    root: &VaultRoot,
    project_slug: &str,
    scope: &ProjectSourceScope,
) -> DeclaredSource {
    let mut documents: Vec<LoadedDocument> = Vec::with_capacity(scope.documents.len());
    let mut unread = Vec::new();
    for ScopeDocument { slug, .. } in &scope.documents {
        match LoadedVault::read_named(root, slug) {
            Ok(document) => documents.extend(document),
            Err(_) => unread.push(slug.clone()),
        }
    }
    let documents: Vec<&LoadedDocument> = documents.iter().collect();
    let claims =
        derive_screen_claims(project_slug, &documents, &scope.loose).unwrap_or_else(|_| {
            unread.push(project_slug.to_string());
            Vec::new()
        });
    DeclaredSource {
        graph: if unread.is_empty() {
            DeclaredGraph::Hashed(project_graph_hash(project_slug, &documents))
        } else {
            DeclaredGraph::NotesUnread(unread)
        },
        claims,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum ProjectSourceReadStatus {
    Ok,
    Missing,
    Malformed,
    Unavailable,
    /// Written by a newer Atlas: kept as it is, and no press here replaces it.
    Newer,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum ProjectSourceStatus {
    NotMeasured,
    NeedsEvidence,
    ReviewRequired,
    Invalid,
    VerifiedCurrent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum ProjectSourceCurrentness {
    Current,
    Stale,
    Unavailable,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum ProjectSourceGapId {
    SourceUnbound,
    /// The recorded folder is not on the disk: it was moved, or its drive is not attached.
    SourceGone,
    /// The recorded folder is there and this app may not read it, or could not.
    SourceUnreadable,
    MultipleActiveSources,
    ReceiptMissing,
    ReceiptMalformed,
    SourceRoleEvidenceMissing,
    DeclaredSourcePathMissing,
    SourceInventoryTruncated,
    OntologyChanged,
    SourceChanged,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum ProjectSourceActionId {
    ConnectSource,
    RepairSourceBinding,
    MeasureSource,
    RecordSourceRole,
    RepairSourcePath,
    ReviewInventoryLimit,
    RemeasureSource,
    UseCurrentEvidence,
}

/// A word of the receipt vocabulary as its variant, and the variant as its word.
trait Word: Sized + Serialize + for<'de> Deserialize<'de> {
    fn from_word(word: &str) -> Option<Self> {
        let text: serde::de::value::StrDeserializer<'_, serde::de::value::Error> =
            word.into_deserializer();
        Self::deserialize(text).ok()
    }
}
impl Word for ProjectSourceStatus {}
impl Word for ProjectSourceGapId {}
impl Word for ProjectSourceActionId {}

fn word_of(value: &impl Serialize) -> String {
    match serde_json::to_value(value) {
        Ok(Value::String(word)) => word,
        _ => String::new(),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ProjectSourceGap {
    pub id: ProjectSourceGapId,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub node_slug: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ProjectSourceNextAction {
    pub id: ProjectSourceActionId,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub target: Option<String>,
}

/// What a screen draws of one project's connected code. The private folder is never in it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ProjectSourceView {
    pub contract_version: u8,
    pub project_slug: String,
    pub status: ProjectSourceStatus,
    pub currentness: ProjectSourceCurrentness,
    pub measured_at: Option<String>,
    pub top_gap: Option<ProjectSourceGap>,
    pub next_action: ProjectSourceNextAction,
    pub binding_cardinality: usize,
    pub source_kind: Option<SourceKind>,
    /// The copy-safe text a handoff carries, its fields in the inspector's order.
    pub handoff: String,
}

/// A declared path the folder does not hold, and the one concept that declares it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ProjectSourceRepair {
    pub node_slug: String,
    pub path: String,
}

/// The whole answer for one project.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ProjectSourceReading {
    pub read_status: ProjectSourceReadStatus,
    pub view: ProjectSourceView,
    pub repair: Option<ProjectSourceRepair>,
    /// The receipt asks for a path to be repaired, and no one concept on the map can be opened for
    /// it, so it is said to need measuring again.
    pub repair_unavailable: bool,
    /// The recorded folder while it is gone or cannot be read, so a person can recognize it. It is
    /// kept out of the view, whose words an agent may be handed.
    pub unread_folder: Option<String>,
    /// The receipt the view was judged from, for callers in this process.
    #[serde(skip)]
    #[cfg_attr(test, ts(skip))]
    pub receipt: Option<SourceReceipt>,
}

/// One project's binding, as the screens read it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ProjectSourceBinding {
    pub project_slug: String,
    pub source_id: String,
    /// The private folder; it never enters a receipt or a handoff.
    pub root_path: String,
    pub kind: SourceKind,
    pub bound_at: String,
    /// Whether the repository around the open folder holds it too; `false` where that cannot be told.
    pub is_of_open_repository: bool,
    #[serde(skip)]
    #[cfg_attr(test, ts(skip))]
    receipt: Option<SourceReceipt>,
}

/// A recorded folder that is not on the disk. The record is kept, and counts again once it is back.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct GoneProjectSource {
    pub project_slug: String,
    pub root_path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ProjectSourceBindings {
    pub status: ProjectSourceReadStatus,
    pub bindings: Vec<ProjectSourceBinding>,
    /// Never in `bindings`, so a screen that reads only those treats the project as not connected.
    pub gone: Vec<GoneProjectSource>,
}

/// What the caller, which alone may touch the disk outside the vault, found at a recorded folder.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SourceFolderStanding {
    Readable,
    Unreadable,
    Gone,
}

fn is_blank(text: &str) -> bool {
    answer_format::whitespace::trim(text).is_empty()
}

/// A stored receipt no field of which has to be guessed at.
fn trusted_receipt(value: &Value) -> Option<SourceReceipt> {
    if value.get("currentness")?.as_str() != Some("current") {
        return None;
    }
    let receipt = sanitize_receipt(value, value.get("projectSlug")?.as_str()?)?;
    let worded = [
        &receipt.project_slug,
        &receipt.source_id,
        &receipt.source_revision,
        &receipt.source_fingerprint,
        &receipt.graph_hash,
        &receipt.measured_at,
    ];
    let blank_witness = |witness: &Witness| {
        [
            &witness.id,
            &witness.node_slug,
            &witness.role,
            &witness.path,
        ]
        .iter()
        .any(|text| is_blank(text))
    };
    let trusted =
        !worded.iter().any(|text| is_blank(text)) && !receipt.witnesses.iter().any(blank_witness);
    trusted.then_some(receipt)
}

fn trusted_binding(value: &Value) -> Option<ProjectSourceBinding> {
    let text = |key: &str| Some(value.get(key)?.as_str()?.to_string());
    let mut binding = ProjectSourceBinding {
        project_slug: text("projectSlug")?,
        source_id: text("sourceId")?,
        root_path: text("rootPath")?,
        kind: SourceKind::from_word(value.get("kind")?.as_str()?)?,
        bound_at: text("boundAt")?,
        is_of_open_repository: false,
        receipt: None,
    };
    if let Some(stored) = value.get("receipt") {
        let receipt = trusted_receipt(stored)?;
        let same_folder = receipt.project_slug == binding.project_slug
            && receipt.source_id == binding.source_id
            && receipt.source_kind == binding.kind.word();
        binding.receipt = same_folder.then_some(receipt);
        binding.receipt.as_ref()?;
    }
    Some(binding)
}

/// Every binding of the file, or `None` when one of them cannot be trusted.
fn trusted_bindings(text: &str) -> Option<Vec<ProjectSourceBinding>> {
    let state: Value = serde_json::from_str(text).ok()?;
    if state.get("contractVersion")?.as_f64() != Some(f64::from(SOURCE_RECEIPT_VERSION)) {
        return None;
    }
    state
        .get("bindings")?
        .as_array()?
        .iter()
        .map(trusted_binding)
        .collect()
}

fn written_by_newer_atlas(text: &str) -> bool {
    confined_files::written_by_newer_atlas(text, "contractVersion", SOURCE_RECEIPT_VERSION.into())
}

/// Every project's binding, those whose folder `is_gone` apart; a folder that `may_look_at` refuses is
/// asked nothing. One that cannot be trusted makes the file `malformed` with none listed, so no screen
/// works from half of it. O(the file), and one question of the disk per binding.
pub fn read_project_source_bindings(
    vault: &Path,
    may_look_at: impl Fn(&Path) -> bool,
    is_gone: impl Fn(&Path) -> bool,
) -> ProjectSourceBindings {
    let mut read = recorded_bindings(vault);
    let (gone, there) = read
        .bindings
        .into_iter()
        .partition::<Vec<_>, _>(|binding| is_gone(Path::new(&binding.root_path)));
    read.bindings = there;
    for binding in &mut read.bindings {
        let folder = Path::new(&binding.root_path);
        binding.is_of_open_repository =
            may_look_at(folder) && confined_files::is_one_repository(vault, folder, &may_look_at);
    }
    read.gone = gone
        .into_iter()
        .map(|binding| GoneProjectSource {
            project_slug: binding.project_slug,
            root_path: binding.root_path,
        })
        .collect();
    read
}

/// Every binding as the file records it, whether or not its folder is there.
fn recorded_bindings(vault: &Path) -> ProjectSourceBindings {
    let (status, bindings) = match read_source_state_text(vault) {
        SourceStateText::Missing => (ProjectSourceReadStatus::Missing, Vec::new()),
        SourceStateText::Unreadable => (ProjectSourceReadStatus::Unavailable, Vec::new()),
        SourceStateText::Text(text) if text.is_empty() => (ProjectSourceReadStatus::Ok, Vec::new()),
        SourceStateText::Text(text) if written_by_newer_atlas(&text) => {
            (ProjectSourceReadStatus::Newer, Vec::new())
        }
        SourceStateText::Text(text) => match trusted_bindings(&text) {
            Some(bindings) => (ProjectSourceReadStatus::Ok, bindings),
            None => (ProjectSourceReadStatus::Malformed, Vec::new()),
        },
    };
    ProjectSourceBindings {
        status,
        bindings,
        gone: Vec::new(),
    }
}

/// What a receipt, the ontology and the folder add up to, before it is worded for a screen.
struct Judged<'a> {
    cardinality: usize,
    status: ProjectSourceStatus,
    currentness: ProjectSourceCurrentness,
    top_gap: Option<ProjectSourceGap>,
    next_action: ProjectSourceNextAction,
    receipt: Option<&'a SourceReceipt>,
    unread_folder: Option<&'a str>,
}

impl<'a> Judged<'a> {
    fn named(
        cardinality: usize,
        status: ProjectSourceStatus,
        currentness: ProjectSourceCurrentness,
        gap: ProjectSourceGapId,
        action: ProjectSourceActionId,
    ) -> Self {
        Self {
            cardinality,
            status,
            currentness,
            top_gap: Some(ProjectSourceGap {
                id: gap,
                node_slug: None,
            }),
            next_action: ProjectSourceNextAction {
                id: action,
                target: None,
            },
            receipt: None,
            unread_folder: None,
        }
    }

    fn outdated(receipt: &'a SourceReceipt, gap: ProjectSourceGapId) -> Self {
        Self {
            receipt: Some(receipt),
            ..Self::named(
                1,
                ProjectSourceStatus::ReviewRequired,
                ProjectSourceCurrentness::Stale,
                gap,
                ProjectSourceActionId::RemeasureSource,
            )
        }
    }

    /// A recorded folder no walk can reach now. Choosing a folder is the action either way: a
    /// measure of this one could only fail. A gone one counts as no connection, its receipt too.
    fn unread(binding: &'a ProjectSourceBinding, gap: ProjectSourceGapId) -> Self {
        let is_there = gap != ProjectSourceGapId::SourceGone;
        let status = if is_there {
            ProjectSourceStatus::ReviewRequired
        } else {
            ProjectSourceStatus::NotMeasured
        };
        Self {
            receipt: binding.receipt.as_ref().filter(|_| is_there),
            unread_folder: Some(&binding.root_path),
            ..Self::named(
                usize::from(is_there),
                status,
                ProjectSourceCurrentness::Unavailable,
                gap,
                ProjectSourceActionId::ConnectSource,
            )
        }
    }

    /// The receipt's own words. `None` never happens for a trusted receipt: the words were checked
    /// against the vocabulary these enums are.
    fn recorded(receipt: &'a SourceReceipt, currentness: ProjectSourceCurrentness) -> Option<Self> {
        let top_gap = match &receipt.top_gap {
            None => None,
            Some(gap) => Some(ProjectSourceGap {
                id: ProjectSourceGapId::from_word(&gap.id)?,
                node_slug: gap.node_slug.clone(),
            }),
        };
        Some(Self {
            cardinality: 1,
            status: ProjectSourceStatus::from_word(&receipt.status)?,
            currentness,
            top_gap,
            next_action: ProjectSourceNextAction {
                id: ProjectSourceActionId::from_word(&receipt.next_action.id)?,
                target: receipt.next_action.target.clone(),
            },
            receipt: Some(receipt),
            unread_folder: None,
        })
    }

    /// The stored witness the next action asks to repair, when the receipt agrees with itself about
    /// it and both its ends can be opened.
    fn repair_witness(&self) -> Option<&'a Witness> {
        let receipt = self.receipt?;
        let target = self.next_action.target.as_deref()?;
        let asks = self.next_action.id == ProjectSourceActionId::RepairSourcePath
            && self.status == ProjectSourceStatus::ReviewRequired
            && self.currentness != ProjectSourceCurrentness::Stale
            && self.top_gap.as_ref().is_some_and(|gap| {
                gap.id == ProjectSourceGapId::DeclaredSourcePathMissing
                    && gap.node_slug.as_deref() == Some(target)
            });
        if !asks || !is_portable_location(target) {
            return None;
        }
        receipt.witnesses.iter().find(|witness| {
            witness.node_slug == target && !witness.supported && is_portable_location(&witness.path)
        })
    }

    fn handoff(&self, project_slug: &str) -> String {
        let kind = self
            .receipt
            .map_or("unavailable", |receipt| receipt.source_kind.as_str());
        let measured = self
            .receipt
            .map_or("unmeasured", |receipt| receipt.measured_at.as_str());
        let gap = self
            .top_gap
            .as_ref()
            .map_or_else(|| "none".to_string(), |gap| word_of(&gap.id));
        let mut lines = vec![
            "PROJECT SOURCE".to_string(),
            format!("contractVersion: {SOURCE_RECEIPT_VERSION}"),
            format!("projectSlug: {project_slug}"),
            format!("sourceKind: {kind}"),
            format!("status: {}", word_of(&self.status)),
            format!("currentness: {}", word_of(&self.currentness)),
            format!("measuredAt: {measured}"),
            format!("topGap: {gap}"),
            format!("nextAction: {}", word_of(&self.next_action.id)),
        ];
        if let Some(witness) = self.repair_witness() {
            lines.push(format!("nextActionTarget: {}", witness.node_slug));
            lines.push(format!("missingSourcePath: {}", witness.path));
        }
        lines.push(format!("bindingCardinality: {}", self.cardinality));
        lines.join("\n")
    }

    fn view(&self, project_slug: &str) -> ProjectSourceView {
        ProjectSourceView {
            contract_version: SOURCE_RECEIPT_VERSION,
            project_slug: project_slug.to_string(),
            status: self.status,
            currentness: self.currentness,
            measured_at: self.receipt.map(|receipt| receipt.measured_at.clone()),
            top_gap: self.top_gap.clone(),
            next_action: self.next_action.clone(),
            binding_cardinality: self.cardinality,
            source_kind: self
                .receipt
                .and_then(|receipt| SourceKind::from_word(&receipt.source_kind)),
            handoff: self.handoff(project_slug),
        }
    }
}

/// A relative path or slug that means the same on every computer and cannot leave the folder.
fn is_portable_location(value: &str) -> bool {
    !value.is_empty()
        && answer_format::utf16::len(value) <= PORTABLE_LOCATION_MAX_UNITS
        && answer_format::whitespace::trim(value) == value
        && !value.starts_with('~')
        && !value
            .chars()
            .any(|one| matches!(one, '\\' | ':' | '\u{0}'..='\u{1f}' | '\u{7f}'))
        && value
            .split('/')
            .all(|part| !matches!(part, "" | "." | ".."))
}

fn is_probed_source(probe: &SourceProbe, receipt: &SourceReceipt) -> bool {
    probe.source_id == receipt.source_id
        && probe.fingerprint == receipt.source_fingerprint
        && probe.revision == receipt.source_revision
}

/// Judges the project's bindings. `probe` is asked for the bound folder only when it can be read and
/// a stored receipt still matches the ontology, the one case a walk of the folder can decide. While
/// a note cannot be read, whether it matches is open, as it is while the folder cannot be read.
fn judge<'a>(
    bindings: &'a [&ProjectSourceBinding],
    graph: &DeclaredGraph,
    standing: impl FnOnce(&Path) -> SourceFolderStanding,
    probe: impl FnOnce(&Path) -> Option<SourceProbe>,
) -> Judged<'a> {
    use ProjectSourceActionId as Action;
    use ProjectSourceCurrentness as Currentness;
    use ProjectSourceGapId as Gap;
    use ProjectSourceStatus as Status;

    let binding = match bindings {
        [] => {
            return Judged::named(
                0,
                Status::NotMeasured,
                Currentness::Unavailable,
                Gap::SourceUnbound,
                Action::ConnectSource,
            );
        }
        [only] => only,
        many => {
            return Judged::named(
                many.len(),
                Status::Invalid,
                Currentness::Stale,
                Gap::MultipleActiveSources,
                Action::RepairSourceBinding,
            );
        }
    };
    match standing(Path::new(&binding.root_path)) {
        SourceFolderStanding::Gone => return Judged::unread(binding, Gap::SourceGone),
        SourceFolderStanding::Unreadable => return Judged::unread(binding, Gap::SourceUnreadable),
        SourceFolderStanding::Readable => {}
    }
    let Some(receipt) = &binding.receipt else {
        return Judged::named(
            1,
            Status::NeedsEvidence,
            Currentness::Unavailable,
            Gap::ReceiptMissing,
            Action::MeasureSource,
        );
    };
    let currentness = match graph {
        DeclaredGraph::NotesUnread(_) => Currentness::Unavailable,
        DeclaredGraph::Hashed(hash) if *hash != receipt.graph_hash => {
            return Judged::outdated(receipt, Gap::OntologyChanged);
        }
        DeclaredGraph::Hashed(_) => match probe(Path::new(&binding.root_path)) {
            // The folder cannot be read now: a valid receipt stays, and only its currentness is
            // open.
            None => Currentness::Unavailable,
            Some(probe) if is_probed_source(&probe, receipt) => Currentness::Current,
            Some(_) => return Judged::outdated(receipt, Gap::SourceChanged),
        },
    };
    Judged::recorded(receipt, currentness)
        .unwrap_or_else(|| Judged::outdated(receipt, Gap::ReceiptMalformed))
}

fn unread(read_status: ProjectSourceReadStatus, project_slug: &str) -> ProjectSourceReading {
    let judged = Judged::named(
        0,
        ProjectSourceStatus::Invalid,
        ProjectSourceCurrentness::Unavailable,
        ProjectSourceGapId::ReceiptMalformed,
        ProjectSourceActionId::RepairSourceBinding,
    );
    ProjectSourceReading {
        read_status,
        view: judged.view(project_slug),
        repair: None,
        repair_unavailable: false,
        unread_folder: None,
        receipt: None,
    }
}

impl ProjectSourceReading {
    /// The answer where the vault itself cannot be opened.
    #[must_use]
    pub fn unavailable(project_slug: &str) -> Self {
        unread(ProjectSourceReadStatus::Unavailable, project_slug)
    }
}

impl ProjectSourceBindings {
    /// The answer where the vault itself cannot be opened.
    #[must_use]
    pub fn unavailable() -> Self {
        Self {
            status: ProjectSourceReadStatus::Unavailable,
            bindings: Vec::new(),
            gone: Vec::new(),
        }
    }
}

fn reading(
    project_slug: &str,
    read: &ProjectSourceBindings,
    scope: &ProjectSourceScope,
    declared: &DeclaredSource,
    standing: impl FnOnce(&Path) -> SourceFolderStanding,
    probe: impl FnOnce(&Path) -> Option<SourceProbe>,
) -> ProjectSourceReading {
    if matches!(
        read.status,
        ProjectSourceReadStatus::Malformed
            | ProjectSourceReadStatus::Unavailable
            | ProjectSourceReadStatus::Newer
    ) {
        return unread(read.status, project_slug);
    }
    let held: Vec<&ProjectSourceBinding> = read
        .bindings
        .iter()
        .filter(|binding| binding.project_slug == project_slug)
        .collect();
    let mut judged = judge(&held, &declared.graph, standing, probe);
    // The concept must be the only one the slug opens.
    let repair = judged
        .repair_witness()
        .filter(|witness| declared.may_claim(witness) && scope.concepts_at(&witness.node_slug) == 1)
        .map(|witness| ProjectSourceRepair {
            node_slug: witness.node_slug.clone(),
            path: witness.path.clone(),
        });
    let repair_unavailable =
        judged.next_action.id == ProjectSourceActionId::RepairSourcePath && repair.is_none();
    if repair_unavailable && let Some(receipt) = judged.receipt {
        judged = Judged::outdated(receipt, ProjectSourceGapId::ReceiptMalformed);
    }
    ProjectSourceReading {
        read_status: read.status,
        view: judged.view(project_slug),
        repair,
        repair_unavailable,
        unread_folder: judged.unread_folder.map(str::to_string),
        receipt: judged.receipt.cloned(),
    }
}

/// What the screens say of `project_slug`. `standing` says what is at the bound folder and `probe`
/// measures it; each is called at most once.
pub fn read_project_source(
    root: &VaultRoot,
    project_slug: &str,
    scope: &ProjectSourceScope,
    standing: impl FnOnce(&Path) -> SourceFolderStanding,
    probe: impl FnOnce(&Path) -> Option<SourceProbe>,
) -> ProjectSourceReading {
    let read = recorded_bindings(root.path());
    let declared = declared_source(root, project_slug, scope);
    reading(project_slug, &read, scope, &declared, standing, probe)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum ProposalConfidence {
    High,
    Medium,
    /// Under half of what the project declares is there: still the folder to offer first, since
    /// a person reads its path and presses.
    Low,
}

/// The repository around the vault, offered as the project's code. It never binds itself: a person
/// presses.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ProposedProjectSource {
    pub root_path: String,
    pub confidence: ProposalConfidence,
    /// How many of the paths the project declares the folder holds.
    pub witness_summary: ProposalSupport,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ProposalSupport {
    pub total: usize,
    pub supported: usize,
    pub missing: usize,
}

impl From<WitnessSummary> for ProposalSupport {
    fn from(summary: WitnessSummary) -> Self {
        Self {
            total: summary.total,
            supported: summary.supported,
            missing: summary.missing,
        }
    }
}

/// The folder to propose for a project, from a probe of the vault itself, which climbs to the
/// repository around it. A folder without Git is the vault, notes and no code, and is never
/// proposed. One that holds few of the declared paths is offered with that count; while a note
/// cannot be read the count is not known, and nothing is proposed.
pub fn propose_project_source(
    declared: &DeclaredSource,
    project_slug: &str,
    vault_probe: &SourceProbe,
) -> Option<ProposedProjectSource> {
    let is_filesystem_root = vault_probe
        .root_path
        .trim_end_matches(['/', '\\'])
        .is_empty();
    if vault_probe.kind != SourceKind::Git || is_filesystem_root {
        return None;
    }
    let DeclaredGraph::Hashed(graph_hash) = &declared.graph else {
        return None;
    };
    let receipt = mint_source_receipt(&MintInput {
        project_slug,
        graph_hash,
        probe: vault_probe,
        claims: &declared.claims,
        measured_at: "",
    });
    let summary = receipt.witness_summary;
    let confidence = if summary.total == 0 {
        ProposalConfidence::Medium
    } else {
        match answer_format::number::share(summary.supported, summary.total) {
            ratio if ratio >= HIGH_SUPPORT => ProposalConfidence::High,
            ratio if ratio >= MEDIUM_SUPPORT => ProposalConfidence::Medium,
            _ => ProposalConfidence::Low,
        }
    };
    Some(ProposedProjectSource {
        root_path: vault_probe.root_path.clone(),
        confidence,
        witness_summary: summary.into(),
    })
}

/// Why a press changed nothing.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum ProjectSourceFailure {
    SidecarMalformed,
    SidecarNewer,
    SidecarUnavailable,
    MeasurementFailed,
    PersistenceFailed,
}

/// What a press of connect, measure or measure again did.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum ProjectSourceMeasurement {
    Measured {
        reading: Box<ProjectSourceReading>,
    },
    Failed {
        failure: ProjectSourceFailure,
        /// What the screen now says, where the recorded folder itself could not be measured: the
        /// press found out what the screen did not know.
        #[serde(skip_serializing_if = "Option::is_none")]
        #[cfg_attr(test, ts(optional))]
        reading: Option<Box<ProjectSourceReading>>,
    },
}

impl ProjectSourceMeasurement {
    #[must_use]
    pub const fn failed(failure: ProjectSourceFailure) -> Self {
        Self::Failed {
            failure,
            reading: None,
        }
    }
}

/// Measures `chosen`, or the one folder the project is bound to, and replaces the project's binding
/// with it. Nothing is written unless the folder was measured, every note of the project was read
/// and every binding in the file can be trusted; the other projects' bindings are kept as they were
/// found. `standing` is asked only about the recorded folder, when it could not be measured.
pub fn measure_project_source(
    root: &VaultRoot,
    project_slug: &str,
    scope: &ProjectSourceScope,
    chosen: Option<&Path>,
    measured_at: &str,
    standing: impl FnOnce(&Path) -> SourceFolderStanding,
    probe: impl FnOnce(&Path) -> Option<SourceProbe>,
) -> ProjectSourceMeasurement {
    let failed = ProjectSourceMeasurement::failed;
    let stored;
    let folder = if let Some(folder) = chosen {
        folder
    } else {
        stored = recorded_bindings(root.path()).bindings;
        let mut held = stored
            .iter()
            .filter(|binding| binding.project_slug == project_slug);
        match (held.next(), held.next()) {
            (Some(only), None) => Path::new(&only.root_path),
            _ => return failed(ProjectSourceFailure::MeasurementFailed),
        }
    };
    let Some(probe) = probe(folder) else {
        // A folder that is there and would not be walked is one that could not be read.
        let found = |folder: &Path| match standing(folder) {
            SourceFolderStanding::Gone => SourceFolderStanding::Gone,
            _ => SourceFolderStanding::Unreadable,
        };
        return ProjectSourceMeasurement::Failed {
            failure: ProjectSourceFailure::MeasurementFailed,
            reading: chosen.is_none().then(|| {
                Box::new(read_project_source(
                    root,
                    project_slug,
                    scope,
                    found,
                    |_| None,
                ))
            }),
        };
    };
    let declared = declared_source(root, project_slug, scope);
    // Read after the walk, which can take seconds: another project may have been measured since.
    match recorded_bindings(root.path()).status {
        ProjectSourceReadStatus::Malformed => {
            return failed(ProjectSourceFailure::SidecarMalformed);
        }
        ProjectSourceReadStatus::Unavailable => {
            return failed(ProjectSourceFailure::SidecarUnavailable);
        }
        ProjectSourceReadStatus::Newer => {
            return failed(ProjectSourceFailure::SidecarNewer);
        }
        ProjectSourceReadStatus::Ok | ProjectSourceReadStatus::Missing => {}
    }
    let DeclaredGraph::Hashed(graph_hash) = &declared.graph else {
        return failed(ProjectSourceFailure::MeasurementFailed);
    };
    let binding = NewBinding {
        project_slug: project_slug.to_string(),
        source_id: probe.source_id.clone(),
        root_path: probe.root_path.clone(),
        kind: probe.kind.word(),
        bound_at: measured_at.to_string(),
        receipt: mint_source_receipt(&MintInput {
            project_slug,
            graph_hash,
            probe: &probe,
            claims: &declared.claims,
            measured_at,
        }),
    };
    // An empty file holds no binding to lose, though the strict reader of the file calls it damaged.
    let holds_nothing = matches!(
        read_source_state_text(root.path()),
        SourceStateText::Text(text) if text.is_empty()
    );
    if let Err(failure) = write_source_binding(root.path(), &binding, holds_nothing) {
        return failed(match failure {
            BindingWriteFailure::Malformed => ProjectSourceFailure::SidecarMalformed,
            BindingWriteFailure::Newer => ProjectSourceFailure::SidecarNewer,
            BindingWriteFailure::UnsafePath => ProjectSourceFailure::SidecarUnavailable,
            BindingWriteFailure::Persistence => ProjectSourceFailure::PersistenceFailed,
        });
    }
    let read = recorded_bindings(root.path());
    ProjectSourceMeasurement::Measured {
        reading: Box::new(reading(
            project_slug,
            &read,
            scope,
            &declared,
            |_| SourceFolderStanding::Readable,
            |_| Some(probe),
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::source_vocabulary::{SOURCE_ACTION_IDS, SOURCE_GAP_IDS};

    #[test]
    fn every_word_a_receipt_may_hold_is_a_variant_the_screens_know() {
        for word in SOURCE_GAP_IDS {
            assert_eq!(
                ProjectSourceGapId::from_word(word).map(|gap| word_of(&gap)),
                Some(word.to_string())
            );
        }
        for word in SOURCE_ACTION_IDS {
            assert_eq!(
                ProjectSourceActionId::from_word(word).map(|action| word_of(&action)),
                Some(word.to_string())
            );
        }
    }

    #[test]
    fn a_location_a_screen_opens_never_leaves_the_folder() {
        for good in ["src/a.ts", "elements/카드", "README.md"] {
            assert!(is_portable_location(good), "{good}");
        }
        for bad in [
            "", "/etc", "~/a", "a/../b", "a//b", "C:/x", "a\\b", " a", "a\n",
        ] {
            assert!(!is_portable_location(bad), "{bad:?}");
        }
        assert!(!is_portable_location(&"a".repeat(501)));
    }
}
