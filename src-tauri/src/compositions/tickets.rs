//! The tickets agents write about their work, as the page shows them: `work-tickets` holds the files and
//! asks Git, and this joins to each ticket the agent that is seen at it, the started task it belongs to and
//! where its files stand on the map. No state is kept: each is worked out as it is asked.

mod about_a_part;
mod act_failure;
pub(crate) mod agents;
mod at_a_start;
mod belongs;
#[cfg(test)]
mod follows_a_rename_tests;
mod git_reads;
mod held;
mod keeps_left;
mod kept_places;
mod marks;
#[cfg(test)]
mod measure_tests;
pub(crate) mod operations;
mod outside_scope;
pub(crate) mod reads;
mod repository;
pub(crate) mod row;
mod rows;
mod rule;
#[cfg(test)]
pub(crate) mod shop_tests;

/// Deletes what was kept of the tickets of the repository `root` is in, as it left the app's list. Another
/// folder of that repository on the list has it made again. Of a folder that is gone, its own Git folder.
pub(crate) fn forget<R: tauri::Runtime>(app: &tauri::AppHandle<R>, root: &std::path::Path) {
    use tauri::Manager as _;

    let Ok(cache) = app.path().app_cache_dir() else {
        return;
    };
    let store = work_tickets::TicketStore::of(root);
    let shared = store.map_or_else(|_| root.join(".git"), |store| store.shared().to_path_buf());
    if let Err(error) = ticket_ties::forget(&cache, &shared) {
        log::warn!("what was read of a repository's tickets was not deleted: {error}");
    }
}

/// What the page and a start ask of tickets, from now on.
pub(crate) fn register(
    catalogue: &mut act_door::CatalogueBuilder,
    needs: reads::Needs,
    work: &started_work::StartedWork,
) {
    at_a_start::TicketsAtAStart::stand_by(work);
    operations::register(catalogue, &reads::Reads::of(needs));
}
