use atlas_contract::{FailureClass, FailureCode, lists_codes};
use work_tickets::NotWritten;

use super::row::TicketsUnread;

/// Why a ticket stayed as it was.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TicketActFailure {
    NotGranted,
    NoRepository,
    /// There is no such ticket, or nothing is held to put back.
    NotThere,
    /// A newer Atlas wrote it, so this one leaves it alone.
    Newer,
    Damaged,
    /// Another program was writing a ticket the whole time.
    Busy,
    NotSaved,
    /// It asks for nothing: no words, or a line that is none.
    Empty,
    /// The branch it is for got one meanwhile.
    HasOne,
    /// The name of a place holds what no ticket can: a hidden character, or one read as a pattern.
    NotNameable,
    /// A ticket that names a concept may be on the line, and no map tells.
    NeedsMap,
}

#[lists_codes]
impl FailureCode for TicketActFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotGranted => "ticket-not-granted",
            Self::NoRepository => "ticket-no-repository",
            Self::NotThere => "ticket-not-there",
            Self::Newer => "ticket-newer",
            Self::Damaged => "ticket-damaged",
            Self::Busy => "ticket-busy",
            Self::NotSaved => "ticket-not-saved",
            Self::Empty => "ticket-empty",
            Self::HasOne => "ticket-has-one",
            Self::NotNameable => "ticket-not-nameable",
            Self::NeedsMap => "ticket-needs-map",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotGranted => FailureClass::NotAllowed,
            Self::NoRepository | Self::NotThere | Self::HasOne | Self::NeedsMap => {
                FailureClass::Changed
            }
            Self::Newer | Self::Damaged | Self::NotSaved | Self::NotNameable => {
                FailureClass::Outside
            }
            Self::Busy => FailureClass::NotNow,
            Self::Empty => FailureClass::Invalid,
        }
    }
}

impl TicketActFailure {
    pub(super) const fn of_unread(why: TicketsUnread) -> Self {
        match why {
            TicketsUnread::NotGranted => Self::NotGranted,
            TicketsUnread::NoRepository => Self::NoRepository,
            TicketsUnread::Unreadable => Self::NotSaved,
        }
    }

    pub(super) fn of_unwritten(why: &NotWritten) -> Self {
        match why {
            NotWritten::NoRepository | NotWritten::NotThisRepository => Self::NoRepository,
            NotWritten::NoSuchTicket | NotWritten::NoSuchLine | NotWritten::NotItsPoints(_) => {
                Self::NotThere
            }
            NotWritten::Newer => Self::Newer,
            NotWritten::Damaged => Self::Damaged,
            NotWritten::Busy => Self::Busy,
            other => {
                log::warn!("a ticket was not saved: {other}");
                Self::NotSaved
            }
        }
    }
}
