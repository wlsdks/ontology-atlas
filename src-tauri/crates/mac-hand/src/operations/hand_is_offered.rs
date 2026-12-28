use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, wire};

use crate::Desk;

pub(crate) struct HandIsOffered;

#[wire(input)]
pub(crate) struct HandIsOfferedInput {}

impl Operation for HandIsOffered {
    const NAME: &'static str = "hand_is_offered";
    const SUMMARY: &'static str =
        "Whether this Atlas has Atlas Hand at all, without reading what the person chose.";
}

impl Fetch for HandIsOffered {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = HandIsOfferedInput;
    type Output = bool;
    type Failure = Infallible;
}

impl Fetches<HandIsOffered> for Desk {
    fn fetch(&self, _: HandIsOfferedInput, _: &Budget) -> Result<bool, Halt<Infallible>> {
        Ok(self.parts().is_offered)
    }
}
