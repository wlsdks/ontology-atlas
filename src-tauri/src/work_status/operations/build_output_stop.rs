use std::convert::Infallible;

use atlas_contract::{Cue, Gives, Operation, wire};

use crate::work_status::running::Running;

/// A cue and no act: it changes nothing on the disk and only leaves folders alone, so it needs no line
/// in the act log and works on a full disk too.
pub(crate) struct BuildOutputStop;

#[wire(input)]
pub(crate) struct BuildOutputStopInput {}

impl Operation for BuildOutputStop {
    const NAME: &'static str = "build_output_stop";
    const SUMMARY: &'static str = "Ends a clear of build output after the folder being cleared.";
}

impl Cue for BuildOutputStop {
    const NEVER_WAITS: &'static str =
        "it sets one mark in memory, which the clear reads before each folder";
    type Input = BuildOutputStopInput;
    type Failure = Infallible;
}

impl Gives<BuildOutputStop> for Running {
    fn give(&self, _: BuildOutputStopInput) -> Result<(), Infallible> {
        self.build_output.stop();
        Ok(())
    }
}
