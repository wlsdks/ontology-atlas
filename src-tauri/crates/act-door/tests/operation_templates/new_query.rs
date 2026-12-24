use std::convert::Infallible;

use atlas_contract::{Answers, Operation, Query, wire};

use crate::the_domain::TheDomain;

pub(crate) struct NewQuery;

#[wire(input)]
pub(crate) struct NewQueryInput {}

#[wire(output)]
pub(crate) struct NewQueryOutput {
    text: String,
}

impl Operation for NewQuery {
    const NAME: &'static str = "new_query";
    const SUMMARY: &'static str = "What it answers.";
}

impl Query for NewQuery {
    const NEVER_WAITS: &'static str = "what it reads is in memory";
    type Input = NewQueryInput;
    type Output = NewQueryOutput;
    type Failure = Infallible;
}

impl Answers<NewQuery> for TheDomain {
    fn answer(&self, _: NewQueryInput) -> Result<NewQueryOutput, Infallible> {
        Ok(NewQueryOutput {
            text: String::new(),
        })
    }
}
