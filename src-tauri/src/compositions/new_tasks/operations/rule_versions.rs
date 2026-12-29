use std::convert::Infallible;
use std::path::Path;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use started_work::{Refusal, RulesListUnread, SavedRules, StartedWork};

use super::new_task_settings::LONGEST_PATH;

pub(crate) struct RuleVersions;

#[wire(input)]
pub(crate) struct RuleVersionsInput {
    /// Any folder of the repository the person opened. Its own rules are compared with what is saved.
    repository_path: Text<LONGEST_PATH>,
}

#[wire(output)]
pub(crate) enum RuleVersionsOutput {
    Read {
        rules: Box<SavedRules>,
    },
    /// The folder is in no repository the person opened.
    NoProject {},
    /// What is saved cannot be read. It stays as it is, and nothing can be saved meanwhile.
    Unread {
        why: RulesListUnread,
    },
}

impl Operation for RuleVersions {
    const NAME: &'static str = "rule_versions";
    const SUMMARY: &'static str =
        "The versions of a project's rules that are saved, and whether its folder is as one of them.";
}

impl Fetch for RuleVersions {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = RuleVersionsInput;
    type Output = RuleVersionsOutput;
    type Failure = Infallible;

    fn subject(input: &RuleVersionsInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<RuleVersions> for StartedWork {
    fn fetch(
        &self,
        input: RuleVersionsInput,
        _: &Budget,
    ) -> Result<RuleVersionsOutput, Halt<Infallible>> {
        let told = self.saved_rules(Path::new(input.repository_path.as_str()));
        Ok(match told {
            Ok(rules) => RuleVersionsOutput::Read {
                rules: Box::new(rules),
            },
            Err(Refusal::Rules { why, .. }) => RuleVersionsOutput::Unread { why: why.into() },
            Err(_) => RuleVersionsOutput::NoProject {},
        })
    }
}

#[cfg(test)]
#[cfg(unix)]
#[path = "rule_versions_tests.rs"]
pub(crate) mod tests;
