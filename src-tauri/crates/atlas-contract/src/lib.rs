mod failure;
mod operation;
#[cfg(doctest)]
mod wrong_additions;

pub use failure::FailureCode;
pub use operation::{Answers, Fetch, Fetches, Operation, Query};
