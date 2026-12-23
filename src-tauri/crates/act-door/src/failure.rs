use atlas_contract::{FailureClass, FailureCode};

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
    #[error("no answer came before the operation's deadline")]
    DeadlinePassed,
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
}

impl Failure {
    pub(crate) fn refused(failure: &impl FailureCode) -> Self {
        Self::Refused {
            code: failure.code(),
            class: failure.class(),
        }
    }

    /// The word a transport sends its caller.
    pub fn code(&self) -> &'static str {
        match self {
            Self::UnknownOperation => "unknown-operation",
            Self::InvalidInput(_) => "invalid-input",
            Self::Refused { code, .. } => code,
            Self::DeadlinePassed => "deadline-passed",
            Self::Defect(_) => "atlas-defect",
        }
    }

    /// Who must act on it.
    pub fn class(&self) -> FailureClass {
        match self {
            Self::UnknownOperation | Self::InvalidInput(_) => FailureClass::Invalid,
            Self::Refused { class, .. } => *class,
            Self::DeadlinePassed => FailureClass::NotNow,
            Self::Defect(_) => FailureClass::Defect,
        }
    }
}
