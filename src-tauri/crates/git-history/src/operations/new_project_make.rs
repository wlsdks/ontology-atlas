use std::path::{Path, PathBuf};

use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, Text, wire};
use git_calls::own_commit::has_identity;

use super::new_project_clone::NewProjectMade;
use crate::new_project::{CannotMake, LONGEST_NAME, NewProjectFailure, Wanted, made};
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

pub(super) fn is_free(folder: &Path) -> Result<(), NewProjectFailure> {
    match folder.symlink_metadata() {
        Ok(_) => Err(NewProjectFailure::Cannot(CannotMake::Taken)),
        Err(_) => Ok(()),
    }
}

impl Performs<NewProjectMake> for Reads {
    type Target = PathBuf;
    /// The folder is still free.
    type Seen = ();

    fn offer(&self, input: NewProjectMakeInput, _: &Budget) -> OfferOf<NewProjectMake, Self> {
        let wanted = Wanted::Empty(input.name.as_str().to_string());
        let folder = self.new_projects.folder_for(&wanted);
        let folder = folder.map_err(|why| Halt::Refused(NewProjectFailure::Cannot(why)))?;
        if folder.to_string_lossy() != input.folder.as_str() {
            return Err(Halt::Refused(NewProjectFailure::PlaceChanged));
        }
        // Asked before anything is made, since a repository without its first commit starts no worktree.
        let place = folder.parent().unwrap_or(&folder);
        match has_identity(place, &[]) {
            Ok(true) => {}
            Ok(false) => return Err(Halt::Refused(NewProjectFailure::NoIdentity)),
            Err(_) => return Err(Halt::Refused(NewProjectFailure::NoGit)),
        }
        Ok(Offered {
            shown: (),
            targets: vec![(folder, ())],
        })
    }

    fn look(&self, folder: &PathBuf) -> Result<(), NewProjectFailure> {
        is_free(folder)
    }

    fn recorded(folder: &PathBuf, (): &()) -> Record {
        Record::default().place("folder", folder)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, PathBuf, ()>,
    ) -> Became<NewProjectMade, NewProjectFailure> {
        let folder = cleared.target();
        match made(cleared.turn(), &self.new_projects, folder) {
            Ok(()) => Became::Done(NewProjectMade::at(folder)),
            Err(why) => Became::NotDone(why),
        }
    }

    fn claims(_: &[(PathBuf, ())]) -> Vec<Claim> {
        vec![Claim::named("new-project", "one")]
    }
}
