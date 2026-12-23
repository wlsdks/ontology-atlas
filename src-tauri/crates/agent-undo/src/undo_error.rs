//! Why the store could not do what it was asked. The text is a code the app maps to a sentence.

use std::fmt;
use std::io;

use confined_files::StoredError;

#[derive(Debug)]
pub enum UndoError {
    /// Another conversation's turn is open in this vault, so its writes and this one's could not
    /// be told apart.
    TurnOpenElsewhere,
    /// The turn named is not the one open.
    NoOpenTurn,
    /// A turn is open in this vault: an undo now would be counted as that turn's write.
    TurnRunning,
    /// More Markdown files than the store copies.
    VaultTooLarge,
    /// The vault's folder itself could not be listed whole, so a scan could not tell which of its
    /// files changed. A folder below it that could not be listed is left out of the turn instead.
    FolderUnreadable,
    /// A file changed every time it was read.
    FileKeptChanging(String),
    /// A file larger than a note the walk reads (`VAULT_NOTE_MAX_BYTES`): it is not copied, so a
    /// group naming it is never put back.
    FileTooLarge(String),
    UnknownConversation,
    UnknownGroup,
    /// A kept copy is missing or no longer hashes to its name.
    CopyDamaged,
    /// Putting a file back failed; the files already put back were returned to the turn's bytes.
    Write {
        path: String,
        message: String,
    },
    /// The undo stopped after some files moved: part of what was asked is back and the rest is not.
    /// The next undo goes on from there.
    Partway(Box<Self>),
    /// A newer Atlas wrote a record of the store: it is kept as it is, and nothing is written over it.
    WrittenByNewerAtlas,
    Io(io::Error),
}

impl fmt::Display for UndoError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::TurnOpenElsewhere => formatter.write_str("turn-open-elsewhere"),
            Self::NoOpenTurn => formatter.write_str("no-open-turn"),
            Self::TurnRunning => formatter.write_str("turn-running"),
            Self::VaultTooLarge => formatter.write_str("vault-too-large"),
            Self::FolderUnreadable => formatter.write_str("folder-unreadable"),
            Self::FileKeptChanging(path) => write!(formatter, "file-kept-changing: {path}"),
            Self::FileTooLarge(path) => write!(formatter, "file-too-large: {path}"),
            Self::UnknownConversation => formatter.write_str("unknown-conversation"),
            Self::UnknownGroup => formatter.write_str("unknown-group"),
            Self::CopyDamaged => formatter.write_str("copy-damaged"),
            Self::Write { path, message } => write!(formatter, "write-failed: {path}: {message}"),
            Self::Partway(reason) => write!(formatter, "undo-partway: {reason}"),
            Self::WrittenByNewerAtlas => formatter.write_str("undo-store-newer"),
            Self::Io(error) => write!(formatter, "store-unavailable: {error}"),
        }
    }
}

impl std::error::Error for UndoError {}

impl From<io::Error> for UndoError {
    fn from(error: io::Error) -> Self {
        Self::Io(error)
    }
}

impl From<StoredError> for UndoError {
    fn from(error: StoredError) -> Self {
        match error {
            StoredError::WrittenByNewerAtlas => Self::WrittenByNewerAtlas,
            StoredError::Changed | StoredError::Io(_) => Self::Io(error.into()),
        }
    }
}

impl From<serde_json::Error> for UndoError {
    fn from(error: serde_json::Error) -> Self {
        Self::Io(io::Error::other(error))
    }
}
