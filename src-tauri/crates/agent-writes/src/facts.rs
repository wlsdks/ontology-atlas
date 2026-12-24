/// The person's setting Ask before every write, as it stands when a write is judged.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Asking {
    EveryWrite,
    ByTheRule,
}

/// Whether the turn took the copy an undo restores.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Undo {
    Ready,
    NotReady,
}

/// Whether the undo store copies the files a write touches.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Copies {
    EveryFile,
    /// At least one is not copied, or the store did not say.
    NotEvery,
}
