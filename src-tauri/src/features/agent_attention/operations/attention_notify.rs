use atlas_contract::{Cue, Gives, Operation, Text, wire};

use crate::features::agent_attention::notification_line::cleaned;
use crate::features::agent_attention::{AttentionFailure, Needs};

pub(crate) struct AttentionNotify;

#[wire(input)]
pub(crate) struct AttentionNotifyInput {
    title: Text<1024>,
    body: Text<1024>,
    sounds: bool,
}

impl Operation for AttentionNotify {
    const NAME: &'static str = "attention_notify";
    const SUMMARY: &'static str = "Hands the system one notification, which it may still not show.";
}

impl Cue for AttentionNotify {
    const NEVER_WAITS: &'static str =
        "the plugin sends it from a task of its own and nothing here waits for it to show";
    type Input = AttentionNotifyInput;
    type Failure = AttentionFailure;
}

impl Gives<AttentionNotify> for Needs {
    fn give(&self, input: AttentionNotifyInput) -> Result<(), AttentionFailure> {
        let title = cleaned(input.title.as_str());
        if title.is_empty() {
            return Err(AttentionFailure::Refused);
        }
        self.0
            .notify(title, cleaned(input.body.as_str()), input.sounds)
    }
}
