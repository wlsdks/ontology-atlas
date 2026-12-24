use atlas_contract::{Cue, Gives, Operation, wire};
use tauri::UserAttentionType;

use crate::features::agent_attention::{AttentionFailure, Needs};

pub(crate) struct AttentionRequest;

#[wire(input)]
pub(crate) struct AttentionRequestInput {
    /// A waiting agent keeps asking until the person returns; a finished or failed task asks once.
    is_waiting: bool,
}

impl Operation for AttentionRequest {
    const NAME: &'static str = "attention_request";
    const SUMMARY: &'static str =
        "Asks for the person by the app's icon in the Dock or the taskbar.";
}

impl Cue for AttentionRequest {
    const NEVER_WAITS: &'static str = "the thread that draws the window serves it";
    type Input = AttentionRequestInput;
    type Failure = AttentionFailure;
}

impl Gives<AttentionRequest> for Needs {
    fn give(&self, input: AttentionRequestInput) -> Result<(), AttentionFailure> {
        self.0.ask_for_attention(if input.is_waiting {
            UserAttentionType::Critical
        } else {
            UserAttentionType::Informational
        })
    }
}
