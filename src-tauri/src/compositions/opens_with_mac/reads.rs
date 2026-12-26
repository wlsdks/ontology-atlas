use atlas_contract::wire;

#[wire(output)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(
    all(not(target_os = "macos"), not(test)),
    expect(dead_code, reason = "macOS alone answers")
)]
pub(crate) enum LoginOpening {
    On,
    Off,
    /// The person turned it off in System Settings, and only there it goes on again.
    TurnedOffInSettings,
    /// Not a Mac, or a run that only checks the app.
    NotHere,
}

/// What this domain's operations read.
#[derive(Clone, Debug)]
pub(crate) struct Reads {
    pub(super) ask: fn() -> LoginOpening,
}

impl Reads {
    pub(crate) fn of(ask: fn() -> LoginOpening) -> Self {
        Self { ask }
    }
}
