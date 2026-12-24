use act_door::{Became, Cleared, OfferOf, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, wire};

use crate::work_status::asked_repository::AskedRepository;
use crate::work_status::build_output::{BuildOutputStep, ClearedFolder, NotCleared};
use crate::work_status::running::Running;

pub(crate) struct BuildOutputClear;

#[wire(input)]
pub(crate) struct BuildOutputClearInput {
    pub(crate) repository_path: AskedRepository,
    pub(crate) step: BuildOutputStep,
}

impl Operation for BuildOutputClear {
    const NAME: &'static str = "build_output_clear";
    const SUMMARY: &'static str = "Deletes Cargo build output that no build and no program uses, folder by folder, the longest unused first.";
}

impl Act for BuildOutputClear {
    type Input = BuildOutputClearInput;
    /// The button says it all.
    type Shown = ();
    type Did = ClearedFolder;
    type Failure = NotCleared;
}

impl Performs<BuildOutputClear> for Running {
    type Target = ();
    type Seen = bool;

    fn offer(&self, input: BuildOutputClearInput, _: &Budget) -> OfferOf<BuildOutputClear, Self> {
        let _ = (input.repository_path, input.step);
        Err(Halt::Refused(NotCleared::NotOffered))
    }

    fn look(&self, (): &()) -> Result<bool, NotCleared> {
        Err(NotCleared::NotOffered)
    }

    fn recorded((): &(), _: &bool) -> Record {
        Record::default()
    }

    fn perform(&self, _: Cleared<'_, (), bool>) -> Became<ClearedFolder, NotCleared> {
        Became::NotDone(NotCleared::NotOffered)
    }
}
