use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Text, wire};

use super::panel_talks::TalksOf;
use crate::compositions::task_asks::reads::Reads;

const LONGEST_TYPED: usize = 400;

pub(crate) struct TalkFiles;

#[wire(input)]
pub(crate) struct TalkFilesInput {
    of: TalksOf,
    /// What stands behind the `@`. Empty for what is right in the folder.
    typed: Text<LONGEST_TYPED>,
}

#[wire(output)]
#[derive(Debug)]
pub(crate) struct TalkFilesOutput {
    /// From the folder the conversation runs in, the best first. A folder ends with `/`.
    names: Vec<String>,
}

impl Operation for TalkFiles {
    const NAME: &'static str = "talk_files";
    const SUMMARY: &'static str = "The files and folders of a conversation's folder whose names fit what is typed, without those Git ignores or that keep secrets.";
}

impl Fetch for TalkFiles {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = TalkFilesInput;
    type Output = TalkFilesOutput;
    type Failure = Infallible;
}

impl Fetches<TalkFiles> for Reads {
    fn fetch(
        &self,
        TalkFilesInput { of, typed }: TalkFilesInput,
        budget: &Budget,
    ) -> Result<TalkFilesOutput, Halt<Infallible>> {
        let names = match self.app.place_of(&of.folder, &of.run()) {
            Ok(place) => (self.app.files_named)(place.folder(), typed.as_str(), budget)?,
            Err(_) => Vec::new(),
        };
        Ok(TalkFilesOutput { names })
    }
}
