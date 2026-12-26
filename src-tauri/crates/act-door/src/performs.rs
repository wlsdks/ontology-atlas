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

/// An act that a proof may begin, with nobody there to press.
pub trait PerformsProven<A: Act>: Performs<A> {
    /// Good for one change. Whoever decides makes one, and nothing that crosses to a caller does.
    type Proof;

    /// The one change it allows. It names all of the change, so no caller's word reaches it.
    fn proven(&self, proof: Self::Proof) -> (Self::Target, Self::Seen);
}

/// What makes the change of one target of the act `A`, given how its line stands.
pub type EffectOf<A, P, Line> = fn(
    &P,
    Cleared<'_, <P as Performs<A>>::Target, <P as Performs<A>>::Seen, Line>,
) -> Became<<A as Act>::Did, <A as Act>::Failure>;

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
