use std::time::Duration;

use crate::{Budget, FailureCode, Halt, Subject, WireInput, WireOutput};

pub trait Operation {
    /// The name every caller asks by, the page's `invoke` among them.
    const NAME: &'static str;
    /// One sentence on what it answers, for whoever reads the list of operations.
    const SUMMARY: &'static str;
}

/// A read answered at once, on the caller's thread, from facts already in memory.
pub trait Query: Operation {
    type Input: WireInput;
    type Output: WireOutput;
    type Failure: FailureCode;
}

pub trait Answers<Q: Query> {
    fn answer(&self, input: Q::Input) -> Result<Q::Output, Q::Failure>;
}

/// A read that may wait on a disk or a program, so it runs on the blocking pool.
pub trait Fetch: Operation {
    /// When its caller hears `deadline-passed`, counted from the ask: waiting for a turn is part
    /// of it.
    const DEADLINE: Duration;
    /// How long its caller waits before it asks again, when no answer came in time.
    const ASK_AGAIN: Duration = Duration::from_mins(1);
    type Input: WireInput + Send + 'static;
    type Output: WireOutput;
    type Failure: FailureCode;

    /// What this ask reads, when another ask of the same fetch may read something else that can
    /// stop answering, as each repository can: one that hangs leaves the others their turns.
    fn subject(_: &Self::Input) -> Option<Subject> {
        None
    }
}

pub trait Fetches<F: Fetch> {
    /// Every wait on something outside takes its limit from `budget`.
    fn fetch(&self, input: F::Input, budget: &Budget) -> Result<F::Output, Halt<F::Failure>>;
}
