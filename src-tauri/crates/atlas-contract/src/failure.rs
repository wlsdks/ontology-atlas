use std::convert::Infallible;

use crate::{Millis, wire};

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
