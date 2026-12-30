use std::convert::Infallible;

use atlas_contract::{Cue, Gives, Operation, Text, wire};

use crate::build_output::BuildOutput;

/// A cue and no act: it changes nothing on the disk and only leaves folders alone, so it needs no line
/// in the act log and works on a full disk too.
pub(crate) struct BuildOutputStop;

#[wire(input)]
pub(crate) struct BuildOutputStopInput {
    /// As the offer of that clear or a read told it. One that is over stays as it ended.
    clear_id: Text<64>,
}

impl Operation for BuildOutputStop {
    const NAME: &'static str = "build_output_stop";
    const SUMMARY: &'static str =
        "Ends one clear of build output after the folder being cleared, or before its first.";
}

impl Cue for BuildOutputStop {
    const NEVER_WAITS: &'static str =
        "it sets one mark in memory, which the clear reads before each folder";
    type Input = BuildOutputStopInput;
    type Failure = Infallible;
}

impl Gives<BuildOutputStop> for BuildOutput {
    fn give(&self, input: BuildOutputStopInput) -> Result<(), Infallible> {
        self.stop(input.clear_id.as_str());
        Ok(())
    }
}
