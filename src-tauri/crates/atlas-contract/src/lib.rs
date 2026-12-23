mod failure;
mod operation;
mod reading;
#[cfg(doctest)]
mod wrong_additions;

pub use failure::FailureCode;
pub use operation::{Answers, Fetch, Fetches, Operation, Query};
pub use reading::{Reading, Why};
