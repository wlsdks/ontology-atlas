use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, ByteSize, Fetch, Fetches, Halt, Operation, wire};

use crate::work_status::running::Running;

pub(crate) struct BuildOutputRuleNews;

#[wire(input)]
pub(crate) struct BuildOutputRuleNewsInput {}

/// For a message on whatever screen is open: it names no repository.
#[wire(output)]
pub(crate) struct RuleNews {
    /// Atlas clears by itself in some repository.
    pub(crate) is_on: bool,
    /// Free now on the fullest disk where a rule can clear no more; `null` while there is none.
    pub(crate) short_free_bytes: Option<ByteSize>,
    /// How much free space all clears of a rule gained since Atlas started.
    pub(crate) gained_bytes: ByteSize,
}

impl Operation for BuildOutputRuleNews {
    const NAME: &'static str = "build_output_rule_news";
    const SUMMARY: &'static str =
        "What Atlas cleared of build output by itself, and whether a disk runs out all the same.";
}

impl Fetch for BuildOutputRuleNews {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = BuildOutputRuleNewsInput;
    type Output = RuleNews;
    type Failure = Infallible;
}

impl Fetches<BuildOutputRuleNews> for Running {
    fn fetch(&self, _: BuildOutputRuleNewsInput, _: &Budget) -> Result<RuleNews, Halt<Infallible>> {
        Ok(RuleNews {
            is_on: self.build_output.has_a_rule(),
            short_free_bytes: self.build_output.runs_out(),
            gained_bytes: self.build_output.gained_by_rules(),
        })
    }
}
