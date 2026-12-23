use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation};
use serde::Deserialize;

use crate::the_domain::TheDomain;

pub(crate) struct NewFetch;

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct NewFetchInput {}

impl Operation for NewFetch {
    const NAME: &'static str = "new_fetch";
    const SUMMARY: &'static str = "What it answers.";
}

impl Fetch for NewFetch {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = NewFetchInput;
    type Output = String;
    type Failure = Infallible;
}

impl Fetches<NewFetch> for TheDomain {
    fn fetch(&self, _: NewFetchInput, _: &Budget) -> Result<String, Halt<Infallible>> {
        Ok(String::new())
    }
}
