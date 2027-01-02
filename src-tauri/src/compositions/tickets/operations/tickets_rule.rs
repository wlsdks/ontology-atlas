use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};

use crate::compositions::tickets::reads::Reads;
use crate::compositions::tickets::repository::locked;
use crate::compositions::tickets::row::{LONGEST_PATH, TicketsUnread};
use crate::compositions::tickets::rule::{AddedRule, RULE, RuleFiles};

pub(crate) struct TicketsRule;

#[wire(input)]
pub(crate) struct TicketsRuleInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
}

#[wire(output)]
pub(crate) enum TicketsRuleOutput {
    Read {
        /// The files adding the rule writes, from the top of the repository: `AGENTS.md`, also where it is
        /// still to be made, and a `CLAUDE.md` that does not import it, for Claude Code reads that one
        /// instead. A link is named by the file it leads to. Empty where every agent meets the rule already.
        files: Vec<String>,
        /// Those that have the rule already.
        having_it: Vec<String>,
        /// Those that `tickets_rule_take_back` takes the rule out of again: the last press since Atlas opened
        /// added it there, and it stands there still.
        takes_back_from: Vec<String>,
        /// The part of the first of them that tells the rule, as it stands there, twelve lines at most.
        lines_there: Option<String>,
        /// `files` is one file that is not there yet. Where it is two, `AGENTS.md` may still have to be made.
        is_new: bool,
        /// The lines that are added at the end of each, word for word.
        text: String,
        /// Given back to `tickets_rule_add`, which refuses once one of the files is another.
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
    const SUMMARY: &'static str = "The rule that asks agents to write tickets, and the instruction files of the repository it would join.";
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
        Ok(match RuleFiles::of(asked.store.top()) {
            Ok(files) => TicketsRuleOutput::Read {
                files: files.to_write(),
                having_it: files.having_it(),
                takes_back_from: locked(&asked.repository.rule_added)
                    .get(asked.store.top())
                    .map_or_else(Vec::new, AddedRule::names),
                lines_there: files.lines_there(),
                is_new: files.is_new(),
                text: RULE.to_string(),
                seen: files.seen(),
            },
            Err(name) => TicketsRuleOutput::FileUnread {
                file: name.to_string(),
            },
        })
    }
}
