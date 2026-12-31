//! Where the merged tickets left the scope they began with: what `ticket-ties` read of them, placed on the
//! map of today, and counted by [`often`].

pub(super) mod compared;
pub(super) mod files_now;
pub(super) mod given_up;
#[cfg(test)]
mod given_up_tests;
pub(super) mod often;
#[cfg(test)]
pub(super) mod planted_tests;
pub(super) mod settled;
pub(super) mod ties_read;
mod together;
