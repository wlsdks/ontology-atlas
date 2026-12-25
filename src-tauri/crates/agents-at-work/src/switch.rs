/// What the person chose for one read. The page keeps the choice and sends it when it opens; until
/// then nothing the switch covers is read.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Switch {
    #[default]
    Unread,
    On,
    Off,
}

impl Switch {
    pub const fn of(on: bool) -> Self {
        if on { Self::On } else { Self::Off }
    }

    pub const fn is_on(self) -> bool {
        matches!(self, Self::On)
    }
}
