use atlas_contract::{FailureClass, FailureCode, lists_codes};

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
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotGranted => FailureClass::NotAllowed,
            Self::NoRepository | Self::NotThere => FailureClass::Changed,
            Self::Newer | Self::Damaged | Self::NotSaved => FailureClass::Outside,
            Self::Busy => FailureClass::NotNow,
            Self::Empty => FailureClass::Invalid,
        }
    }
}
