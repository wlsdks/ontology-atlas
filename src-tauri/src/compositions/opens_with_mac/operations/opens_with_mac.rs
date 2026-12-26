use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, wire};

use crate::compositions::opens_with_mac::reads::{LoginOpening, Reads};

pub(crate) struct OpensWithMac;

#[wire(input)]
pub(crate) struct OpensWithMacInput {}

impl Operation for OpensWithMac {
    const NAME: &'static str = "opens_with_mac";
    const SUMMARY: &'static str = "Whether macOS opens Atlas as the person logs in.";
}

impl Fetch for OpensWithMac {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = OpensWithMacInput;
    type Output = LoginOpening;
    type Failure = Infallible;
}

impl Fetches<OpensWithMac> for Reads {
    fn fetch(
        &self,
        _: OpensWithMacInput,
        _: &Budget,
    ) -> Result<LoginOpening, Halt<Infallible>> {
        Ok((self.ask)())
    }
}

#[cfg(test)]
#[path = "opens_with_mac_tests.rs"]
mod tests;
