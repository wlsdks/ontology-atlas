//! One existing document changed by its lines: the core of `patch_concept`, and of every write that
//! sets or removes a frontmatter key of a node it names (a relation, a `why`).

use confined_files::{ConfinedPath, PlanEntry, WritablePath};
use vault_edit::{
    EditRefusal, FieldPatch, KeyChange, NodeFields, Setting, SourceDocument, SourceRefusal,
    check_identity_patch, check_node_identity, edit_frontmatter, fill_missing_uid, patched,
    replace_body, stored_setting,
};

use super::expected_mtime::{modified_ms, require_current};
use super::node_identity::{SessionUids, identity_refusal};
use super::slug_refusal::slug_refusal;
use super::vault_view::VaultView;
use crate::error::ToolError;
use crate::revision::Revision;
use crate::write_checkpoint::Permit;

pub struct Patched {
    pub minted_uid: Option<String>,
    /// Whether the file's bytes changed: a patch that leaves every byte is not written.
    pub changed: bool,
    /// The time the file has now.
    pub modified_ms: Option<f64>,
    /// The revision of the text this patch left, whatever the file holds by the time it is answered.
    pub revision: Revision,
}

/// The node a patch names, as the write read it.
pub struct OpenedNode {
    writable: WritablePath,
    pub source: SourceDocument,
}

impl OpenedNode {
    pub fn open(permit: &Permit<'_>, view: &VaultView<'_>, slug: &str) -> Result<Self, ToolError> {
        let writable = permit
            .write_path(slug)
            .map_err(|error| slug_refusal(&error))?;
        let source = SourceDocument::read(writable.as_confined(), slug)
            .map_err(|refusal| source_refusal(view, slug, refusal))?;
        Ok(Self { writable, source })
    }

    pub fn file(&self) -> &ConfinedPath {
        self.writable.as_confined()
    }
}

pub fn source_refusal(view: &VaultView<'_>, slug: &str, refusal: SourceRefusal) -> ToolError {
    match refusal {
        SourceRefusal::Missing(_) => view.not_found("Doc not found", slug, false),
        other => ToolError::failed(other.to_string()),
    }
}

/// A line edit refused: an unclosed frontmatter is the file's fault, not the caller's.
pub fn edit_refusal(refusal: EditRefusal) -> ToolError {
    ToolError::failed(refusal.to_string())
}

/// The changes a patch makes to the lines of a file: `null` removes a key, anything else sets it.
fn key_changes(patch: &FieldPatch, minted_uid: Option<&str>) -> Vec<KeyChange> {
    let mut changes: Vec<KeyChange> = patch
        .iter()
        .map(|(key, value)| match value {
            Setting::Null => KeyChange::remove(key.clone()),
            other => KeyChange::set(key.clone(), stored_setting(key, other.clone())),
        })
        .collect();
    if let Some(uid) = minted_uid {
        changes.push(KeyChange::set("uid", Setting::text(uid)));
    }
    changes
}

/// A change to one document that is checked and made into the text it will have, but not yet
/// written: a batch plans each of its patches before any of them is applied.
pub struct PlannedPatch {
    entry: PlanEntry,
    file: ConfinedPath,
    pub minted_uid: Option<String>,
    /// The patched text is the file's text as read.
    pub unchanged: bool,
    /// The revision of the patched text.
    pub revision: Revision,
}

impl PlannedPatch {
    /// The step to apply, and the file it changes, whose time is read once it has.
    pub fn into_parts(self) -> (PlanEntry, ConfinedPath) {
        (self.entry, self.file)
    }
}

/// The change `patch` and `body` make to `opened`, whose guard the caller has checked.
pub fn plan_patch(
    view: &VaultView<'_>,
    slug: &str,
    opened: OpenedNode,
    patch: &FieldPatch,
    body: Option<&str>,
) -> Result<PlannedPatch, ToolError> {
    let OpenedNode { writable, source } = opened;
    let previous = NodeFields::from_frontmatter(source.document.frontmatter());
    check_identity_patch(&previous, patch).map_err(|refusal| identity_refusal(&refusal))?;
    let mut next = patched(&previous, patch);
    let minted_uid = fill_missing_uid(&previous, &mut next, &SessionUids);
    check_node_identity(view.documents(), slug, &next)
        .map_err(|refusal| identity_refusal(&refusal))?;
    let mut text = edit_frontmatter(&source.raw, &key_changes(patch, minted_uid.as_deref()))
        .map_err(edit_refusal)?;
    if let Some(body) = body {
        text = replace_body(&text, body).map_err(edit_refusal)?;
    }
    let file = writable.as_confined().clone();
    let unchanged = text == source.raw;
    let revision = Revision::of(text.as_bytes());
    let entry = PlanEntry::write(writable, text)
        .expecting_text(source.raw)
        .expecting_modified(source.modified);
    Ok(PlannedPatch {
        entry,
        file,
        minted_uid,
        unchanged,
        revision,
    })
}

/// Applies planned patches all or nothing, refusing a file reserved for a person.
pub fn apply_patches(permit: &Permit<'_>, planned: Vec<PlanEntry>) -> Result<(), ToolError> {
    permit
        .apply(
            planned,
            confined_files::Reservations::Refuse(&|path, text| {
                vault_edit::reservation_in(path, text)
            }),
        )
        .map(|_| ())
}

/// A patch whose only guard is a time: the relation tools and `finalize_project_meaning`, which change
/// the items or the section they name and keep the rest of the file.
pub fn patch_document(
    permit: &Permit<'_>,
    view: &VaultView<'_>,
    slug: &str,
    patch: &FieldPatch,
    body: Option<&str>,
    expected_mtime: Option<f64>,
) -> Result<Patched, ToolError> {
    let opened = OpenedNode::open(permit, view, slug)?;
    require_current(permit, slug, expected_mtime, opened.file(), &opened.source)?;
    write_patch(permit, plan_patch(view, slug, opened, patch, body)?)
}

/// Applies one planned patch, unless it leaves every byte as it was.
pub fn write_patch(permit: &Permit<'_>, planned: PlannedPatch) -> Result<Patched, ToolError> {
    let revision = planned.revision;
    let minted_uid = planned.minted_uid.clone();
    let changed = !planned.unchanged;
    let (entry, file) = planned.into_parts();
    if changed {
        apply_patches(permit, vec![entry])?;
    }
    Ok(Patched {
        minted_uid,
        changed,
        modified_ms: modified_ms(&file),
        revision,
    })
}
