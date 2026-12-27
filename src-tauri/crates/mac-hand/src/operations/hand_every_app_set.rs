use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, FailureClass, FailureCode, Halt, Operation, lists_codes, wire};

use crate::Desk;

/// The person's one consent for every app that is neither shut nor needs a yes of its own.
pub(crate) struct HandEveryAppSet;

#[wire(input)]
pub(crate) struct HandEveryAppSetInput {
    is_allowed: bool,
}

pub(crate) struct EveryAppTo {
    is_allowed: bool,
}

/// Whether every app is allowed now.
#[derive(PartialEq)]
pub(crate) struct IsAllowed(bool);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum HandEveryAppSetFailure {
    /// The Keychain did not take it.
    NotKept,
}

#[lists_codes]
impl FailureCode for HandEveryAppSetFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotKept => "hand-picks-not-kept",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotKept => FailureClass::Outside,
        }
    }
}

impl Operation for HandEveryAppSet {
    const NAME: &'static str = "hand_every_app_set";
    const SUMMARY: &'static str =
        "Lets agents use every app of this Mac that is not shut, or only the picked ones again.";
}

impl Act for HandEveryAppSet {
    type Input = HandEveryAppSetInput;
    type Shown = ();
    type Did = ();
    type Failure = HandEveryAppSetFailure;
}

impl Performs<HandEveryAppSet> for Desk {
    type Target = EveryAppTo;
    type Seen = IsAllowed;

    fn offer(&self, input: HandEveryAppSetInput, _: &Budget) -> OfferOf<HandEveryAppSet, Self> {
        let target = EveryAppTo {
            is_allowed: input.is_allowed,
        };
        let seen = Performs::<HandEveryAppSet>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, _: &EveryAppTo) -> Result<IsAllowed, HandEveryAppSetFailure> {
        self.read_what_is_kept();
        Ok(IsAllowed(self.board().picks.is_every_app_allowed()))
    }

    fn recorded(target: &EveryAppTo, _: &IsAllowed) -> Record {
        let to = if target.is_allowed {
            "allowed"
        } else {
            "asked for"
        };
        Record::default()
            .name("name", "Every app of this Mac")
            .name("to", to)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, EveryAppTo, IsAllowed>,
    ) -> Became<(), HandEveryAppSetFailure> {
        let is_allowed = cleared.target().is_allowed;
        let kept = self.change_picks(|picks| picks.allow_every_app(is_allowed));
        if kept.is_err() {
            return Became::NotDone(HandEveryAppSetFailure::NotKept);
        }
        if is_allowed {
            // The page says from now on whether macOS allows it too. The person sees nothing of the question.
            self.later(|desk| {
                let _ = desk.sees_in_macos(None);
            });
        } else {
            // Only the picks stay: what a conversation was let into beside them is asked for anew.
            self.board()
                .talks()
                .for_each(crate::conversation::Conversation::takes_all_grants_back);
        }
        Became::Done(())
    }
}

#[cfg(test)]
#[path = "hand_every_app_set_tests.rs"]
mod tests;
