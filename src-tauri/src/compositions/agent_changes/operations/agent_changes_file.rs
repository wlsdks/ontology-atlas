use std::time::Duration;

use agent_steps::FileCopy;
use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use changed_file::Shows;

use crate::compositions::agent_changes::failure::AgentChangesFailure;
use crate::compositions::agent_changes::reads::{LONGEST_PATH, Reads, shows};

pub(crate) struct AgentChangesFile;

#[wire(input)]
pub(crate) struct AgentChangesFileInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    /// As `agent_changes` gave it.
    request: Text<36>,
    path: Text<LONGEST_PATH>,
}

#[wire(output)]
#[derive(Debug)]
pub(crate) enum AgentChangesFileOutput {
    Read {
        shows: Shows,
    },
    /// The file was too large to be copied, or its copies are gone.
    NotKept,
}

impl Operation for AgentChangesFile {
    const NAME: &'static str = "agent_changes_file";
    const SUMMARY: &'static str =
        "What one request to an agent changed in one file, line by line, as it stood right after.";
}

impl Fetch for AgentChangesFile {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = AgentChangesFileInput;
    type Output = AgentChangesFileOutput;
    type Failure = AgentChangesFailure;

    fn subject(input: &AgentChangesFileInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<AgentChangesFile> for Reads {
    fn fetch(
        &self,
        input: AgentChangesFileInput,
        _: &Budget,
    ) -> Result<AgentChangesFileOutput, Halt<AgentChangesFailure>> {
        let of = self
            .repository(&input.repository_path)
            .map_err(Halt::Refused)?;
        let requests = of.requests();
        let mut requests = requests.iter();
        let request = requests.find(|one| one.request.to_string() == input.request.as_str());
        let from_to = request.and_then(|one| one.files().remove(input.path.as_str()));
        let Some(from_to) = from_to else {
            return Err(Halt::Refused(AgentChangesFailure::NotKept));
        };
        let text = |copy: Option<&FileCopy>| match copy {
            None => Some(None),
            Some(copy) => {
                let desk = self.desk.as_deref()?;
                desk.copied(&of.folders.shared, copy).map(Some)
            }
        };
        let texts = (text(from_to.before.as_ref()), text(from_to.after.as_ref()));
        Ok(match texts {
            (Some(before), Some(after)) => AgentChangesFileOutput::Read {
                shows: shows(before, after),
            },
            _ => AgentChangesFileOutput::NotKept,
        })
    }
}
