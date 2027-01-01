use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, List, Operation, Text, wire};
use masked_words::masked_markdown;

use crate::compositions::task_asks::reads::Reads;

const LONGEST_WORDS: usize = 1_000_000;
const MOST_TEXTS: usize = 1_000;

/// For words of an answer that the page holds outside its conversation, as in a saved record.
pub(crate) struct TalkWordsShown;

#[wire(input)]
pub(crate) struct TalkWordsShownInput {
    texts: List<Text<LONGEST_WORDS>, MOST_TEXTS>,
}

#[wire(output)]
#[derive(Debug)]
pub(crate) struct TalkWordsShownOutput {
    /// One for each text, in their order. `null` for one that is shown as it is.
    shown: Vec<Option<String>>,
}

impl Operation for TalkWordsShown {
    const NAME: &'static str = "talk_words_shown";
    const SUMMARY: &'static str =
        "What an agent said as a screen shows it, with what may be a secret masked.";
}

impl Fetch for TalkWordsShown {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = TalkWordsShownInput;
    type Output = TalkWordsShownOutput;
    type Failure = Infallible;
}

impl Fetches<TalkWordsShown> for Reads {
    fn fetch(
        &self,
        TalkWordsShownInput { texts }: TalkWordsShownInput,
        budget: &Budget,
    ) -> Result<TalkWordsShownOutput, Halt<Infallible>> {
        let shown = texts.as_slice().iter().map(|text| {
            budget.left()?;
            Ok(masked_markdown(text.as_str()))
        });
        Ok(TalkWordsShownOutput {
            shown: shown.collect::<Result<_, Halt<Infallible>>>()?,
        })
    }
}

#[cfg(all(test, target_os = "macos"))]
#[path = "talk_words_shown_tests.rs"]
mod tests;
