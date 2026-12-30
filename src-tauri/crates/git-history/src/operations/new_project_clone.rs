use std::path::PathBuf;

use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, Text, wire};

use crate::new_project::{Address, LONGEST_ADDRESS, NewProjectFailure, Wanted, cloned};
use crate::reads::Reads;

/// A repository downloaded into a new folder. It reaches the computer its address names, with the sign-in
/// the person's own Git has.
pub(crate) struct NewProjectClone;

#[wire(input)]
pub(crate) struct NewProjectCloneInput {
    address: Text<LONGEST_ADDRESS>,
    /// As the look told it.
    folder: Text<4096>,
}

/// The project that is there now, which Atlas may read.
#[wire(output)]
pub(crate) struct NewProjectMade {
    pub(super) folder: String,
}

pub(crate) struct ToClone {
    address: Address,
    folder: PathBuf,
}

impl Operation for NewProjectClone {
    const NAME: &'static str = "new_project_clone";
    const SUMMARY: &'static str = "Clones a repository into a new folder.";
}

impl Act for NewProjectClone {
    type Input = NewProjectCloneInput;
    type Shown = ();
    type Did = NewProjectMade;
    type Failure = NewProjectFailure;
}

impl Performs<NewProjectClone> for Reads {
    type Target = ToClone;
    /// The folder is still free.
    type Seen = ();

    fn offer(&self, input: NewProjectCloneInput, _: &Budget) -> OfferOf<NewProjectClone, Self> {
        self.new_projects.offered();
        let cannot = |why| Halt::Refused(NewProjectFailure::Cannot(why));
        let wanted = Wanted::clone_of(input.address.as_str()).map_err(cannot)?;
        let folder = self.new_projects.folder_for(&wanted).map_err(cannot)?;
        let Wanted::Clone(address) = wanted else {
            return Err(Halt::Refused(NewProjectFailure::PlaceChanged));
        };
        if folder.to_string_lossy() != input.folder.as_str() {
            return Err(Halt::Refused(NewProjectFailure::PlaceChanged));
        }
        Ok(Offered {
            shown: (),
            targets: vec![(ToClone { address, folder }, ())],
        })
    }

    fn look(&self, target: &ToClone) -> Result<(), NewProjectFailure> {
        super::new_project_make::is_free(&target.folder)
    }

    fn recorded(target: &ToClone, (): &()) -> Record {
        Record::default()
            .place("folder", &target.folder)
            .name("host", target.address.host())
    }

    fn perform(
        &self,
        cleared: Cleared<'_, ToClone, ()>,
    ) -> Became<NewProjectMade, NewProjectFailure> {
        let ToClone { address, folder } = cleared.target();
        match cloned(cleared.turn(), &self.new_projects, address, folder) {
            Ok(()) => Became::Done(NewProjectMade::at(folder)),
            Err(why) => Became::NotDone(why),
        }
    }

    fn claims(_: &[(ToClone, ())]) -> Vec<Claim> {
        // One at a time, as the page tells of one and stops one.
        vec![Claim::named("new-project", "one")]
    }
}

impl NewProjectMade {
    pub(super) fn at(folder: &std::path::Path) -> Self {
        Self {
            folder: folder.to_string_lossy().into_owned(),
        }
    }
}
