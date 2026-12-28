use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};

use crate::compositions::tickets::reads::Reads;
use crate::compositions::tickets::row::{LONGEST_PATH, TicketsStamp};

pub(crate) struct TicketsStampAsked;

#[wire(input)]
pub(crate) struct TicketsStampInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
}

#[wire(output)]
pub(crate) struct TicketsStampOutput {
    /// `null` where `tickets_list` would answer `unread`.
    stamp: Option<TicketsStamp>,
}

impl Operation for TicketsStampAsked {
    const NAME: &'static str = "tickets_stamp";
    const SUMMARY: &'static str =
        "Whether the tickets of a repository, or where they stand, changed since they were listed.";
}

impl Fetch for TicketsStampAsked {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = TicketsStampInput;
    type Output = TicketsStampOutput;
    type Failure = Infallible;

    fn subject(input: &TicketsStampInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<TicketsStampAsked> for Reads {
    fn fetch(
        &self,
        input: TicketsStampInput,
        _: &Budget,
    ) -> Result<TicketsStampOutput, Halt<Infallible>> {
        let Ok(asked) = self.asked(input.repository_path.as_str()) else {
            return Ok(TicketsStampOutput { stamp: None });
        };
        let talks = (self.needs.talks)();
        let stamp = asked.repository.stamp(&asked.store, &talks);
        let stamp = stamp.ok().map(|(stamp, of_files)| {
            self.look_later(&asked, of_files);
            stamp
        });
        Ok(TicketsStampOutput { stamp })
    }
}
