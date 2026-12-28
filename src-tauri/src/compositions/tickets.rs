//! The tickets agents write about their work, as the page shows them: `work-tickets` holds the files and
//! asks Git, and this joins to each ticket the agent that is seen at it, the started task it belongs to and
//! where its files stand on the map. No state is kept: each is worked out as it is asked.

mod act_failure;
pub(crate) mod operations;
pub(crate) mod reads;
pub(crate) mod row;
