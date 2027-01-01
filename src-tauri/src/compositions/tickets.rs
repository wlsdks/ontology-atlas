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
mod over_time;
pub(crate) mod reads;
mod repository;
pub(crate) mod row;
mod rows;
mod rule;
#[cfg(test)]
pub(crate) mod shop_tests;

/// What the page and a start ask of tickets, from now on.
pub(crate) fn register(
    catalogue: &mut act_door::CatalogueBuilder,
    reads: &reads::Reads,
    work: &started_work::StartedWork,
) {
    at_a_start::TicketsAtAStart::stand_by(work);
    operations::register(catalogue, reads);
}
