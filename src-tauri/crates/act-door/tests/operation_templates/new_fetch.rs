use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation};
use serde::Deserialize;

use crate::the_domain::TheDomain;

pub(crate) struct NewFetch;

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct NewFetchInput {
    repository_path: String,
}

impl Operation for NewFetch {
    const NAME: &'static str = "new_fetch";
    const SUMMARY: &'static str = "What it answers.";
}

impl Fetch for NewFetch {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = NewFetchInput;
    type Output = Option<String>;
    type Failure = Infallible;

    fn subject(input: &NewFetchInput) -> Option<&str> {
        Some(&input.repository_path)
    }
}

impl Fetches<NewFetch> for TheDomain {
    fn fetch(
        &self,
        input: NewFetchInput,
        budget: &Budget,
    ) -> Result<Option<String>, Halt<Infallible>> {
        // A part that is late is unknown, and the rest is answered.
        let part = budget.share(NewFetch::DEADLINE / 2);
        Ok(part.left().is_ok().then_some(input.repository_path))
    }
}
