use std::convert::Infallible;

/// Who must act on a failure, and so whether the same call can succeed.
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

/// The kebab-case word a caller reads when an operation did not happen, and whose move it is.
pub trait FailureCode {
    fn code(&self) -> &'static str;
    fn class(&self) -> FailureClass;
}

impl FailureCode for Infallible {
    fn code(&self) -> &'static str {
        match *self {}
    }

    fn class(&self) -> FailureClass {
        match *self {}
    }
}
