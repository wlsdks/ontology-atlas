use std::sync::Arc;

use atlas_contract::{Act, Budget, Halt};

use crate::{Claim, Cleared, LineFollows, Record};

/// What an act would change, and what a person is shown of it.
pub struct Offered<Shown, Target, Seen> {
    pub shown: Shown,
    /// In the order the changes are made, each with what the offer rested on.
    pub targets: Vec<(Target, Seen)>,
}

/// What the offer of the act `A` by the domain `P` answers.
pub type OfferOf<A, P> = Result<
    Offered<<A as Act>::Shown, <P as Performs<A>>::Target, <P as Performs<A>>::Seen>,
    Halt<<A as Act>::Failure>,
>;

/// What makes the change of one target of the act `A`, given how its line stands.
pub type EffectOf<A, P, Line> = fn(
    &P,
    Cleared<'_, <P as Performs<A>>::Target, <P as Performs<A>>::Seen, Line>,
) -> Became<<A as Act>::Did, <A as Act>::Failure>;

/// Made with the offer, and run with its first press.
pub type StopOf<A, P> = fn(&Arc<P>, &<P as Performs<A>>::Target) -> StopsFirst;

/// It never waits.
pub type StopsFirst = Box<dyn FnOnce() + Send>;

/// How the change of one target ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Became<Did, Failure> {
    Done(Did),
    /// It did not happen.
    NotDone(Failure),
    /// Atlas cannot tell whether it happened.
    Unknown,
}

/// What the domain of an act writes. The door calls it and nothing else does.
#[diagnostic::on_unimplemented(
    message = "`{Self}` does not perform the act `{A}`",
    note = "its line in `operations!` names the act's file, and that file holds `impl Performs<{A}> for {Self}`"
)]
pub trait Performs<A: Act>: Send + Sync + 'static {
    /// How to find one exact thing, and what to do to it.
    type Target: Send + 'static;
    /// Every fact read from the world that the choice of this target rested on. It is a type of its
    /// own, so a `look` that hands back what it was given does not compile.
    type Seen: PartialEq + Send + 'static;

    /// `Some` declares that this act only removes output which is made again, and names what removes it
    /// where a full disk has no room for the line: refused then, it could never make that room.
    const REMOVES_REMADE: Option<EffectOf<A, Self, LineFollows>> = None;

    /// `Some` declares that this act takes away what goes on by itself, as an agent that runs, or refuses
    /// it, and names what does only that where a full disk has no room for the line: what runs may be what
    /// fills the disk, and a refusal lets nothing go. No rule begins such an act.
    const ONLY_TAKES_AWAY: Option<EffectOf<A, Self, LineFollows>> = None;

    /// `Some` declares that this act stops what presses in the person's own apps and gives nothing, and
    /// names what does only that where the log is out of reach for any reason, also one that another Atlas
    /// holds: whatever is wrong with it, what runs is to stop. No rule begins such an act.
    const NEEDS_NO_LOG: Option<EffectOf<A, Self, LineFollows>> = None;

    /// `Some` answers what a press of an act that `NEEDS_NO_LOG` stops at once, before the disk is asked for
    /// anything: one that hangs is no failure to write, and what runs would go on for as long. `perform` finds
    /// it stopped and does the whole of it once more, since that is what has the line.
    const STOPS_FIRST: Option<StopOf<A, Self>> = None;

    /// `true` declares that this act only moves a branch forward to a commit its remote has: it takes no
    /// commit and no text away, so a rule may begin it. Its line is never written afterwards.
    const ONLY_MOVES_A_BRANCH_FORWARD: bool = false;

    /// Reads what would change, and changes nothing.
    fn offer(&self, input: A::Input, budget: &Budget) -> OfferOf<A, Self>
    where
        Self: Sized;

    /// Reads the target again. The change is made only while the answer equals what the offer saw.
    fn look(&self, target: &Self::Target) -> Result<Self::Seen, A::Failure>;

    /// What the log says of the change before it is made.
    fn recorded(target: &Self::Target, seen: &Self::Seen) -> Record;

    /// Every wait in it has a deadline of its own: nothing outside ends it.
    fn perform(&self, cleared: Cleared<'_, Self::Target, Self::Seen>)
    -> Became<A::Did, A::Failure>;

    /// The log's word for a change that was made, where there is more than one.
    fn word(_did: &A::Did) -> &'static str {
        "done"
    }

    /// What the log says of a change that was made, beside its word: a fact there was none of before.
    fn recorded_after(_did: &A::Did) -> Record {
        Record::default()
    }

    /// What no other press may hold while this one runs. None said is this act alone.
    fn claims(_targets: &[(Self::Target, Self::Seen)]) -> Vec<Claim> {
        vec![Claim::act::<A>()]
    }
}
