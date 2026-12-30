use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};

use crate::new_project::{CannotMake, LONGEST_ADDRESS, LONGEST_NAME, Wanted};
use crate::reads::Reads;

pub(crate) struct NewProjectLook;

#[wire(input)]
pub(crate) struct NewProjectLookInput {
    wanted: Option<NewProjectWanted>,
}

#[wire(input)]
#[derive(Debug)]
pub(crate) enum NewProjectWanted {
    Clone { address: Text<LONGEST_ADDRESS> },
    Empty { name: Text<LONGEST_NAME> },
}

/// Where a project would be made of what is typed now.
#[wire(output)]
pub(crate) struct NewProjectSeen {
    /// The folder that would hold it; null until the person shows one.
    place: Option<String>,
    /// Its own folder; null where it cannot be made.
    folder: Option<String>,
    /// The computer it is downloaded from.
    host: Option<String>,
    cannot: Option<CannotMake>,
}

impl Operation for NewProjectLook {
    const NAME: &'static str = "new_project_look";
    const SUMMARY: &'static str =
        "Which folder a cloned or an empty project would get, or why it cannot be made.";
}

impl Fetch for NewProjectLook {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = NewProjectLookInput;
    type Output = NewProjectSeen;
    type Failure = Infallible;

    fn subject(input: &NewProjectLookInput) -> Option<Subject> {
        Some(Subject::of(&format!("{:?}", input.wanted)))
    }
}

impl NewProjectWanted {
    fn read(&self) -> Result<Wanted, CannotMake> {
        match self {
            Self::Clone { address } => Wanted::clone_of(address.as_str()),
            Self::Empty { name } => Ok(Wanted::Empty(name.as_str().to_string())),
        }
    }
}

impl Fetches<NewProjectLook> for Reads {
    fn fetch(
        &self,
        input: NewProjectLookInput,
        _: &Budget,
    ) -> Result<NewProjectSeen, Halt<Infallible>> {
        let wanted = input.wanted.as_ref().map(NewProjectWanted::read);
        let host = match &wanted {
            Some(Ok(Wanted::Clone(address))) => Some(address.host().to_string()),
            _ => None,
        };
        let folder = wanted.map(|wanted| wanted.and_then(|it| self.new_projects.folder_for(&it)));
        let text = |path: std::path::PathBuf| path.to_string_lossy().into_owned();
        Ok(NewProjectSeen {
            place: self.new_projects.place().map(text),
            host,
            cannot: folder.as_ref().and_then(|it| it.as_ref().err().copied()),
            folder: folder.and_then(Result::ok).map(text),
        })
    }
}
