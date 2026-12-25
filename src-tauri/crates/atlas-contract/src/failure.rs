use std::collections::BTreeSet;
use std::convert::Infallible;

use crate::{Millis, lists_codes, wire};

/// Who must act on a failure, and so whether the same call can succeed.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FailureClass {
    /// The caller: change the input.
    Invalid,
    /// The person: grant something.
    NotAllowed,
    /// The caller: read again, then ask anew.
    Changed,
    /// Nobody: a newer call answers instead.
    Superseded,
    /// Nobody: the same call may succeed later.
    NotNow,
    /// The person, perhaps: a program, the network or the disk failed or is missing.
    Outside,
    /// Atlas's developers.
    Defect,
}

/// Whether the same call can succeed when it is made again.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Retry {
    Never,
    /// Yes, once this long has passed.
    After {
        after_ms: Millis,
    },
    /// Only when the person says so.
    Ask,
}

/// What a caller is told of an operation that did not happen. It quotes nothing of what was sent.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OperationFailure {
    pub code: &'static str,
    pub class: FailureClass,
    pub retry: Retry,
}

/// The kebab-case word a caller reads when an operation did not happen, and whose move it is.
#[diagnostic::on_unimplemented(
    message = "`{Self}` has no code a caller could read",
    note = "[R-ERR-5] a failure is an enum with `#[lists_codes] impl FailureCode`, or `Infallible` when there is none"
)]
pub trait FailureCode {
    fn code(&self) -> &'static str;
    fn class(&self) -> FailureClass;
    /// Every code there is. `#[lists_codes]` on the `impl` writes it: the page's type of the
    /// operation holds these and no other.
    fn codes() -> BTreeSet<&'static str>;
}

/// The codes of what a variant holds, told by the variant itself.
pub fn codes_of_the_held<Held: FailureCode, Failure>(
    _: fn(Held) -> Failure,
) -> BTreeSet<&'static str> {
    Held::codes()
}

/// What the dispatcher answers by itself, whichever operation was asked.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DoorCode {
    UnknownOperation,
    InvalidInput,
    DeadlinePassed,
    /// The door holds no such offer: it ran out, its answer was forgotten, or an earlier start of Atlas
    /// made it and nobody pressed it. So it never says whether anything was changed.
    OfferExpired,
    /// An earlier start of Atlas was pressed, and its act log says how each change it began ended.
    ActOnRecord,
    /// An earlier start of Atlas was pressed, and nobody can tell how a change it began ended.
    ActCutOff,
    /// The second read of the target differs from what the offer rested on.
    TargetChanged,
    /// A change that holds one of the same claims is not over.
    Busy,
    /// The line that must stand before the change could not be written.
    CannotRecord,
    /// The act log cannot be locked where it is, so nothing keeps a second Atlas out of it.
    CannotLockRecord,
    /// Another copy of Atlas holds the act log.
    AnotherAtlas,
    AppClosing,
    AtlasDefect,
}

#[lists_codes]
impl FailureCode for DoorCode {
    fn code(&self) -> &'static str {
        match self {
            Self::UnknownOperation => "unknown-operation",
            Self::InvalidInput => "invalid-input",
            Self::DeadlinePassed => "deadline-passed",
            Self::OfferExpired => "offer-expired",
            Self::ActOnRecord => "act-on-record",
            Self::ActCutOff => "act-cut-off",
            Self::TargetChanged => "target-changed",
            Self::Busy => "act-busy",
            Self::CannotRecord => "cannot-record",
            Self::CannotLockRecord => "cannot-lock-record",
            Self::AnotherAtlas => "another-atlas",
            Self::AppClosing => "app-closing",
            Self::AtlasDefect => "atlas-defect",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::UnknownOperation | Self::InvalidInput => FailureClass::Invalid,
            Self::OfferExpired | Self::ActOnRecord | Self::ActCutOff | Self::TargetChanged => {
                FailureClass::Changed
            }
            Self::DeadlinePassed | Self::Busy => FailureClass::NotNow,
            Self::CannotRecord | Self::CannotLockRecord | Self::AnotherAtlas | Self::AppClosing => {
                FailureClass::Outside
            }
            Self::AtlasDefect => FailureClass::Defect,
        }
    }
}

#[lists_codes]
impl FailureCode for Infallible {
    fn code(&self) -> &'static str {
        match *self {}
    }

    fn class(&self) -> FailureClass {
        match *self {}
    }
}
