use std::path::PathBuf;

use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};
use started_work::{RulesNotKept, StartedWork, UsualRules};

use super::new_task_settings::LONGEST_PATH;

/// A person's consent: tasks that start from its line on read other rules.
pub(crate) struct RuleVersionUse;

#[wire(input)]
pub(crate) struct RuleVersionUseInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    model: Text<200>,
    usual: UsualRules,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct RuleVersionUsed {}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RuleVersionUseFailure {
    NoProject,
    NoSuchVersion,
    NoSuchModel,
    FileUnread,
    NotSaved,
}

impl RuleVersionUseFailure {
    fn of(why: RulesNotKept) -> Self {
        match why {
            RulesNotKept::NoProject => Self::NoProject,
            RulesNotKept::NoSuchVersion => Self::NoSuchVersion,
            RulesNotKept::NoSuchModel => Self::NoSuchModel,
            RulesNotKept::FileUnread => Self::FileUnread,
            RulesNotKept::NothingToSave
            | RulesNotKept::NotReadable
            | RulesNotKept::InUse
            | RulesNotKept::NotSaved => Self::NotSaved,
        }
    }
}

#[lists_codes]
impl FailureCode for RuleVersionUseFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NoProject => "rule-version-use-no-project",
            Self::NoSuchVersion => "rule-version-use-no-such-version",
            Self::NoSuchModel => "rule-version-use-no-such-model",
            Self::FileUnread => "rule-version-use-file-unread",
            Self::NotSaved => "rule-version-use-not-saved",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NoProject | Self::NoSuchVersion => FailureClass::Changed,
            Self::NoSuchModel => FailureClass::Invalid,
            Self::FileUnread | Self::NotSaved => FailureClass::Outside,
        }
    }
}

impl Operation for RuleVersionUse {
    const NAME: &'static str = "rule_version_use";
    const SUMMARY: &'static str =
        "Says which version of a project's rules the next tasks of a model read, or that it stays.";
}

impl Act for RuleVersionUse {
    type Input = RuleVersionUseInput;
    type Shown = ();
    type Did = RuleVersionUsed;
    type Failure = RuleVersionUseFailure;
}

pub(crate) struct RuleVersionUseTarget {
    folder: PathBuf,
    model: String,
    usual: UsualRules,
}

impl Performs<RuleVersionUse> for StartedWork {
    type Target = RuleVersionUseTarget;
    /// The version the model reads now. A press on what another one changed meanwhile would mean something else.
    type Seen = Option<u32>;

    fn offer(&self, input: RuleVersionUseInput, _: &Budget) -> OfferOf<RuleVersionUse, Self> {
        let folder = PathBuf::from(input.repository_path.as_str());
        let target = RuleVersionUseTarget {
            folder,
            model: input.model.as_str().to_owned(),
            usual: input.usual,
        };
        let seen = look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, target: &RuleVersionUseTarget) -> Result<Option<u32>, RuleVersionUseFailure> {
        look(self, target)
    }

    fn recorded(target: &RuleVersionUseTarget, seen: &Option<u32>) -> Record {
        let from = seen.map_or_else(|| "folder".to_owned(), |number| number.to_string());
        let to = match target.usual {
            UsualRules::Folder {} => "folder".to_owned(),
            UsualRules::Version { number } => number.to_string(),
            UsualRules::NotThisOne { number } => format!("not {number}"),
        };
        Record::default()
            .in_repository(&target.folder)
            .place("folder", &target.folder)
            .name("model", &target.model)
            .name("from", &from)
            .name("to", &to)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, RuleVersionUseTarget, Option<u32>>,
    ) -> Became<RuleVersionUsed, RuleVersionUseFailure> {
        let RuleVersionUseTarget {
            folder,
            model,
            usual,
        } = cleared.target();
        match self.use_rules(folder, model, *usual) {
            Ok(()) => Became::Done(RuleVersionUsed {}),
            Err(why) => Became::NotDone(RuleVersionUseFailure::of(why)),
        }
    }
}

fn look(
    work: &StartedWork,
    target: &RuleVersionUseTarget,
) -> Result<Option<u32>, RuleVersionUseFailure> {
    work.check_rules(&target.folder, &target.model, target.usual)
        .map_err(RuleVersionUseFailure::of)
}

#[cfg(test)]
#[cfg(unix)]
#[path = "rule_version_use_tests.rs"]
pub(crate) mod tests;
