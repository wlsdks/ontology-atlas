use serde::Serialize;
use serde::de::DeserializeOwned;

use crate::FailureCode;

pub trait Operation {
    /// The name every caller asks by, the page's `invoke` among them.
    const NAME: &'static str;
}

/// A read answered at once, on the caller's thread, from facts already in memory.
pub trait Query: Operation {
    type Input: DeserializeOwned;
    type Output: Serialize;
    type Failure: FailureCode;
}

pub trait Answers<Q: Query> {
    fn answer(&self, input: Q::Input) -> Result<Q::Output, Q::Failure>;
}

/// A read that may wait on a disk or a program, so it runs on the blocking pool.
pub trait Fetch: Operation {
    type Input: DeserializeOwned + Send + 'static;
    type Output: Serialize;
    type Failure: FailureCode;
}

pub trait Fetches<F: Fetch> {
    fn fetch(&self, input: F::Input) -> Result<F::Output, F::Failure>;
}
