use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};

use crate::compositions::tickets::reads::Reads;
use crate::compositions::tickets::row::{LONGEST_PATH, TicketsUnread};
use crate::compositions::tickets::rule::{RULE, RuleFile};

pub(crate) struct TicketsRule;

#[wire(input)]
pub(crate) struct TicketsRuleInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
}

#[wire(output)]
pub(crate) enum TicketsRuleOutput {
    Read {
        /// From the top of the repository: `AGENTS.md`, or `CLAUDE.md` where that is the only one.
        file: String,
        /// There is no such file yet, and adding the rule makes it.
        is_new: bool,
        /// The lines that are added at its end, word for word.
        text: String,
        /// The file has the rule already, so there is nothing to add.
        already: bool,
        /// Given back to `tickets_rule_add`, which refuses once the file is another.
        seen: String,
    },
    /// The file is a link that leads out of the repository, is no text, or cannot be read.
    FileUnread {
        file: String,
    },
    Unread {
        why: TicketsUnread,
    },
}

impl Operation for TicketsRule {
    const NAME: &'static str = "tickets_rule";
    const SUMMARY: &'static str = "The rule that asks agents to write tickets, and the instruction file of the repository it would join.";
}

impl Fetch for TicketsRule {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = TicketsRuleInput;
    type Output = TicketsRuleOutput;
    type Failure = Infallible;

    fn subject(input: &TicketsRuleInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<TicketsRule> for Reads {
    fn fetch(
        &self,
        input: TicketsRuleInput,
        _: &Budget,
    ) -> Result<TicketsRuleOutput, Halt<Infallible>> {
        let asked = match self.asked(input.repository_path.as_str()) {
            Ok(asked) => asked,
            Err(why) => return Ok(TicketsRuleOutput::Unread { why }),
        };
        Ok(match RuleFile::of(asked.store.top()) {
            Ok(file) => TicketsRuleOutput::Read {
                is_new: file.read.is_none(),
                text: RULE.to_string(),
                already: file.has_it(),
                seen: file.seen(),
                file: file.name.to_string(),
            },
            Err(name) => TicketsRuleOutput::FileUnread {
                file: name.to_string(),
            },
        })
    }
}
