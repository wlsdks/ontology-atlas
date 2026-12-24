use std::time::SystemTime;

use act_door::{Became, Cleared, EffectOf, LineFollows, OfferOf, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, wire};

use crate::work_status::asked_repository::AskedRepository;
use crate::work_status::build_output::{BuildOutputStep, ClearedFolder, Folder, NotCleared};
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

#[expect(
    clippy::needless_pass_by_value,
    reason = "an effect spends its proof, so it is good for one change"
)]
fn clear<Line>(
    cleared: Cleared<'_, Folder, SystemTime, Line>,
) -> Became<ClearedFolder, NotCleared> {
    cleared.target().clear(*cleared.seen())
}

impl Performs<BuildOutputClear> for Running {
    type Target = Folder;
    /// When the folder was last used. What else the rule asks is a refusal of `look`.
    type Seen = SystemTime;

    /// The next build makes all of it again. The one act that says so.
    const REMOVES_REMADE: Option<EffectOf<BuildOutputClear, Self, LineFollows>> =
        Some(|_, cleared| clear(cleared));

    fn offer(
        &self,
        input: BuildOutputClearInput,
        budget: &Budget,
    ) -> OfferOf<BuildOutputClear, Self> {
        let root = input.repository_path.granted();
        let root = root.map_err(|_| Halt::Refused(NotCleared::NotOffered))?;
        self.build_output.offer(&root, input.step, budget)
    }

    fn look(&self, folder: &Folder) -> Result<SystemTime, NotCleared> {
        folder.look()
    }

    fn recorded(folder: &Folder, seen: &SystemTime) -> Record {
        folder.recorded(*seen)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Folder, SystemTime>,
    ) -> Became<ClearedFolder, NotCleared> {
        clear(cleared)
    }

    fn word(did: &ClearedFolder) -> &'static str {
        if did.is_cut_short() {
            "cut-short"
        } else {
            "done"
        }
    }

    fn recorded_after(did: &ClearedFolder) -> Record {
        did.recorded()
    }
}
