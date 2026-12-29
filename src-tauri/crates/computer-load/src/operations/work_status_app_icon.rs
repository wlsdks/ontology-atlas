use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use base64::Engine as _;
use base64::prelude::BASE64_STANDARD;
use machine_facts::Known;

use crate::this_computer::ThisComputer;

/// Of an app a program of the last reading of load belongs to, and of no other.
pub(crate) struct WorkStatusAppIcon;

#[wire(input)]
pub(crate) struct WorkStatusAppIconInput {
    /// The bundle identifier `work_status_load` told of a program or of a port.
    app: Text<255>,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct ProgramIcon {
    /// 64 by 64 points in base64; `null` for an app that is not in the last reading, and while load is
    /// not switched on.
    png: Option<String>,
}

impl Operation for WorkStatusAppIcon {
    const NAME: &'static str = "work_status_app_icon";
    const SUMMARY: &'static str =
        "The icon of an app that a program of the last reading belongs to.";
}

impl Fetch for WorkStatusAppIcon {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = WorkStatusAppIconInput;
    type Output = ProgramIcon;
    type Failure = Infallible;

    fn subject(input: &WorkStatusAppIconInput) -> Option<Subject> {
        Some(Subject::of(input.app.as_str()))
    }
}

impl Fetches<WorkStatusAppIcon> for ThisComputer {
    fn fetch(
        &self,
        input: WorkStatusAppIconInput,
        budget: &Budget,
    ) -> Result<ProgramIcon, Halt<Infallible>> {
        let Some(Known::Yes(load)) = self.running.load(budget)? else {
            return Ok(ProgramIcon { png: None });
        };
        let png = load
            .app_folder(input.app.as_str())
            .and_then(machine_calls::running_app::icon);
        Ok(ProgramIcon {
            png: png.map(|png| BASE64_STANDARD.encode(png)),
        })
    }
}
