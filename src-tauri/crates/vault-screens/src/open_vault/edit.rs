//! The editor's saves through `vault-edit`: a frontmatter patch, a body, a new note, a rename with
//! its referrers, and the editor's slug rule. Each save reads the note, checks the version the
//! person saw and the note's identity, makes the new text with `vault-edit`'s editor entries and
//! writes it through the person's writer, which checks the bytes again at its rename and lets
//! undo see the write. The `human_decides` reservation is an agent's rule and is not read here.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

mod protocol;

#[cfg(test)]
mod bindings_tests;
#[cfg(test)]
mod meanwhile_tests;
#[cfg(test)]
mod tests;

use confined_files::VaultRoot;
use vault_document::{Document, DocumentCache, LoadedDocument, LoadedVault, ReferenceIndex};
use vault_edit::{
    EditorAlongside, EditorIdentityError, EditorNewNodeRefusal, FieldPatch, KeyChange, NodeFields,
    NodeUids, PreviewRefusal, Setting, check_node_identity, editor_alongside, editor_as_own_note,
    editor_check_patch, editor_describe, editor_edit_frontmatter, editor_given_uid,
    editor_identify, editor_identity_error, editor_kind_change, editor_moved_self, editor_new_node,
    editor_new_slug, editor_plan_redirect, editor_replace_body, editor_slug, in_shape_of,
    mark_evidence_checked, preview_patch,
};

use self::protocol::{
    EditErrorCode, EditReply, HeadingRename, KeptListEntry, KeyUpdate, MovedListEntry,
    NewFileReply, NewNodeRequest, ReferrerOutcome, RelationRequest, alongside,
};
use super::session::HeldFolders;
use command_pool::run_blocking;
use granted_vault::{
    EditOf, GrantedVault, SaveOver, changed_on_disk, normalize_relative_path,
    remove_vault_entry_checked, write_moved_vault_text_file, write_vault_text_file_checked,
};
use work_tickets::{ConceptUid, WithoutUids};

type OlderTickets = tauri::async_runtime::JoinHandle<Result<WithoutUids, String>>;

/// A note as the save read it.
struct ReadNote {
    text: String,
    modified_ms: i64,
}

fn relative_path(slug: &str) -> Result<String, String> {
    let relative = format!("{slug}.md");
    normalize_relative_path(&relative)?;
    Ok(relative)
}

fn open_vault(root_path: &str) -> Result<VaultRoot, String> {
    GrantedVault::named(root_path)?
        .open()
        .map_err(|error| error.to_string())
}

/// The note's text and the time of that very version; `None` when nothing is at the address.
fn read_note(vault: &VaultRoot, slug: &str) -> Result<Option<ReadNote>, String> {
    let relative = relative_path(slug)?;
    let file = vault
        .confined_file(std::path::Path::new(&relative))
        .ok_or_else(|| String::from("resolved path must stay inside the selected vault"))?;
    let Some(snapshot) = file.read_snapshot().map_err(|error| error.to_string())? else {
        return Ok(None);
    };
    let modified_ms = snapshot.stamp.modified_whole_milliseconds();
    let text = String::from_utf8(snapshot.bytes)
        .map_err(|_| String::from("stream did not contain valid UTF-8"))?;
    #[cfg(test)]
    granted_vault::may_change(&vault.path().to_string_lossy());
    Ok(Some(ReadNote { text, modified_ms }))
}

/// Whether a screen's text is the note's; the page's reader drops the byte order mark.
fn is_same_text(seen: &str, held: &str) -> bool {
    const MARK: char = '\u{FEFF}';
    seen.strip_prefix(MARK).unwrap_or(seen) == held.strip_prefix(MARK).unwrap_or(held)
}

fn missing(slug: &str) -> String {
    format!("Local vault: no file for \"{slug}\"")
}

/// The conflict sentence the WebView turns into its conflict error, as the writer words it.
fn conflict(slug: &str, expected_ms: Option<f64>, current_ms: Option<i64>) -> String {
    changed_on_disk(&format!("{slug}.md"), expected_ms, current_ms).to_string()
}

/// Refuses a note changed since the version the person saw, by its time in whole milliseconds.
fn check_version(slug: &str, of: EditOf, note: &ReadNote) -> Result<(), String> {
    match of {
        EditOf::SeenAt(expected) if !of.is_made_from(note.modified_ms) => {
            Err(conflict(slug, Some(expected), Some(note.modified_ms)))
        }
        EditOf::SeenAt(_) | EditOf::Preview => Ok(()),
    }
}

fn fields_of(text: &str) -> NodeFields {
    NodeFields::from_frontmatter(Document::from_text(text).frontmatter())
}

struct FreshUids;

impl NodeUids for FreshUids {
    fn mint(&self) -> String {
        uuid::Uuid::new_v4().to_string()
    }
}

/// `after` as it is saved over `before`, by the rule of [`editor_identify`].
fn identified(
    vault: &VaultRoot,
    slug: &str,
    before: Option<&str>,
    after: String,
) -> Result<String, String> {
    editor_identify(slug, before, after, &FreshUids, || load_documents(vault)).map_err(|error| {
        match error {
            EditorIdentityError::Refused(refusal) => editor_identity_error(&refusal),
            EditorIdentityError::OthersUnread(words) => words,
        }
    })
}

/// Every note that can be read; one that cannot (not UTF-8, say) holds no identity a reader sees.
fn load_documents(vault: &VaultRoot) -> Result<Vec<LoadedDocument>, String> {
    LoadedVault::load_readable(vault, &DocumentCache::new())
        .map(|(loaded, _)| loaded.documents().to_vec())
        .map_err(|error| error.to_string())
}

/// The notes a move or a kind change rewrites, and each note that could not be read whose bytes
/// name the moved one: it is never rewritten, since its text would replace bytes it cannot
/// decode, and is reported failed.
struct Referrers {
    documents: Vec<LoadedDocument>,
    unread_naming: Vec<String>,
}

fn load_referrers(vault: &VaultRoot, moved: &str) -> Result<Referrers, String> {
    let (loaded, unread) = LoadedVault::load_readable(vault, &DocumentCache::new())
        .map_err(|error| error.to_string())?;
    let name = moved.rsplit('/').next().unwrap_or(moved);
    let names_moved = |slug: &String| {
        relative_path(slug)
            .ok()
            .and_then(|relative| vault.confined_file(std::path::Path::new(&relative)))
            .and_then(|file| file.read_snapshot().ok().flatten())
            .is_some_and(|snapshot| String::from_utf8_lossy(&snapshot.bytes).contains(name))
    };
    #[cfg(test)]
    granted_vault::may_change(&vault.path().to_string_lossy());
    Ok(Referrers {
        documents: loaded.documents().to_vec(),
        unread_naming: unread.into_iter().filter(names_moved).collect(),
    })
}

fn check_patch(before: &NodeFields, changes: &[KeyChange]) -> Result<(), String> {
    editor_check_patch(before, changes).map_err(|refusal| editor_identity_error(&refusal))
}

/// A note's new text, ready to write: everything that may refuse it has been asked.
struct PlannedSave {
    slug: String,
    before: String,
    after: String,
}

fn plan_frontmatter(
    root_path: &str,
    slug: &str,
    changes: &[KeyChange],
    alongside: &EditorAlongside<'_>,
    of: EditOf,
) -> Result<(VaultRoot, PlannedSave), String> {
    let vault = open_vault(root_path)?;
    let note = read_note(&vault, slug)?.ok_or_else(|| missing(slug))?;
    check_version(slug, of, &note)?;
    check_patch(&fields_of(&note.text), changes)?;
    let documents = match (alongside.relation_from, alongside.relation_to) {
        (None, None) => None,
        _ => Some(load_documents(&vault)?),
    };
    let notes = ReferenceIndex::new(documents.as_deref().unwrap_or_default());
    let edited = editor_edit_frontmatter(&note.text, changes);
    let mut after = editor_alongside(&notes, edited, alongside)
        .map_err(|refusal| EditErrorCode::EditRefused.with(refusal))?;
    if after != note.text {
        after = identified(&vault, slug, Some(&note.text), after)?;
    }
    Ok((
        vault,
        PlannedSave {
            slug: slug.to_string(),
            before: note.text,
            after,
        },
    ))
}

/// Writes `save` unless the file no longer holds the text it was made from.
async fn write_save(root_path: &str, save: &PlannedSave) -> Result<(), String> {
    write_vault_text_file_checked(
        root_path.to_string(),
        relative_path(&save.slug)?,
        save.after.clone(),
        SaveOver::Text(save.before.clone()),
    )
    .await
    .map_err(String::from)
}

/// What the referrer pass would do to each note that names the moved one, with the text to write
/// for each that changes. O(referrers) after the plan.
fn referrer_outcomes(
    referrers: &Referrers,
    from: &str,
    to: &str,
    target_kind: Option<&str>,
) -> Vec<(ReferrerOutcome, Option<PlannedSave>)> {
    let plan = editor_plan_redirect(&referrers.documents, from, to, target_kind);
    let failed = |slug: String| ReferrerOutcome {
        slug,
        moved: Vec::new(),
        kept: Vec::new(),
        failed: true,
    };
    plan.referrers
        .into_iter()
        .map(|referrer| {
            let slug = referrer.source.slug.clone();
            let save = (referrer.text != referrer.source.raw).then(|| PlannedSave {
                slug: slug.clone(),
                before: referrer.source.raw.clone(),
                after: referrer.text.clone(),
            });
            let outcome = ReferrerOutcome {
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
            };
            (outcome, save)
        })
        .chain(
            plan.failed
                .into_iter()
                .chain(referrers.unread_naming.iter().cloned())
                .map(|slug| (failed(slug), None)),
        )
        .collect()
}

/// Writes every referrer whose text changed, each only over the text it was read with, and says
/// what each got. A referrer that fails is reported and the others are still written.
async fn write_referrers(
    root_path: &str,
    referrers: &Referrers,
    from: &str,
    to: &str,
    target_kind: Option<&str>,
    reply: &mut EditReply,
) {
    for (mut outcome, save) in referrer_outcomes(referrers, from, to, target_kind) {
        if let Some(save) = save {
            if write_save(root_path, &save).await.is_ok() {
                reply.written.push(save.slug);
            } else {
                outcome.failed = true;
                outcome.moved.clear();
            }
        }
        reply.referrers.push(outcome);
    }
}

/// What a write would do to the notes that name the moved one, writing nothing.
fn preview_referrers(
    referrers: &Referrers,
    from: &str,
    to: &str,
    target_kind: Option<&str>,
) -> Vec<ReferrerOutcome> {
    referrer_outcomes(referrers, from, to, target_kind)
        .into_iter()
        .map(|(outcome, _)| outcome)
        .collect()
}

/// Sets and removes frontmatter keys of one note, keeping its body and every line no update
/// names. `of` is the version the person saw, or a preview, which writes nothing: the reply names
/// the referrers and what each would get. With `move_referrers`, a kind change also moves the
/// note's entry in every referrer's lists.
#[expect(
    clippy::too_many_arguments,
    reason = "a Tauri command takes each argument by its name"
)]
#[tauri::command]
pub async fn vault_edit_frontmatter(
    folders: tauri::State<'_, HeldFolders>,
    root_path: String,
    slug: String,
    updates: Vec<KeyUpdate>,
    of: EditOf,
    move_referrers: Option<bool>,
    relation: Option<RelationRequest>,
    heading: Option<HeadingRename>,
) -> Result<EditReply, String> {
    save_frontmatter(
        &folders,
        root_path,
        slug,
        updates,
        of,
        move_referrers,
        relation,
        heading,
    )
    .await
}

#[expect(
    clippy::too_many_arguments,
    reason = "the command's arguments, and the folders the open windows hold"
)]
async fn save_frontmatter(
    folders: &HeldFolders,
    root_path: String,
    slug: String,
    updates: Vec<KeyUpdate>,
    of: EditOf,
    move_referrers: Option<bool>,
    relation: Option<RelationRequest>,
    heading: Option<HeadingRename>,
) -> Result<EditReply, String> {
    let changes: Vec<KeyChange> = updates.iter().map(KeyUpdate::change).collect();
    let (planned, referrers) = {
        let root_path = root_path.clone();
        let slug = slug.clone();
        run_blocking(move || {
            let along = alongside(relation.as_ref(), heading.as_ref());
            let (vault, save) = plan_frontmatter(&root_path, &slug, &changes, &along, of)?;
            let kind = move_referrers
                .unwrap_or(false)
                .then(|| editor_kind_change(&save.before, &changes))
                .flatten();
            let documents = match (&kind, save.after != save.before) {
                (Some(_), true) => Some(load_referrers(&vault, &slug)?),
                _ => None,
            };
            Ok((save, documents.zip(kind)))
        })
        .await?
    };
    let mut reply = EditReply::default();
    if planned.after == planned.before {
        return Ok(reply);
    }
    if of == EditOf::Preview {
        if let Some((documents, kind)) = referrers {
            reply.referrers = preview_referrers(&documents, &slug, &slug, Some(&kind));
        }
        return Ok(reply);
    }
    write_save(&root_path, &planned).await?;
    reply.text = Some(planned.after);
    reply.written.push(slug.clone());
    if let Some((documents, kind)) = referrers {
        write_referrers(
            &root_path,
            &documents,
            &slug,
            &slug,
            Some(&kind),
            &mut reply,
        )
        .await;
    }
    tell_held(folders, &root_path, &reply.written).await;
    Ok(reply)
}

/// Replaces the body of one note, keeping its frontmatter. `expected_text` is the text the person
/// edited; a note that no longer holds it is refused.
#[tauri::command]
pub async fn vault_edit_body(
    folders: tauri::State<'_, HeldFolders>,
    root_path: String,
    slug: String,
    body: String,
    expected_text: String,
) -> Result<EditReply, String> {
    save_body(&folders, root_path, slug, body, expected_text).await
}

async fn save_body(
    folders: &HeldFolders,
    root_path: String,
    slug: String,
    body: String,
    expected_text: String,
) -> Result<EditReply, String> {
    let planned = {
        let root_path = root_path.clone();
        let slug = slug.clone();
        run_blocking(move || {
            let vault = open_vault(&root_path)?;
            let note = read_note(&vault, &slug)?.ok_or_else(|| missing(&slug))?;
            if !is_same_text(&expected_text, &note.text) {
                return Err(conflict(&slug, None, Some(note.modified_ms)));
            }
            let mut after = editor_replace_body(&note.text, &body);
            if after != note.text {
                after = editor_given_uid(&slug, Some(&note.text), after, &FreshUids, || {
                    load_documents(&vault)
                })?;
            }
            Ok(PlannedSave {
                after,
                before: note.text,
                slug,
            })
        })
        .await?
    };
    if planned.after == planned.before {
        return Ok(EditReply::default());
    }
    write_save(&root_path, &planned).await?;
    let written = vec![slug];
    tell_held(folders, &root_path, &written).await;
    Ok(EditReply {
        written,
        text: Some(planned.after),
        referrers: Vec::new(),
    })
}

fn new_node_error(refusal: &EditorNewNodeRefusal) -> String {
    EditErrorCode::InvalidTitle.with(refusal)
}

fn already_exists(slug: &str) -> String {
    EditErrorCode::AlreadyExists.with(format!("Document already exists: \"{slug}\""))
}

/// Makes a new note for a node a person creates, with a fresh `uid:`. With `preview` nothing is
/// written and the text is the answer.
#[tauri::command]
pub async fn vault_edit_new_file(
    folders: tauri::State<'_, HeldFolders>,
    root_path: Option<String>,
    node: NewNodeRequest,
    preview: Option<bool>,
) -> Result<NewFileReply, String> {
    save_new_file(&folders, root_path, node, preview).await
}

async fn save_new_file(
    folders: &HeldFolders,
    root_path: Option<String>,
    node: NewNodeRequest,
    preview: Option<bool>,
) -> Result<NewFileReply, String> {
    let uid = uuid::Uuid::new_v4().to_string();
    let made = editor_new_node(&node.node(), &uid).map_err(|refusal| new_node_error(&refusal))?;
    let keys: Vec<KeyChange> = node.keys.iter().flatten().map(KeyUpdate::change).collect();
    check_patch(&fields_of(&made.text), &keys)?;
    let reply = NewFileReply {
        slug: made.slug,
        text: editor_edit_frontmatter(&made.text, &keys),
    };
    if preview.unwrap_or(false) {
        return Ok(reply);
    }
    let root_path = root_path.ok_or_else(|| String::from("Vault is not open"))?;
    let checked = {
        let root_path = root_path.clone();
        let slug = reply.slug.clone();
        let text = reply.text.clone();
        run_blocking(move || {
            let vault = open_vault(&root_path)?;
            if read_note(&vault, &slug)?.is_some() {
                return Err(already_exists(&slug));
            }
            check_node_identity(&[], &slug, &fields_of(&text))
                .map_err(|refusal| editor_identity_error(&refusal))
        })
        .await
    };
    checked?;
    write_vault_text_file_checked(
        root_path.clone(),
        relative_path(&reply.slug)?,
        reply.text.clone(),
        SaveOver::NewFile,
    )
    .await?;
    tell_held(folders, &root_path, std::slice::from_ref(&reply.slug)).await;
    Ok(reply)
}

/// What a rename reads before it writes anything.
struct PlannedRename {
    /// The note at its new address; `before` is the text the old file was read with.
    moved: PlannedSave,
    kind: Option<String>,
    documents: Option<Referrers>,
}

fn plan_rename(
    root_path: &str,
    old_slug: &str,
    new_slug: &str,
    changes: &[KeyChange],
    of: EditOf,
    move_referrers: bool,
) -> Result<PlannedRename, String> {
    if old_slug.to_lowercase() == new_slug.to_lowercase() {
        return Err(EditErrorCode::CaseOnlyRename.with(format!(
            "Case-only rename is not supported: \"{old_slug}\" → \"{new_slug}\""
        )));
    }
    relative_path(new_slug)?;
    let vault = open_vault(root_path)?;
    if read_note(&vault, new_slug)?.is_some() {
        return Err(already_exists(new_slug));
    }
    let note = read_note(&vault, old_slug)?.ok_or_else(|| missing(old_slug))?;
    check_version(old_slug, of, &note)?;
    check_patch(&fields_of(&note.text), changes)?;
    let after = editor_moved_self(&note.text, old_slug, new_slug, changes);
    let after = identified(&vault, new_slug, Some(&note.text), after)?;
    let kind = editor_kind_change(&note.text, changes);
    let documents = if move_referrers {
        Some(load_referrers(&vault, old_slug)?)
    } else {
        None
    };
    Ok(PlannedRename {
        moved: PlannedSave {
            slug: new_slug.to_string(),
            before: note.text,
            after,
        },
        kind,
        documents,
    })
}

/// Makes the new file of a rename, then removes the old one, each only over what the rename read. An
/// edit of the old file that landed meanwhile refuses its removal: the new file, made from the text
/// before that edit, is taken back, so the note stays where it is with every word in it.
async fn move_file(
    root_path: &str,
    old_slug: &str,
    new_slug: &str,
    moved: &PlannedSave,
) -> Result<(), String> {
    let new_path = relative_path(new_slug)?;
    write_moved_vault_text_file(
        root_path.to_string(),
        relative_path(old_slug)?,
        new_path.clone(),
        moved.after.clone(),
    )
    .await?;
    let removed = remove_vault_entry_checked(
        root_path.to_string(),
        relative_path(old_slug)?,
        SaveOver::Text(moved.before.clone()),
    )
    .await;
    if let Err(refused) = removed {
        let taken_back = remove_vault_entry_checked(
            root_path.to_string(),
            new_path,
            SaveOver::Text(moved.after.clone()),
        )
        .await;
        if let Err(error) = taken_back.map_err(String::from) {
            log::warn!("a rename that stopped left its new file: {error}");
        }
        return Err(refused.into());
    }
    Ok(())
}

/// Moves a note to a new address: the note is written there with `updates` applied, then the old
/// file goes. With `move_referrers`, every note that names it is moved along, and a kind change
/// moves its entry between their lists; a referrer that cannot change is reported, not undone.
#[tauri::command]
pub async fn vault_edit_rename(
    folders: tauri::State<'_, HeldFolders>,
    root_path: String,
    old_slug: String,
    new_slug: String,
    updates: Vec<KeyUpdate>,
    of: EditOf,
    move_referrers: Option<bool>,
) -> Result<EditReply, String> {
    save_rename(
        &folders,
        root_path,
        old_slug,
        new_slug,
        updates,
        of,
        move_referrers,
    )
    .await
}

async fn save_rename(
    folders: &HeldFolders,
    root_path: String,
    old_slug: String,
    new_slug: String,
    updates: Vec<KeyUpdate>,
    of: EditOf,
    move_referrers: Option<bool>,
) -> Result<EditReply, String> {
    let mut reply = EditReply::default();
    if old_slug == new_slug {
        return Ok(reply);
    }
    let changes: Vec<KeyChange> = updates.iter().map(KeyUpdate::change).collect();
    let planned = {
        let root_path = root_path.clone();
        let old_slug = old_slug.clone();
        let new_slug = new_slug.clone();
        run_blocking(move || {
            plan_rename(
                &root_path,
                &old_slug,
                &new_slug,
                &changes,
                of,
                move_referrers.unwrap_or(false),
            )
        })
        .await?
    };
    if of == EditOf::Preview {
        if let Some(documents) = &planned.documents {
            reply.referrers =
                preview_referrers(documents, &old_slug, &new_slug, planned.kind.as_deref());
        }
        return Ok(reply);
    }
    let older_tickets = older_tickets(&root_path, &old_slug, &planned.moved);
    move_file(&root_path, &old_slug, &new_slug, &planned.moved).await?;
    if let Some(documents) = &planned.documents {
        write_referrers(
            &root_path,
            documents,
            &old_slug,
            &new_slug,
            planned.kind.as_deref(),
            &mut reply,
        )
        .await;
    }
    reply.written.insert(0, new_slug);
    keep_in_tickets(older_tickets).await;
    let moved: Vec<String> = std::iter::once(old_slug)
        .chain(reply.written.iter().cloned())
        .collect();
    tell_held(folders, &root_path, &moved).await;
    Ok(reply)
}

/// Looks for the older tickets of the repository that name `old_slug`, while the files move so that the
/// rename waits for none of them. They are told by the uid the note has now.
fn older_tickets(root_path: &str, old_slug: &str, moved: &PlannedSave) -> OlderTickets {
    let fields = fields_of(&moved.after);
    let was = fields
        .text("uid")
        .and_then(|uid| ConceptUid::of(old_slug, uid));
    let root_path = root_path.to_string();
    tauri::async_runtime::spawn(run_blocking(move || {
        let vault = open_vault(&root_path)?;
        let found = WithoutUids::of(vault.path(), was.into_iter().collect());
        found.map_err(|why| why.to_string())
    }))
}

/// Has them follow the note. A ticket that could not be written stops no rename.
async fn keep_in_tickets(older: OlderTickets) {
    let kept = match older.await {
        Ok(Ok(found)) => run_blocking(move || found.keep().map_err(|why| why.to_string())).await,
        Ok(Err(why)) => Err(why),
        Err(why) => Err(why.to_string()),
    };
    if let Err(why) = kept {
        log::warn!("older tickets may not follow a renamed concept: {why}");
    }
}

/// Tells the windows that hold the folder the notes a save wrote or removed, so each sends their
/// new rows before the save answers and never serves the version the save replaced.
async fn tell_held(folders: &HeldFolders, root_path: &str, slugs: &[String]) {
    let Ok(root) = GrantedVault::named(root_path) else {
        return;
    };
    let paths: Vec<String> = slugs
        .iter()
        .filter_map(|slug| relative_path(slug).ok())
        .collect();
    folders.note_written(&root, &paths).await;
}

/// `text` as it is saved whole at `slug` over `before`, the text it was made from (null for a new
/// note): with the note's `uid:` where it has none, in the line endings and with the byte order mark of
/// `before`, and refused for a changed, malformed or claimed identity, as a key edit would be; with
/// `as_own_note` an identity another note claims is left to that note. Writes nothing.
#[tauri::command]
pub async fn vault_edit_check_text(
    root_path: String,
    slug: String,
    text: String,
    before: Option<String>,
    as_own_note: Option<bool>,
) -> Result<String, String> {
    run_blocking(move || {
        let vault = open_vault(&root_path)?;
        let text = if as_own_note == Some(true) {
            editor_as_own_note(&slug, text, || load_documents(&vault))?
        } else {
            text
        };
        let saved = identified(&vault, &slug, before.as_deref(), text)?;
        Ok(in_shape_of(before.as_deref().unwrap_or_default(), saved))
    })
    .await
}

/// The editor's key edit of a text a screen holds, not a file: an unsaved draft or a document a
/// check read. Nothing is read or written; an identity change is refused as a save's would be.
#[tauri::command(async)]
pub fn vault_edit_text(text: String, updates: Vec<KeyUpdate>) -> Result<String, String> {
    let changes: Vec<KeyChange> = updates.iter().map(KeyUpdate::change).collect();
    check_patch(&fields_of(&text), &changes)?;
    Ok(editor_edit_frontmatter(&text, &changes))
}

/// An unsaved draft of a note that moved, with what the move wrote into the note itself: its declared
/// address and `updates`. The draft then still says which text it was made from.
#[tauri::command(async)]
pub fn vault_edit_moved_text(
    text: String,
    old_slug: String,
    new_slug: String,
    updates: Vec<KeyUpdate>,
) -> String {
    let changes: Vec<KeyChange> = updates.iter().map(KeyUpdate::change).collect();
    editor_moved_self(&text, &old_slug, &new_slug, &changes)
}

/// A text a screen holds with its description edited: its `description:` key when one is written,
/// else its first paragraph. The text as it was when nothing changes.
#[tauri::command(async)]
pub fn vault_edit_description(text: String, description: String) -> String {
    editor_describe(&text, &description)
}

/// A text a screen holds with the one line that says its evidence was checked at `commit`; null when
/// the note cannot take that line alone.
#[tauri::command(async)]
pub fn vault_edit_evidence_mark(text: String, commit: String) -> Option<String> {
    mark_evidence_checked(&text, &commit)
}

/// The text an agent's patch of a note would leave, made by the edits that write it. Fails with the
/// writer's reason where the write would.
#[tauri::command(async)]
pub fn vault_edit_patch_preview(
    text: String,
    updates: Vec<KeyUpdate>,
    body: Option<String>,
) -> Result<String, String> {
    let patch: FieldPatch = updates
        .iter()
        .map(|update| match update.change() {
            KeyChange::Set { key, value } => (key, value),
            KeyChange::Remove { key } => (key, Setting::Null),
        })
        .collect();
    preview_patch(&text, &patch, body.as_deref()).map_err(|refusal| {
        let code = match refusal {
            PreviewRefusal::UidMissing | PreviewRefusal::Identity(_) => EditErrorCode::IdentityUid,
            PreviewRefusal::Edit(_) => EditErrorCode::EditRefused,
        };
        code.with(refusal)
    })
}

/// The editor's slug of a title. With `kind`, the address a new node of that kind gets
/// (`capabilities/pay-by-card`); without, the bare name a rename or a project takes.
#[tauri::command(async)]
pub fn vault_edit_slug(title: String, kind: Option<String>) -> Result<String, String> {
    match kind {
        Some(kind) => editor_new_slug(&kind, &title).map_err(|refusal| new_node_error(&refusal)),
        None => Ok(editor_slug(&title)),
    }
}
