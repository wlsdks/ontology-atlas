use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, wire};

use crate::compositions::codex_plan::reads::{CodexUse, Reads};

pub(crate) struct CodexPlanUse;

#[wire(input)]
pub(crate) struct CodexPlanUseInput {
    /// Codex is asked, and asks OpenAI, unless it did within the minute. Else only what it said last is given.
    pub asks: bool,
}

impl Operation for CodexPlanUse {
    const NAME: &'static str = "codex_plan_use";
    const SUMMARY: &'static str =
        "How much of its plan Codex has used, or nothing where it told nothing or is switched off.";
}

impl Fetch for CodexPlanUse {
    /// Longer than Codex is waited for.
    const DEADLINE: Duration = Duration::from_secs(12);
    type Input = CodexPlanUseInput;
    type Output = Option<CodexUse>;
    type Failure = Infallible;
}

impl Fetches<CodexPlanUse> for Reads {
    fn fetch(
        &self,
        input: CodexPlanUseInput,
        _: &Budget,
    ) -> Result<Option<CodexUse>, Halt<Infallible>> {
        Ok((self.told)(input.asks).map(CodexUse::from))
    }
}

#[cfg(test)]
#[path = "codex_plan_use_tests.rs"]
mod tests;
