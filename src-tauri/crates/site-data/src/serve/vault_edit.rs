//! The faked runtime's answer to the editor's saves, made by the `vault-edit` editor entries the
//! app's commands call. The caller holds the folder, so a line carries the note's text and time,
//! and for a rename or a kind change every note of the folder; the answer names each text to write
//! and the reply the app's command gives a screen.
//!
//! ```text
//! {"command":"vault_edit_frontmatter","slug":"elements/a","text":"…","modifiedMs":…,"updates":[…],"expectedModifiedMs":…,"moveReferrers":true,"files":{"domains/b.md":"…"}}
//! {"command":"vault_edit_body","slug":"elements/a","text":"…","modifiedMs":…,"body":"…","expectedText":"…"}
//! {"command":"vault_edit_new_file","node":{"kind":"element","title":"A"},"uid":"…","taken":false}
//! {"command":"vault_edit_rename","oldSlug":"elements/a","newSlug":"elements/b","text":"…","modifiedMs":…,"taken":false,"updates":[],"moveReferrers":true,"files":{…}}
//! {"command":"vault_edit_slug","title":"Pay: by card","kind":"capability"}
//! {"command":"vault_edit_text","text":"…","updates":[…]}
//! {"command":"vault_edit_moved_text","text":"…","oldSlug":"elements/a","newSlug":"elements/b","updates":[]}
//! {"command":"vault_edit_description","text":"…","description":"Returns money."}
//! {"command":"vault_edit_evidence_mark","text":"…","commit":"0f1e…"}
//! {"command":"vault_edit_patch_preview","text":"…","updates":[…],"body":null}
//! ```
//!
//! `files` maps each note's path (`domains/b.md`) to its text and holds the edited note too. A
//! save answers `{"texts":{"elements/a":"…"},"removed":null,"reply":{"written":[…],"referrers":[…]}}`.

use std::collections::BTreeMap;
use std::path::Path;

use confined_files::{ModifiedTime, VaultConflict, VaultRoot};
use serde::{Deserialize, Serialize};
use vault_document::{Document, DocumentCache, LoadedDocument, LoadedVault, ReferenceIndex};
use vault_edit::{
    EditorAlongside, EditorIdentityError, EditorNewNode, EditorRelation, FieldPatch, KeyChange,
    NodeFields, NodeUids, PreviewRefusal, Redirect, Setting, editor_alongside, editor_as_own_note,
    editor_check_patch, editor_describe, editor_edit_frontmatter, editor_given_uid,
    editor_identify, editor_identity_error, editor_kind_change, editor_moved_self, editor_new_node,
    editor_new_slug, editor_plan_redirect, editor_replace_body, editor_slug, in_shape_of,
    keep_relations_of_moved_note, mark_evidence_checked, preview_patch, with_person_answer,
};

/// The files of a line could not be laid out to be read.
const FOLDER_FAILED: &str = "folder-failed";

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum MemberValue {
    Flag(bool),
    Number(f64),
    Text(String),
}

#[derive(Debug, Deserialize)]
struct MapMember {
    key: String,
    value: MemberValue,
}

#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum KeyValue {
    Removed(()),
    Flag(bool),
    Number(f64),
    Text(String),
    Texts(Vec<String>),
    Map(Vec<MapMember>),
}

#[derive(Debug, Deserialize)]
pub(super) struct KeyUpdate {
    key: String,
    value: KeyValue,
}

fn changes_of(updates: &[KeyUpdate]) -> Vec<KeyChange> {
    let member = |value: &MemberValue| match value {
        MemberValue::Flag(flag) => Setting::Bool(*flag),
        MemberValue::Number(number) => Setting::Number(*number),
        MemberValue::Text(text) => Setting::text(text),
    };
    updates
        .iter()
        .map(|update| {
            let value = match &update.value {
                KeyValue::Removed(()) => return KeyChange::remove(update.key.clone()),
                KeyValue::Flag(flag) => Setting::Bool(*flag),
                KeyValue::Number(number) => Setting::Number(*number),
                KeyValue::Text(text) => Setting::text(text),
                KeyValue::Texts(items) => Setting::texts(items.iter().cloned()),
                KeyValue::Map(members) => Setting::Map(
                    members
                        .iter()
                        .map(|entry| (entry.key.clone(), member(&entry.value)))
                        .collect(),
                ),
            };
            KeyChange::set(update.key.clone(), value)
        })
        .collect()
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct MovedListEntry {
    reference: String,
    from: String,
    to: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct KeptListEntry {
    reference: String,
    key: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ReferrerOutcome {
    slug: String,
    moved: Vec<MovedListEntry>,
    kept: Vec<KeptListEntry>,
    failed: bool,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct EditReply {
    written: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    text: Option<String>,
    referrers: Vec<ReferrerOutcome>,
}

/// What the caller writes, and the reply the app's command gives.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Saved {
    /// Each note to write, by slug, with its new text.
    texts: BTreeMap<String, String>,
    /// The note a rename takes away.
    removed: Option<String>,
    reply: EditReply,
}

/// A preview keeps the reply's referrers and writes nothing.
fn previewed(mut saved: Saved, preview: bool) -> Saved {
    if preview {
        saved.texts.clear();
        saved.removed = None;
        saved.reply.written.clear();
        saved.reply.text = None;
    }
    saved
}

fn conflict(slug: &str, expected_ms: Option<f64>, current_ms: f64) -> String {
    VaultConflict {
        slug: format!("{slug}.md"),
        expected_modified: expected_ms.map(ModifiedTime::from_milliseconds),
        current_modified: Some(ModifiedTime::from_milliseconds(current_ms)),
    }
    .to_string()
}

fn check_version(slug: &str, expected_ms: Option<f64>, current_ms: f64) -> Result<(), String> {
    match expected_ms {
        Some(expected) if expected.floor() != current_ms.floor() => {
            Err(conflict(slug, Some(expected), current_ms))
        }
        _ => Ok(()),
    }
}

fn fields_of(text: &str) -> NodeFields {
    NodeFields::from_frontmatter(Document::from_text(text).frontmatter())
}

/// The sent notes laid out in a private folder, read as the app reads its folder. The folder lives
/// as long as the documents are used: a plan reads each referrer from it again.
fn documents_of(
    files: &BTreeMap<String, String>,
) -> Result<(tempfile::TempDir, Vec<LoadedDocument>), String> {
    let folder = tempfile::tempdir().map_err(|_| FOLDER_FAILED.to_string())?;
    for (relative, text) in files {
        let relative = Path::new(relative);
        if relative.is_absolute()
            || relative
                .components()
                .any(|part| !matches!(part, std::path::Component::Normal(_)))
        {
            return Err(FOLDER_FAILED.to_string());
        }
        let path = folder.path().join(relative);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|_| FOLDER_FAILED.to_string())?;
        }
        std::fs::write(&path, text).map_err(|_| FOLDER_FAILED.to_string())?;
    }
    let root = VaultRoot::open(folder.path()).map_err(|_| FOLDER_FAILED.to_string())?;
    let documents = LoadedVault::load(&root, &DocumentCache::new())
        .map(|loaded| loaded.documents().to_vec())
        .map_err(|_| FOLDER_FAILED.to_string())?;
    Ok((folder, documents))
}

/// The uid the caller minted for a note that has none, as the app would mint it.
struct SentUid<'a>(&'a str);

impl NodeUids for SentUid<'_> {
    fn mint(&self) -> String {
        self.0.to_string()
    }
}

fn identified(
    slug: &str,
    before: Option<&str>,
    after: String,
    sent: &SentUid<'_>,
    files: &BTreeMap<String, String>,
) -> Result<String, String> {
    let others = || documents_of(files).map(|(_folder, documents)| documents);
    editor_identify(slug, before, after, sent, others).map_err(|error| match error {
        EditorIdentityError::Refused(refusal) => editor_identity_error(&refusal),
        EditorIdentityError::OthersUnread(words) => words,
    })
}

/// Every referrer the editor's plan rewrites; a referrer the plan could not rewrite is failed.
fn moved_referrers(
    documents: &[LoadedDocument],
    from: &str,
    to: &str,
    kind: Option<&str>,
    saved: &mut Saved,
) {
    let plan = editor_plan_redirect(documents, from, to, kind);
    for referrer in plan.referrers {
        let slug = referrer.source.slug.clone();
        if referrer.text != referrer.source.raw {
            saved.texts.insert(slug.clone(), referrer.text);
            saved.reply.written.push(slug.clone());
        }
        saved.reply.referrers.push(ReferrerOutcome {
            slug,
            moved: referrer
                .moved
                .iter()
                .map(|entry| MovedListEntry {
                    reference: entry.reference.clone(),
                    from: entry.from.to_string(),
                    to: entry.to.to_string(),
                })
                .collect(),
            kept: referrer
                .kept
                .iter()
                .map(|entry| KeptListEntry {
                    reference: entry.reference.clone(),
                    key: entry.key.clone(),
                })
                .collect(),
            failed: false,
        });
    }
    saved
        .reply
        .referrers
        .extend(plan.failed.into_iter().map(|slug| ReferrerOutcome {
            slug,
            moved: Vec::new(),
            kept: Vec::new(),
            failed: true,
        }));
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct RelationSide {
    relation: String,
    target: String,
    target_kind: Option<String>,
}

/// A relation written with the keys: `to` replacing `from`, or `from` alone removed.
#[derive(Debug, Default, Deserialize)]
pub(super) struct RelationRequest {
    from: Option<RelationSide>,
    to: Option<RelationSide>,
    why: Option<String>,
}

#[derive(Debug, Deserialize)]
pub(super) struct HeadingRename {
    previous: String,
    next: String,
}

fn alongside<'a>(
    relation: Option<&'a RelationRequest>,
    heading: Option<&'a HeadingRename>,
) -> EditorAlongside<'a> {
    let side = |side: &'a RelationSide| EditorRelation {
        relation: &side.relation,
        target: &side.target,
        target_kind: side.target_kind.as_deref(),
    };
    EditorAlongside {
        relation_from: relation.and_then(|request| request.from.as_ref()).map(side),
        relation_to: relation.and_then(|request| request.to.as_ref()).map(side),
        why: relation
            .and_then(|request| request.why.as_deref())
            .unwrap_or(""),
        heading: heading.map(|rename| (rename.previous.as_str(), rename.next.as_str())),
    }
}

/// What a `vault_edit_frontmatter` line carries.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct FrontmatterAsked {
    slug: String,
    text: String,
    modified_ms: f64,
    updates: Vec<KeyUpdate>,
    expected_modified_ms: Option<f64>,
    #[serde(default)]
    uid: String,
    #[serde(default)]
    move_referrers: bool,
    #[serde(default)]
    files: BTreeMap<String, String>,
    relation: Option<RelationRequest>,
    heading: Option<HeadingRename>,
    /// Plans and writes nothing: the reply names the referrers and what each would get.
    #[serde(default)]
    preview: bool,
}

pub(super) fn frontmatter(asked: &FrontmatterAsked) -> Result<Saved, String> {
    check_version(&asked.slug, asked.expected_modified_ms, asked.modified_ms)?;
    let changes = changes_of(&asked.updates);
    editor_check_patch(&fields_of(&asked.text), &changes)
        .map_err(|refusal| editor_identity_error(&refusal))?;
    let along = alongside(asked.relation.as_ref(), asked.heading.as_ref());
    let read = asked
        .relation
        .is_some()
        .then(|| documents_of(&asked.files))
        .transpose()?;
    let documents = read
        .as_ref()
        .map_or(&[][..], |(_folder, documents)| documents);
    let notes = ReferenceIndex::new(documents);
    let edited = editor_edit_frontmatter(&asked.text, &changes);
    let after = editor_alongside(&notes, edited, &along)
        .map_err(|refusal| format!("edit-refused: {refusal}"))?;
    let mut saved = Saved::default();
    if after == asked.text {
        return Ok(saved);
    }
    let after = identified(
        &asked.slug,
        Some(&asked.text),
        after,
        &SentUid(&asked.uid),
        &asked.files,
    )?;
    let kind = asked
        .move_referrers
        .then(|| editor_kind_change(&asked.text, &changes))
        .flatten();
    saved.reply.text = Some(after.clone());
    saved.texts.insert(asked.slug.clone(), after);
    saved.reply.written.push(asked.slug.clone());
    if let Some(kind) = kind {
        let (_folder, documents) = documents_of(&asked.files)?;
        moved_referrers(
            &documents,
            &asked.slug,
            &asked.slug,
            Some(&kind),
            &mut saved,
        );
    }
    Ok(previewed(saved, asked.preview))
}

/// What a `vault_edit_body` line carries.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct BodyAsked {
    slug: String,
    text: String,
    modified_ms: f64,
    body: String,
    expected_text: Option<String>,
    #[serde(default)]
    uid: String,
    #[serde(default)]
    files: BTreeMap<String, String>,
}

pub(super) fn body(asked: BodyAsked) -> Result<Saved, String> {
    if asked.expected_text.as_ref().is_some_and(|expected| {
        expected.trim_start_matches('\u{FEFF}') != asked.text.trim_start_matches('\u{FEFF}')
    }) {
        return Err(conflict(&asked.slug, None, asked.modified_ms));
    }
    let after = editor_replace_body(&asked.text, &asked.body);
    let mut saved = Saved::default();
    if after != asked.text {
        let after = editor_given_uid(
            &asked.slug,
            Some(&asked.text),
            after,
            &SentUid(&asked.uid),
            || documents_of(&asked.files).map(|(_folder, documents)| documents),
        )?;
        saved.reply.text = Some(after.clone());
        saved.texts.insert(asked.slug.clone(), after);
        saved.reply.written.push(asked.slug);
    }
    Ok(saved)
}

#[derive(Debug, Deserialize)]
pub(super) struct DisplayName {
    locale: String,
    name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct NewNodeRequest {
    kind: String,
    title: String,
    domain: Option<String>,
    #[serde(default)]
    display_names: Vec<DisplayName>,
    created_by: Option<String>,
    description: Option<String>,
    slug: Option<String>,
    #[serde(default)]
    keys: Vec<KeyUpdate>,
}

/// What a `vault_edit_new_file` line carries; the caller mints the uid the app would.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct NewFileAsked {
    node: NewNodeRequest,
    uid: String,
    /// A note is already at the address the title gives.
    #[serde(default)]
    taken: bool,
}

#[derive(Debug, Serialize)]
pub(super) struct NewFile {
    slug: String,
    text: String,
}

pub(super) fn new_file(asked: NewFileAsked) -> Result<NewFile, String> {
    let keys = changes_of(&asked.node.keys);
    let node = EditorNewNode {
        kind: asked.node.kind,
        title: asked.node.title,
        domain: asked.node.domain,
        display_names: asked
            .node
            .display_names
            .into_iter()
            .map(|display| (display.locale, display.name))
            .collect(),
        created_by: asked.node.created_by,
        description: asked.node.description,
        slug: asked.node.slug,
    };
    let made = editor_new_node(&node, &asked.uid)
        .map_err(|refusal| format!("invalid-title: {refusal}"))?;
    if asked.taken {
        return Err(format!(
            "already-exists: Document already exists: \"{}\"",
            made.slug
        ));
    }
    editor_check_patch(&fields_of(&made.text), &keys)
        .map_err(|refusal| editor_identity_error(&refusal))?;
    Ok(NewFile {
        slug: made.slug,
        text: editor_edit_frontmatter(&made.text, &keys),
    })
}

/// What a `vault_edit_rename` line carries.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct RenameAsked {
    old_slug: String,
    new_slug: String,
    text: String,
    modified_ms: f64,
    /// A note is already at the new address.
    #[serde(default)]
    taken: bool,
    #[serde(default)]
    updates: Vec<KeyUpdate>,
    expected_modified_ms: Option<f64>,
    #[serde(default)]
    uid: String,
    #[serde(default)]
    move_referrers: bool,
    #[serde(default)]
    files: BTreeMap<String, String>,
    #[serde(default)]
    preview: bool,
}

pub(super) fn rename(asked: RenameAsked) -> Result<Saved, String> {
    let mut saved = Saved::default();
    if asked.old_slug == asked.new_slug {
        return Ok(saved);
    }
    if asked.old_slug.to_lowercase() == asked.new_slug.to_lowercase() {
        return Err(format!(
            "case-only-rename: Case-only rename is not supported: \"{}\" → \"{}\"",
            asked.old_slug, asked.new_slug
        ));
    }
    if asked.taken {
        return Err(format!(
            "already-exists: Document already exists: \"{}\"",
            asked.new_slug
        ));
    }
    check_version(
        &asked.old_slug,
        asked.expected_modified_ms,
        asked.modified_ms,
    )?;
    let changes = changes_of(&asked.updates);
    editor_check_patch(&fields_of(&asked.text), &changes)
        .map_err(|refusal| editor_identity_error(&refusal))?;
    let read = if asked.move_referrers {
        Some(documents_of(&asked.files)?)
    } else {
        None
    };
    let kept = match &read {
        Some((_folder, documents)) => keep_relations_of_moved_note(
            &asked.text,
            documents,
            &Redirect::of_move(&asked.old_slug, &asked.new_slug),
        )
        .map_err(|refusal| format!("edit-refused: {refusal}"))?,
        None => asked.text.clone(),
    };
    let after = editor_moved_self(&kept, &asked.old_slug, &asked.new_slug, &changes);
    let after = identified(
        &asked.new_slug,
        Some(&asked.text),
        after,
        &SentUid(&asked.uid),
        &asked.files,
    )?;
    let kind = editor_kind_change(&asked.text, &changes);
    saved.texts.insert(asked.new_slug.clone(), after);
    saved.removed = Some(asked.old_slug.clone());
    if let Some((_folder, documents)) = &read {
        moved_referrers(
            documents,
            &asked.old_slug,
            &asked.new_slug,
            kind.as_deref(),
            &mut saved,
        );
    }
    saved.reply.written.insert(0, asked.new_slug);
    Ok(previewed(saved, asked.preview))
}

/// What a `vault_edit_slug` line carries.
#[derive(Debug, Deserialize)]
pub(super) struct SlugAsked {
    title: String,
    kind: Option<String>,
}

pub(super) fn slug(asked: SlugAsked) -> Result<String, String> {
    match asked.kind {
        Some(kind) => editor_new_slug(&kind, &asked.title)
            .map_err(|refusal| format!("invalid-title: {refusal}")),
        None => Ok(editor_slug(&asked.title)),
    }
}

/// What a `vault_edit_text` line carries: a text a screen holds and the keys to set.
#[derive(Debug, Deserialize)]
pub(super) struct TextAsked {
    text: String,
    updates: Vec<KeyUpdate>,
}

pub(super) fn text(asked: &TextAsked) -> Result<String, String> {
    let changes = changes_of(&asked.updates);
    editor_check_patch(&fields_of(&asked.text), &changes)
        .map_err(|refusal| editor_identity_error(&refusal))?;
    Ok(editor_edit_frontmatter(&asked.text, &changes))
}

/// What a `vault_edit_check_text` line carries; `files` are the folder's notes by path.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct CheckTextAsked {
    slug: String,
    text: String,
    before: Option<String>,
    #[serde(default)]
    as_own_note: bool,
    #[serde(default)]
    uid: String,
    #[serde(default)]
    files: BTreeMap<String, String>,
}

pub(super) fn check_text(asked: &CheckTextAsked) -> Result<String, String> {
    let before = asked.before.as_deref();
    let mut text = asked.text.clone();
    if asked.as_own_note {
        text = editor_as_own_note(&asked.slug, text, || {
            documents_of(&asked.files).map(|(_folder, documents)| documents)
        })?;
    }
    let saved = identified(
        &asked.slug,
        before,
        text,
        &SentUid(&asked.uid),
        &asked.files,
    )?;
    Ok(in_shape_of(before.unwrap_or_default(), saved))
}

/// What a `vault_edit_moved_text` line carries.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct MovedTextAsked {
    text: String,
    old_slug: String,
    new_slug: String,
    updates: Vec<KeyUpdate>,
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "its signature matches the functions it stands beside, which can fail"
)]
pub(super) fn moved_text(asked: &MovedTextAsked) -> Result<String, String> {
    Ok(editor_moved_self(
        &asked.text,
        &asked.old_slug,
        &asked.new_slug,
        &changes_of(&asked.updates),
    ))
}

/// What a `vault_edit_description` line carries.
#[derive(Debug, Deserialize)]
pub(super) struct DescriptionAsked {
    text: String,
    description: String,
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "its signature matches the functions it stands beside, which can fail"
)]
pub(super) fn description(asked: &DescriptionAsked) -> Result<String, String> {
    Ok(editor_describe(&asked.text, &asked.description))
}

/// What a `vault_answered_text` line carries.
#[derive(Debug, Deserialize)]
pub(super) struct AnswerAsked {
    text: String,
    question: Option<String>,
    answer: String,
    date: String,
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "its signature matches the functions it stands beside, which can fail"
)]
pub(super) fn answer(asked: &AnswerAsked) -> Result<Option<String>, String> {
    Ok(with_person_answer(
        &asked.text,
        asked.question.as_deref(),
        &asked.answer,
        &asked.date,
    ))
}

/// What a `vault_edit_evidence_mark` line carries.
#[derive(Debug, Deserialize)]
pub(super) struct EvidenceMarkAsked {
    text: String,
    commit: String,
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "its signature matches the functions it stands beside, which can fail"
)]
pub(super) fn evidence_mark(asked: &EvidenceMarkAsked) -> Result<Option<String>, String> {
    Ok(mark_evidence_checked(&asked.text, &asked.commit))
}

/// What a `vault_edit_patch_preview` line carries.
#[derive(Debug, Deserialize)]
pub(super) struct PatchPreviewAsked {
    text: String,
    updates: Vec<KeyUpdate>,
    body: Option<String>,
}

pub(super) fn patch_preview(asked: &PatchPreviewAsked) -> Result<String, String> {
    let patch: FieldPatch = changes_of(&asked.updates)
        .into_iter()
        .map(|change| match change {
            KeyChange::Set { key, value } => (key, value),
            KeyChange::Remove { key } => (key, Setting::Null),
        })
        .collect();
    preview_patch(&asked.text, &patch, asked.body.as_deref()).map_err(|refusal| {
        let code = match refusal {
            PreviewRefusal::UidMissing | PreviewRefusal::Identity(_) => "identity-uid",
            PreviewRefusal::Edit(_) => "edit-refused",
        };
        format!("{code}: {refusal}")
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line<T: for<'de> Deserialize<'de>>(text: &str) -> T {
        serde_json::from_str(text).expect("a line")
    }

    #[test]
    fn a_save_answers_the_text_to_write_and_the_app_s_reply() {
        let saved = frontmatter(&line(
            r#"{"slug":"elements/a","text":"---\nuid: 0f1e2d3c-4b5a-4678-9abc-def012345678\nkind: element\ntitle: A\n---\n","modifiedMs":5,"updates":[{"key":"title","value":"B"}]}"#,
        ))
        .expect("saves");
        assert_eq!(
            saved.texts["elements/a"],
            "---\nuid: 0f1e2d3c-4b5a-4678-9abc-def012345678\nkind: element\ntitle: B\n---\n"
        );
        assert_eq!(saved.reply.written, ["elements/a"]);
        assert_eq!(saved.reply.text.as_ref(), saved.texts.get("elements/a"));
        let refused = frontmatter(&line(
            r#"{"slug":"elements/a","text":"---\nkind: element\n---\n","modifiedMs":5,"updates":[],"expectedModifiedMs":4}"#,
        ))
        .expect_err("an older version");
        assert!(refused.starts_with("Vault conflict"), "{refused}");
    }

    #[test]
    fn a_rename_moves_its_referrers_from_the_sent_folder() {
        let saved = rename(line(
            r#"{"oldSlug":"elements/a","newSlug":"elements/b","text":"---\nuid: 0f1e2d3c-4b5a-4678-9abc-def012345678\nslug: elements/a\nkind: element\n---\n","modifiedMs":1,
               "moveReferrers":true,"files":{"elements/a.md":"---\nuid: 0f1e2d3c-4b5a-4678-9abc-def012345678\nslug: elements/a\nkind: element\n---\n",
               "domains/d.md":"---\nuid: 1f1e2d3c-4b5a-4678-9abc-def012345678\nkind: domain\nelements: [elements/a]\n---\n"}}"#,
        ))
        .expect("renames");
        assert_eq!(saved.removed.as_deref(), Some("elements/a"));
        assert_eq!(
            saved.texts["elements/b"],
            "---\nuid: 0f1e2d3c-4b5a-4678-9abc-def012345678\nslug: elements/b\nkind: element\n---\n"
        );
        assert_eq!(
            saved.texts["domains/d"],
            "---\nuid: 1f1e2d3c-4b5a-4678-9abc-def012345678\nkind: domain\nelements: [elements/b]\n---\n"
        );
        assert_eq!(saved.reply.written, ["elements/b", "domains/d"]);
    }

    #[test]
    fn a_new_note_and_a_slug_follow_the_editor_s_rule() {
        let made = new_file(line(
            r#"{"node":{"kind":"element","title":"Card form"},"uid":"0f1e2d3c-4b5a-4678-9abc-def012345678"}"#,
        ))
        .expect("made");
        assert_eq!(made.slug, "elements/card-form");
        assert_eq!(
            slug(line(r#"{"title":"결제 흐름"}"#)),
            Ok("결제-흐름".to_string())
        );
    }
}
