use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Text, wire};

use crate::Desk;
use crate::app_list::{AppsFound, apps_found};
use crate::system_calls::installed_apps::installed_apps;

pub(crate) struct HandApps;

#[wire(input)]
pub(crate) struct HandAppsInput {
    /// A part of a name. Every app has an empty one.
    find: Text<200>,
}

impl Operation for HandApps {
    const NAME: &'static str = "hand_apps";
    const SUMMARY: &'static str =
        "The apps of this Mac by name, and which of them an agent can never use.";
}

impl Fetch for HandApps {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = HandAppsInput;
    type Output = AppsFound;
    type Failure = Infallible;
}

impl Fetches<HandApps> for Desk {
    fn fetch(&self, input: HandAppsInput, _: &Budget) -> Result<AppsFound, Halt<Infallible>> {
        Ok(apps_found(
            installed_apps(),
            input.find.as_str(),
            self.picks(),
        ))
    }
}
