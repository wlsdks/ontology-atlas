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
    /// Why it never waits: the page's asks are answered on the thread that draws the window.
    const NEVER_WAITS: &'static str;
    type Input: WireInput;
    type Output: WireOutput;
    type Failure: FailureCode;
}

pub trait Answers<Q: Query> {
    fn answer(&self, input: Q::Input) -> Result<Q::Output, Q::Failure>;
}

/// A small effect on the person's own screen, done at once on the caller's thread: a notification, a
/// bounce of the app's icon. It keeps nothing and takes nothing away, so there is nothing to offer
/// first, to settle or to put back. What changes a file, a program, a repository or another computer
/// is an act.
pub trait Cue: Operation {
    /// Why it never waits, as a query's.
    const NEVER_WAITS: &'static str;
    type Input: WireInput;
    type Failure: FailureCode;
}

pub trait Gives<C: Cue> {
    /// `Ok` says the system took it, which is all a cue can know.
    fn give(&self, input: C::Input) -> Result<(), C::Failure>;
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

/// A change to a file, a program, a repository or another computer. It is asked in two calls: the
/// offer reads and names each exact target, and a press names the offer. `act_door::Performs` is
/// what its domain writes.
pub trait Act: Operation {
    /// How long the offer may read. A press has none: a change is carried to its end.
    const DEADLINE: Duration = Duration::from_secs(30);
    type Input: WireInput + Send + 'static;
    /// What a person is shown before the press; `()` when the button itself says it all.
    type Shown: WireOutput;
    /// What one target became, where the change was made.
    type Did: WireOutput;
    type Failure: FailureCode;
}
