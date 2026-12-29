use std::time::Duration;

use atlas_contract::{
    Budget, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, lists_codes, wire,
};

use crate::this_computer::ThisComputer;

/// macOS holds ports 5000 and 7000 for its AirPlay receiver, and only the person can switch it off.
pub(crate) struct AirplaySettingsOpen;

#[wire(input)]
pub(crate) struct AirplaySettingsOpenInput {}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum AirplaySettingsOpenFailure {
    NotOpened,
}

#[lists_codes]
impl FailureCode for AirplaySettingsOpenFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotOpened => "settings-not-opened",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotOpened => FailureClass::Outside,
        }
    }
}

impl Operation for AirplaySettingsOpen {
    const NAME: &'static str = "airplay_settings_open";
    const SUMMARY: &'static str =
        "Opens the page of macOS's settings that holds the switch of its AirPlay receiver.";
}

/// It changes nothing, and its page says when macOS did not take the request, so it is asked as a read is.
impl Fetch for AirplaySettingsOpen {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = AirplaySettingsOpenInput;
    type Output = ();
    type Failure = AirplaySettingsOpenFailure;
}

impl Fetches<AirplaySettingsOpen> for ThisComputer {
    fn fetch(
        &self,
        _: AirplaySettingsOpenInput,
        _: &Budget,
    ) -> Result<(), Halt<AirplaySettingsOpenFailure>> {
        machine_calls::settings_page::open_airplay()
            .then_some(())
            .ok_or(Halt::Refused(AirplaySettingsOpenFailure::NotOpened))
    }
}
