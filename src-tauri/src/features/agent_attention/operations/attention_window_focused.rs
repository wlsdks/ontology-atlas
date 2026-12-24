use std::convert::Infallible;

use atlas_contract::{Answers, Operation, Query, wire};

use crate::features::agent_attention::Needs;

pub(crate) struct AttentionWindowFocused;

#[wire(input)]
pub(crate) struct AttentionWindowFocusedInput {}

impl Operation for AttentionWindowFocused {
    const NAME: &'static str = "attention_window_focused";
    const SUMMARY: &'static str = "Whether the person is looking at the window.";
}

impl Query for AttentionWindowFocused {
    const NEVER_WAITS: &'static str = "the thread that draws the window answers it";
    type Input = AttentionWindowFocusedInput;
    type Output = bool;
    type Failure = Infallible;
}

impl Answers<AttentionWindowFocused> for Needs {
    /// An answer the window cannot give counts as focused, so nothing fires on a guess.
    fn answer(&self, _: AttentionWindowFocusedInput) -> Result<bool, Infallible> {
        Ok(self.0.is_window_focused().unwrap_or(true))
    }
}
