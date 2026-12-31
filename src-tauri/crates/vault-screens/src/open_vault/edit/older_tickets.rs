use command_pool::run_blocking;
use vault_document::{DocumentCache, LoadedVault, NoteBefore};
use work_tickets::{ConceptUid, NewestTickets};

use super::{PlannedSave, fields_of, open_vault};

/// Has the older tickets of the repository that name the note by a slug it had follow it, by its uid. The
/// rename does not wait for them, and one that could not be written stops nothing.
pub(super) fn keep_in_tickets(root_path: &str, old_slug: &str, moved: &PlannedSave) {
    let root_path = root_path.to_string();
    let old_slug = old_slug.to_string();
    let new_slug = moved.slug.clone();
    let (before, after) = (fields_of(&moved.before), fields_of(&moved.after));
    tauri::async_runtime::spawn(async move {
        let kept = run_blocking(move || {
            let vault = open_vault(&root_path)?;
            let (loaded, _) = LoadedVault::load_readable(&vault, &DocumentCache::new())
                .map_err(|error| error.to_string())?;
            let note = NoteBefore {
                file: &old_slug,
                stated: before.text("slug"),
                // One without a uid got it with the rename.
                uid: after.text("uid"),
            };
            let others = loaded.documents().iter();
            let told = note.told_by_uid(others.filter(|other| other.slug() != new_slug));
            let Some((slugs, uid)) = told else {
                return Ok(());
            };
            let slugs = slugs.into_iter();
            let were = slugs.filter_map(|slug| ConceptUid::of(slug, uid)).collect();
            let newest = NewestTickets::beside(vault.path());
            let kept = newest.and_then(|newest| newest.without_uids(were).keep());
            kept.map_err(|why| why.to_string())
        });
        if let Err(why) = kept.await {
            log::warn!("older tickets may not follow a renamed concept: {why}");
        }
    });
}
