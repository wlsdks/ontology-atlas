/// Why a dispatched call did not happen.
#[derive(Debug, thiserror::Error)]
pub enum Failure {
    #[error("no operation has this name")]
    UnknownOperation,
    #[error("the input does not decode into the operation's input")]
    InvalidInput(#[source] serde_json::Error),
    #[error("the operation refused with {0}")]
    Refused(&'static str),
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
    /// The word a transport sends its caller.
    pub fn code(&self) -> &'static str {
        match self {
            Self::UnknownOperation => "unknown-operation",
            Self::InvalidInput(_) => "invalid-input",
            Self::Refused(code) => code,
            Self::Defect(_) => "atlas-defect",
        }
    }
}
