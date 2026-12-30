use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, ByteSize, Fetch, Fetches, Halt, Operation, Subject, wire};

use crate::reads::Reads;

pub(crate) struct NewProjectStanding;

#[wire(input)]
pub(crate) struct NewProjectStandingInput {}

#[wire(output)]
pub(crate) struct NewProjectNow {
    /// What a clone under way has downloaded; null while none runs.
    received_bytes: Option<ByteSize>,
    /// What Git said of the last one that failed, without its address.
    said: Option<String>,
    /// The folder the last one that failed could not clear.
    left: Option<String>,
}

impl Operation for NewProjectStanding {
    const NAME: &'static str = "new_project_standing";
    const SUMMARY: &'static str = "How far the clone under way is, or why the last one failed.";
}

impl Fetch for NewProjectStanding {
    const DEADLINE: Duration = Duration::from_secs(3);
    type Input = NewProjectStandingInput;
    type Output = NewProjectNow;
    type Failure = Infallible;

    fn subject(_: &NewProjectStandingInput) -> Option<Subject> {
        None
    }
}

impl Fetches<NewProjectStanding> for Reads {
    fn fetch(
        &self,
        _: NewProjectStandingInput,
        _: &Budget,
    ) -> Result<NewProjectNow, Halt<Infallible>> {
        let (received_bytes, said, left) = self.new_projects.told();
        Ok(NewProjectNow {
            received_bytes,
            said,
            left: left.map(|folder| folder.to_string_lossy().into_owned()),
        })
    }
}
