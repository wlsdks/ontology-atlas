use std::convert::Infallible;

use act_door::{Became, Cleared, OfferOf, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};

use crate::compositions::tickets::reads::Reads;
use crate::compositions::tickets::row::LONGEST_PATH;

/// The person's press on the text they were shown. It only ever adds, and only what Atlas holds itself.
pub(crate) struct TicketsRuleAdd;

const LONGEST_SEEN: usize = 100;

#[wire(input)]
pub(crate) struct TicketsRuleAddInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    /// As `tickets_rule` gave it with the text the person was shown.
    seen: Text<LONGEST_SEEN>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TicketsRuleAddFailure {
    NotGranted,
    NoRepository,
    /// The file is another than the person was shown.
    FileChanged,
    AlreadyThere,
    FileUnread,
    NotSaved,
}

#[lists_codes]
impl FailureCode for TicketsRuleAddFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotGranted => "tickets-rule-not-granted",
            Self::NoRepository => "tickets-rule-no-repository",
            Self::FileChanged => "tickets-rule-file-changed",
            Self::AlreadyThere => "tickets-rule-already-there",
            Self::FileUnread => "tickets-rule-file-unread",
            Self::NotSaved => "tickets-rule-not-saved",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotGranted => FailureClass::NotAllowed,
            Self::NoRepository | Self::FileChanged | Self::AlreadyThere => FailureClass::Changed,
            Self::FileUnread | Self::NotSaved => FailureClass::Outside,
        }
    }
}

impl Operation for TicketsRuleAdd {
    const NAME: &'static str = "tickets_rule_add";
    const SUMMARY: &'static str = "Adds the rule that asks agents to write tickets at the end of the repository's instruction file.";
}

impl Act for TicketsRuleAdd {
    type Input = TicketsRuleAddInput;
    type Shown = ();
    type Did = ();
    type Failure = TicketsRuleAddFailure;
}

impl Performs<TicketsRuleAdd> for Reads {
    type Target = Infallible;
    type Seen = bool;

    fn offer(&self, _: TicketsRuleAddInput, _: &Budget) -> OfferOf<TicketsRuleAdd, Self> {
        Err(Halt::Refused(TicketsRuleAddFailure::NoRepository))
    }

    fn look(&self, target: &Infallible) -> Result<bool, TicketsRuleAddFailure> {
        match *target {}
    }

    fn recorded(target: &Infallible, _: &bool) -> Record {
        match *target {}
    }

    fn perform(&self, cleared: Cleared<'_, Infallible, bool>) -> Became<(), TicketsRuleAddFailure> {
        match *cleared.target() {}
    }
}
