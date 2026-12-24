use thiserror::Error;

/// Why a file is not a record the archive accepts, in the words an agent is given.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum RecordFault {
    #[error("Analysis record was written by a newer Atlas, so this Atlas cannot read it.")]
    Newer,
    /// The first rule it breaks.
    #[error("{0}")]
    Broken(String),
}

impl RecordFault {
    pub fn new(message: impl Into<String>) -> Self {
        Self::Broken(message.into())
    }
}
