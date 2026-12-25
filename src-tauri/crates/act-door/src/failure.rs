use std::io;
use std::time::Duration;

use atlas_contract::{DoorCode, FailureClass, FailureCode, Millis, OperationFailure, Retry};
use serde::{Serialize, Serializer};

use crate::RequestId;

/// The wait for something that is only starting. A late read says its own.
const SOON: Duration = Duration::from_millis(250);

/// What a caller is told of an ask that did not happen, by which its lines in the logs are found.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToldFailure {
    #[serde(flatten)]
    failure: OperationFailure,
    #[serde(serialize_with = "as_text")]
    request_id: RequestId,
}

impl ToldFailure {
    /// The same ask never can: only a new one helps.
    pub(crate) fn for_good(mut self) -> Self {
        self.failure.retry = Retry::Never;
        self
    }
}

fn as_text<S: Serializer>(request: &RequestId, serializer: S) -> Result<S::Ok, S::Error> {
    serializer.collect_str(request)
}

/// Why a dispatched call did not happen.
#[derive(Debug, thiserror::Error)]
pub enum Failure {
    #[error("no operation has this name")]
    UnknownOperation,
    #[error("the input does not decode into the operation's input")]
    InvalidInput(#[source] serde_json::Error),
    #[error("the operation refused with {code}")]
    Refused {
        code: &'static str,
        class: FailureClass,
    },
    #[error("the act door refused with {}", .code.code())]
    Door {
        code: DoorCode,
        /// What the disk answered where the act log could not be used.
        #[source]
        cause: Option<io::Error>,
    },
    #[error("no answer came before the operation's deadline")]
    DeadlinePassed { ask_again: Duration },
    #[error(transparent)]
    Defect(#[from] Defect),
}

/// Atlas's own fault: nothing the caller sends differently would help.
#[derive(Debug, thiserror::Error)]
pub enum Defect {
    #[error("the operation panicked")]
    Panicked,
    #[error("the answer does not write as JSON")]
    UnwritableAnswer(#[source] serde_json::Error),
    #[error(
        "a window holds as many streams open as it may, so its page opens them and closes none"
    )]
    TooManyStreams,
}

impl From<DoorCode> for Failure {
    fn from(code: DoorCode) -> Self {
        Self::Door { code, cause: None }
    }
}

impl Failure {
    pub(crate) fn refused(failure: &impl FailureCode) -> Self {
        Self::Refused {
            code: failure.code(),
            class: failure.class(),
        }
    }

    /// Its word, as the app log writes it too.
    pub fn code(&self) -> &'static str {
        self.said().0
    }

    /// Who must act on it.
    pub fn class(&self) -> FailureClass {
        self.said().1
    }

    /// What the disk answered. An error's text may name a path: a log takes its kind and number.
    pub fn disk_error(&self) -> Option<&io::Error> {
        match self {
            Self::Door { cause, .. } => cause.as_ref(),
            _ => None,
        }
    }

    /// The operation's own code, or one of the door's: the page knows both sets and no third.
    fn said(&self) -> (&'static str, FailureClass) {
        let door = match self {
            Self::Refused { code, class } => return (code, *class),
            Self::UnknownOperation => DoorCode::UnknownOperation,
            Self::InvalidInput(_) => DoorCode::InvalidInput,
            Self::Door { code, .. } => *code,
            Self::DeadlinePassed { .. } => DoorCode::DeadlinePassed,
            Self::Defect(_) => DoorCode::AtlasDefect,
        };
        (door.code(), door.class())
    }

    /// What a transport sends its caller.
    pub fn told_of(&self, request: RequestId) -> ToldFailure {
        ToldFailure {
            failure: self.told(),
            request_id: request,
        }
    }

    pub fn told(&self) -> OperationFailure {
        OperationFailure {
            code: self.code(),
            class: self.class(),
            retry: self.retry(),
        }
    }

    /// The one place that says who may ask again. No operation does: it says its class.
    fn retry(&self) -> Retry {
        match self.class() {
            FailureClass::Invalid
            | FailureClass::NotAllowed
            | FailureClass::Changed
            | FailureClass::Superseded
            | FailureClass::Defect => Retry::Never,
            FailureClass::Outside => Retry::Ask,
            FailureClass::NotNow => {
                let pause = match self {
                    Self::DeadlinePassed { ask_again } => *ask_again,
                    _ => SOON,
                };
                Retry::After {
                    after_ms: Millis::of(u64::try_from(pause.as_millis()).unwrap_or(u64::MAX)),
                }
            }
        }
    }
}
