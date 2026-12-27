use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use base64::Engine as _;
use base64::prelude::BASE64_STANDARD;

use crate::Desk;

/// The page asks for the icons of a whole list at once, which has just been read.
const LISTED_FOR: Duration = Duration::from_secs(60);

pub(crate) struct HandAppIcon;

#[wire(input)]
pub(crate) struct HandAppIconInput {
    /// The bundle identifier of an app `hand_apps` or `hand_state` told.
    id: Text<255>,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct AppIcon {
    /// 64 by 64 points in base64, or `null` for an app without one.
    pub(crate) png: Option<String>,
}

impl Operation for HandAppIcon {
    const NAME: &'static str = "hand_app_icon";
    const SUMMARY: &'static str = "The icon of one app of this Mac.";
}

impl Fetch for HandAppIcon {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = HandAppIconInput;
    type Output = AppIcon;
    type Failure = Infallible;

    fn subject(input: &HandAppIconInput) -> Option<Subject> {
        Some(Subject::of(input.id.as_str()))
    }
}

impl Fetches<HandAppIcon> for Desk {
    /// Of the first copy, where there are several.
    fn fetch(&self, input: HandAppIconInput, _: &Budget) -> Result<AppIcon, Halt<Infallible>> {
        let apps = self.apps(LISTED_FOR);
        let app = apps
            .iter()
            .find(|app| app.copy.id.as_str() == input.id.as_str());
        let png = app.and_then(|app| self.parts().computer.icon(&app.copy.path));
        Ok(AppIcon {
            png: png.map(|png| BASE64_STANDARD.encode(png)),
        })
    }
}
