use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Text, wire};
use masked_words::masked_part;

use super::talk_pass::{LONGEST_ANSWER, LONGEST_PART, LONGEST_PASSED};
use crate::compositions::task_asks::reads::Reads;

/// What `talk_pass` would type of a part, for the menu to say before the press whether something goes masked.
pub(crate) struct TalkPartShown;

#[wire(input)]
pub(crate) struct TalkPartShownInput {
    /// The whole answer as it was written.
    text: Text<LONGEST_ANSWER>,
    /// What the person selected of it.
    part: Text<LONGEST_PART>,
}

#[wire(output)]
#[derive(Debug)]
pub(crate) struct TalkPartShownOutput {
    /// `null` for a part of which nothing is masked, and for one that is too long to go.
    shown: Option<String>,
}

impl Operation for TalkPartShown {
    const NAME: &'static str = "talk_part_shown";
    const SUMMARY: &'static str = "A selected part of what an agent said as it is passed on, with what may be a secret masked.";
}

impl Fetch for TalkPartShown {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = TalkPartShownInput;
    type Output = TalkPartShownOutput;
    type Failure = Infallible;
}

impl Fetches<TalkPartShown> for Reads {
    fn fetch(
        &self,
        TalkPartShownInput { text, part }: TalkPartShownInput,
        budget: &Budget,
    ) -> Result<TalkPartShownOutput, Halt<Infallible>> {
        budget.left()?;
        let part = part.as_str();
        let can_go = part.trim().chars().count() <= LONGEST_PASSED;
        let shown = can_go.then(|| masked_part(part, text.as_str()));
        Ok(TalkPartShownOutput {
            shown: shown.flatten(),
        })
    }
}
