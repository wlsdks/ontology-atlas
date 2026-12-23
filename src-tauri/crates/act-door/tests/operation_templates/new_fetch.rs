use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, wire};

use crate::the_domain::TheDomain;

pub(crate) struct NewFetch;

#[wire(input)]
pub(crate) struct NewFetchInput {
    is_brief: bool,
}

#[wire(output)]
pub(crate) struct NewFetchOutput {
    text: String,
    /// `None` when its part of the time ran out.
    detail: Option<String>,
}

impl Operation for NewFetch {
    const NAME: &'static str = "new_fetch";
    const SUMMARY: &'static str = "What it answers.";
}

impl Fetch for NewFetch {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = NewFetchInput;
    type Output = NewFetchOutput;
    type Failure = Infallible;
}

impl Fetches<NewFetch> for TheDomain {
    fn fetch(
        &self,
        input: NewFetchInput,
        budget: &Budget,
    ) -> Result<NewFetchOutput, Halt<Infallible>> {
        // A part that is late is unknown, and the rest is answered.
        let part = budget.share(NewFetch::DEADLINE / 2);
        let has_detail = !input.is_brief && part.left().is_ok();
        Ok(NewFetchOutput {
            text: String::new(),
            detail: has_detail.then(String::new),
        })
    }
}
