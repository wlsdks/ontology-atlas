/// What the person chose for one read. The page keeps the choice and sends it when it opens; until
/// then nothing the switch covers is read.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub(super) enum Switch {
    #[default]
    Unread,
    On,
    Off,
}

impl Switch {
    pub(super) const fn of(on: bool) -> Self {
        if on { Self::On } else { Self::Off }
    }

    pub(super) const fn is_on(self) -> bool {
        matches!(self, Self::On)
    }
}
