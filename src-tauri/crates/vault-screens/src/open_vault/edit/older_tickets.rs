use command_pool::run_blocking;
use vault_document::{LoadedDocument, NoteBefore};
use work_tickets::{ConceptUid, NewestTickets};

use super::{PlannedSave, fields_of, load_documents, open_vault};

/// Has the older tickets of the repository that name the note by a slug it had follow it, by its uid. The
/// rename does not wait for them, and one that could not be written stops nothing. `notes` are those the
/// rename read, if it did.
pub(super) fn keep_in_tickets(
    root_path: &str,
    old_slug: &str,
    moved: &PlannedSave,
    notes: Option<&[LoadedDocument]>,
) {
    let known = notes.map(|notes| uids_of(old_slug, moved, notes));
    if known.as_ref().is_some_and(Vec::is_empty) {
        return;
    }
    let root_path = root_path.to_string();
    let old_slug = old_slug.to_string();
    let moved = moved.clone();
    tauri::async_runtime::spawn(async move {
        let kept = run_blocking(move || {
            let vault = open_vault(&root_path)?;
            let were = match known {
                Some(known) => known,
                None => uids_of(&old_slug, &moved, &load_documents(&vault)?),
            };
            let newest = NewestTickets::beside(vault.path());
            let kept = newest.and_then(|newest| newest.without_uids(were).keep());
            kept.map_err(|why| why.to_string())
        });
        if let Err(why) = kept.await {
            log::warn!("older tickets may not follow a renamed concept: {why}");
        }
    });
}

/// The slugs that led to the note before it moved, each with its uid.
fn uids_of(old_slug: &str, moved: &PlannedSave, notes: &[LoadedDocument]) -> Vec<ConceptUid> {
    let (before, after) = (fields_of(&moved.before), fields_of(&moved.after));
    let note = NoteBefore {
        file: old_slug,
        stated: before.text("slug"),
        // One without a uid got it with the rename.
        uid: after.text("uid"),
    };
    let is_other = |note: &&LoadedDocument| note.slug() != old_slug && note.slug() != moved.slug;
    let told = note.told_by_uid(notes.iter().filter(is_other));
    let slugs = told.into_iter().flat_map(|(slugs, uid)| {
        let slugs = slugs.into_iter();
        slugs.filter_map(move |slug| ConceptUid::of(slug, uid))
    });
    slugs.collect()
}
