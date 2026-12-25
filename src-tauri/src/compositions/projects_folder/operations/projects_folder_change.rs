use std::path::PathBuf;

use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, List, Operation, Text, wire};
use folder_projects::{Desk, NotOpened};

/// A person's consent, and so an act: from its line on, Atlas may read and write in what was opened.
pub(crate) struct ProjectsFolderChange;

#[wire(input)]
pub(crate) struct ProjectsFolderChangeInput {
    pub(crate) change: ProjectsChange,
}

type Place = Text<4096>;

/// Each path is one the look or the open choice told.
#[wire(input)]
pub(crate) enum ProjectsChange {
    /// From the window: these of the folder that was looked through, and no other that was shown.
    Only { paths: List<Place, 1_000> },
    /// One more of the open folder.
    Open { path: Place },
    /// One less, or a new one turned down.
    Close { path: Place },
    /// The lost one of `path` stands where the person showed last, in the system's panel.
    Found { path: Place },
}

impl Operation for ProjectsFolderChange {
    const NAME: &'static str = "projects_folder_change";
    const SUMMARY: &'static str =
        "Opens or closes projects of the picked folder, and keeps the choice for the next time.";
}

impl Act for ProjectsFolderChange {
    type Input = ProjectsFolderChangeInput;
    type Shown = ();
    type Did = ();
    type Failure = NotOpened;
}

pub(crate) struct Choice {
    folder: PathBuf,
    change: ProjectsChange,
}

/// The folder whose projects it changes, as another may have been picked since.
#[derive(PartialEq)]
pub(crate) struct Within(PathBuf);

fn folder_of(desk: &Desk, change: &ProjectsChange) -> Result<PathBuf, NotOpened> {
    match change {
        ProjectsChange::Only { .. } => desk.looked_through(),
        ProjectsChange::Open { .. }
        | ProjectsChange::Close { .. }
        | ProjectsChange::Found { .. } => desk.open_folder(),
    }
}

impl Performs<ProjectsFolderChange> for Desk {
    type Target = Choice;
    type Seen = Within;

    fn offer(
        &self,
        input: ProjectsFolderChangeInput,
        _: &Budget,
    ) -> OfferOf<ProjectsFolderChange, Self> {
        let change = input.change;
        let folder = folder_of(self, &change).map_err(Halt::Refused)?;
        let seen = Within(folder.clone());
        Ok(Offered {
            shown: (),
            targets: vec![(Choice { folder, change }, seen)],
        })
    }

    fn look(&self, choice: &Choice) -> Result<Within, NotOpened> {
        folder_of(self, &choice.change).map(Within)
    }

    fn recorded(choice: &Choice, _: &Within) -> Record {
        let (opened, closed) = match &choice.change {
            ProjectsChange::Only { paths } => (paths.as_slice().len(), 0),
            ProjectsChange::Open { .. } | ProjectsChange::Found { .. } => (1, 0),
            ProjectsChange::Close { .. } => (0, 1),
        };
        let number = |count: usize| u64::try_from(count).unwrap_or(u64::MAX);
        Record::default()
            .place("folder", &choice.folder)
            .number("open", number(opened))
            .number("close", number(closed))
    }

    fn perform(&self, cleared: Cleared<'_, Choice, Within>) -> Became<(), NotOpened> {
        let done = match &cleared.target().change {
            ProjectsChange::Only { paths } => {
                let paths = paths.as_slice().iter().map(Text::as_str);
                self.open(&paths.map(PathBuf::from).collect())
            }
            ProjectsChange::Open { path } => self.set_open(path.as_str(), true),
            ProjectsChange::Close { path } => self.set_open(path.as_str(), false),
            ProjectsChange::Found { path } => self.follow_shown(path.as_str()),
        };
        match done {
            Ok(()) => Became::Done(()),
            Err(why) => Became::NotDone(why),
        }
    }
}

#[cfg(test)]
#[path = "projects_folder_change_tests.rs"]
pub(crate) mod tests;
