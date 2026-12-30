use std::time::SystemTime;

use act_door::{Became, Cleared, EffectOf, LineFollows, OfferOf, Performs, Record};
use atlas_contract::{Act, Budget, Halt, List, Operation, Text, wire};

use crate::build_output::{
    BuildOutput, BuildOutputStep, BuildOutputToClear, ClearedFolder, Folder, FolderNotCleared,
};
use agents_at_work::asked_repository::AskedRepository;

pub(crate) struct BuildOutputClear;

#[wire(input)]
pub(crate) struct BuildOutputClearInput {
    pub(crate) repository_path: AskedRepository,
    /// The reading whose amount the person saw: nothing goes that it did not count.
    pub(crate) reading_id: Text<LONGEST_ID>,
    pub(crate) step: BuildOutputStep,
    /// Of that, only the build output of these worktrees goes; `null` for that of every one. One that cannot be
    /// cleared now stays all the same.
    pub(crate) worktree_ids: Option<List<Text<LONGEST_ID>, 1_000>>,
}

/// The longest is of a worktree, which Git names after a folder.
const LONGEST_ID: usize = 1_024;

impl Operation for BuildOutputClear {
    const NAME: &'static str = "build_output_clear";
    const SUMMARY: &'static str = "Deletes Cargo build output that no build and no program uses, folder by folder, the longest unused first.";
}

impl Act for BuildOutputClear {
    type Input = BuildOutputClearInput;
    type Shown = BuildOutputToClear;
    type Did = ClearedFolder;
    type Failure = FolderNotCleared;
}

#[expect(
    clippy::needless_pass_by_value,
    reason = "an effect spends its proof, so it is good for one change"
)]
fn clear<Line>(
    cleared: Cleared<'_, Folder, SystemTime, Line>,
) -> Became<ClearedFolder, FolderNotCleared> {
    cleared.target().clear(*cleared.seen())
}

impl Performs<BuildOutputClear> for BuildOutput {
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
        let root = root.map_err(|_| Halt::Refused(FolderNotCleared::NotOffered))?;
        let only = input.worktree_ids.as_ref().map(List::as_slice);
        let is_asked = |id: &str| only.is_none_or(|only| only.iter().any(|one| one.as_str() == id));
        let reading = (!self.is_by_rule()).then(|| input.reading_id.as_str());
        self.offer_folders(&root, input.step, &is_asked, reading, budget)
    }

    fn look(&self, folder: &Folder) -> Result<SystemTime, FolderNotCleared> {
        folder.look()
    }

    fn recorded(folder: &Folder, seen: &SystemTime) -> Record {
        folder.recorded(*seen)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Folder, SystemTime>,
    ) -> Became<ClearedFolder, FolderNotCleared> {
        clear(cleared)
    }

    fn word(did: &ClearedFolder) -> &'static str {
        did.word()
    }

    fn recorded_after(did: &ClearedFolder) -> Record {
        did.recorded()
    }
}
