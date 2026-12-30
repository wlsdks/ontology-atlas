use std::path::PathBuf;

use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, Text, wire};

use super::new_project_clone::NewProjectMade;
use crate::new_project::{FreePlace, LONGEST_NAME, NewProjectFailure, Wanted, made};
use crate::reads::Reads;

/// A new folder with a repository and an empty first commit.
pub(crate) struct NewProjectMake;

#[wire(input)]
pub(crate) struct NewProjectMakeInput {
    name: Text<LONGEST_NAME>,
    /// As the look told it.
    folder: Text<4096>,
}

impl Operation for NewProjectMake {
    const NAME: &'static str = "new_project_make";
    const SUMMARY: &'static str =
        "Makes a new folder with a Git repository and an empty first commit.";
}

impl Act for NewProjectMake {
    type Input = NewProjectMakeInput;
    type Shown = ();
    type Did = NewProjectMade;
    type Failure = NewProjectFailure;
}

impl Performs<NewProjectMake> for Reads {
    type Target = PathBuf;
    type Seen = FreePlace;

    fn offer(&self, input: NewProjectMakeInput, _: &Budget) -> OfferOf<NewProjectMake, Self> {
        self.new_projects.offered();
        let wanted = Wanted::Empty(input.name.as_str().to_string());
        let folder = self.new_projects.folder_for(&wanted);
        let folder = folder.map_err(|why| Halt::Refused(NewProjectFailure::Cannot(why)))?;
        if folder.to_string_lossy() != input.folder.as_str() {
            return Err(Halt::Refused(NewProjectFailure::PlaceChanged));
        }
        let seen =
            FreePlace::of(&folder).map_err(|why| Halt::Refused(NewProjectFailure::Cannot(why)))?;
        Ok(Offered {
            shown: (),
            targets: vec![(folder, seen)],
        })
    }

    fn look(&self, folder: &PathBuf) -> Result<FreePlace, NewProjectFailure> {
        FreePlace::of(folder).map_err(NewProjectFailure::Cannot)
    }

    fn recorded(folder: &PathBuf, _: &FreePlace) -> Record {
        Record::default().place("folder", folder)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, PathBuf, FreePlace>,
    ) -> Became<NewProjectMade, NewProjectFailure> {
        let folder = cleared.target();
        match made(cleared.turn(), &self.new_projects, folder) {
            Ok(()) => Became::Done(NewProjectMade::at(folder)),
            Err(why) => Became::NotDone(why),
        }
    }

    fn claims(_: &[(PathBuf, FreePlace)]) -> Vec<Claim> {
        vec![Claim::named("new-project", "one")]
    }
}
