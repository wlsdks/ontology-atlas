//! The tickets agents write about their work, as the page shows them: `work-tickets` holds the files and
//! asks Git, and this joins to each ticket the agent that is seen at it, the started task it belongs to and
//! where its files stand on the map. No state is kept: each is worked out as it is asked.

mod act_failure;
pub(crate) mod agents;
pub(crate) mod at_a_start;
mod belongs;
mod git_reads;
mod held;
mod keeps_left;
mod marks;
#[cfg(test)]
mod measure_tests;
pub(crate) mod operations;
pub(crate) mod reads;
mod repository;
pub(crate) mod row;
mod rows;
mod rule;
#[cfg(test)]
pub(crate) mod shop_tests;
