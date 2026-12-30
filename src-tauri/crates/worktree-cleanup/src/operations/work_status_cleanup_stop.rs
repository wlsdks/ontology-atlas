use std::convert::Infallible;

use atlas_contract::{Cue, Gives, Operation, Text, wire};

use crate::cleaning::Cleaning;

/// A cue and no act: it changes nothing on the disk and only leaves worktrees and branches alone, so it
/// needs no line in the act log. The removal's own answer says which targets it left.
pub(crate) struct WorkStatusCleanupStop;

#[wire(input)]
pub(crate) struct WorkStatusCleanupStopInput {
    /// As the offer of that removal told it. One that is over stays as it ended.
    stop_id: Text<64>,
}

impl Operation for WorkStatusCleanupStop {
    const NAME: &'static str = "work_status_cleanup_stop";
    const SUMMARY: &'static str = "Ends one removal of worktrees and branches after the one being removed, or before its first.";
}

impl Cue for WorkStatusCleanupStop {
    const NEVER_WAITS: &'static str =
        "it sets one mark in memory, which the removal reads before each worktree";
    type Input = WorkStatusCleanupStopInput;
    type Failure = Infallible;
}

impl Gives<WorkStatusCleanupStop> for Cleaning {
    #[cfg(not(windows))]
    fn give(&self, input: WorkStatusCleanupStopInput) -> Result<(), Infallible> {
        self.stops.stop(input.stop_id.as_str());
        Ok(())
    }

    /// No removal is offered there, so none carries this name.
    #[cfg(windows)]
    fn give(&self, input: WorkStatusCleanupStopInput) -> Result<(), Infallible> {
        drop(input.stop_id);
        Ok(())
    }
}
