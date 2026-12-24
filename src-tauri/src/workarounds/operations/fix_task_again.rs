use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Text, wire};
use std::convert::Infallible;

use crate::workarounds::fix_start;
use crate::workarounds::fix_worktree::deletion::Fixes;

pub(crate) struct FixTaskAgain;

#[wire(input)]
pub(crate) struct FixTaskAgainInput {
    vault_path: Text<4096>,
    /// `atlas/fix-…`, as the list of fixes names it.
    branch: Text<255>,
}

impl Operation for FixTaskAgain {
    const NAME: &'static str = "fix_task_again";
    const SUMMARY: &'static str =
        "The task of a fix Atlas started, for a new conversation that goes on with it.";
}

impl Fetch for FixTaskAgain {
    const DEADLINE: Duration = Duration::from_secs(60);
    type Input = FixTaskAgainInput;
    /// Null where it cannot be written: the fix is gone, or its place no longer owns what was counted.
    type Output = Option<String>;
    type Failure = Infallible;
}

impl Fetches<FixTaskAgain> for Fixes {
    fn fetch(
        &self,
        fix: FixTaskAgainInput,
        _: &Budget,
    ) -> Result<Option<String>, Halt<Infallible>> {
        let app = self.app();
        let task = app.root().and_then(|root| {
            let (starts, counted) = (app.starts(), app.counted());
            let (vault, branch) = (fix.vault_path.as_str(), fix.branch.as_str());
            fix_start::task_again(starts, counted, &root, vault, branch)
        });
        Ok(task.ok())
    }
}
