use std::convert::Infallible;

use atlas_contract::{Answers, Operation, Query, Text, wire};

use crate::reads::Reads;

pub(crate) struct VaultAnsweredText;

#[wire(input)]
pub(crate) struct VaultAnsweredTextInput {
    /// The document as the screen holds it.
    text: Text<2_000_000>,
    /// The open question answered; `null` answers the document as a whole.
    question: Option<Text<20_000>>,
    answer: Text<200_000>,
    /// `YYYY-MM-DD`, the day on the person's own calendar.
    date: Text<16>,
}

impl Operation for VaultAnsweredText {
    const NAME: &'static str = "vault_answered_text";
    const SUMMARY: &'static str =
        "A document with a person's own answer in it, or null when it does not ask the question.";
}

impl Query for VaultAnsweredText {
    const NEVER_WAITS: &'static str = "it reads only the text it is handed";
    type Input = VaultAnsweredTextInput;
    type Output = Option<String>;
    type Failure = Infallible;
}

impl Answers<VaultAnsweredText> for Reads {
    fn answer(&self, input: VaultAnsweredTextInput) -> Result<Option<String>, Infallible> {
        Ok(vault_edit::with_person_answer(
            input.text.as_str(),
            input.question.as_ref().map(Text::as_str),
            input.answer.as_str(),
            input.date.as_str(),
        ))
    }
}
