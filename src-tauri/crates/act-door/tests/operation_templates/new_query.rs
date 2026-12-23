use std::convert::Infallible;

use atlas_contract::{Answers, Operation, Query};
use serde::Deserialize;

use crate::the_domain::TheDomain;

pub(crate) struct NewQuery;

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct NewQueryInput {}

impl Operation for NewQuery {
    const NAME: &'static str = "new_query";
    const SUMMARY: &'static str = "What it answers.";
}

impl Query for NewQuery {
    type Input = NewQueryInput;
    type Output = String;
    type Failure = Infallible;
}

impl Answers<NewQuery> for TheDomain {
    fn answer(&self, _: NewQueryInput) -> Result<String, Infallible> {
        Ok(String::new())
    }
}
