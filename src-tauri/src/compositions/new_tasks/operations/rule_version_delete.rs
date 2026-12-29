use std::path::PathBuf;

use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Millis, Operation, Text, lists_codes, wire,
};
use started_work::{RulesNotKept, StartedWork};

use super::new_task_settings::LONGEST_PATH;

/// The project's own files stay as they are; the saved copy is gone for good.
pub(crate) struct RuleVersionDelete;

#[wire(input)]
pub(crate) struct RuleVersionDeleteInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    number: u32,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct RuleVersionDeleted {}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RuleVersionDeleteFailure {
    NoProject,
    NoSuchVersion,
    InUse,
    FileUnread,
    NotSaved,
}

impl RuleVersionDeleteFailure {
    fn of(why: RulesNotKept) -> Self {
        match why {
            RulesNotKept::NoProject => Self::NoProject,
            RulesNotKept::NoSuchVersion => Self::NoSuchVersion,
            RulesNotKept::InUse => Self::InUse,
            RulesNotKept::FileUnread => Self::FileUnread,
            RulesNotKept::NothingToSave
            | RulesNotKept::NotReadable
            | RulesNotKept::NoSuchModel
            | RulesNotKept::NotSaved => Self::NotSaved,
        }
    }
}

#[lists_codes]
impl FailureCode for RuleVersionDeleteFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NoProject => "rule-version-delete-no-project",
            Self::NoSuchVersion => "rule-version-delete-no-such-version",
            Self::InUse => "rule-version-delete-in-use",
            Self::FileUnread => "rule-version-delete-file-unread",
            Self::NotSaved => "rule-version-delete-not-saved",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NoProject | Self::NoSuchVersion | Self::InUse => FailureClass::Changed,
            Self::FileUnread | Self::NotSaved => FailureClass::Outside,
        }
    }
}

impl Operation for RuleVersionDelete {
    const NAME: &'static str = "rule_version_delete";
    const SUMMARY: &'static str =
        "Deletes a saved version of a project's rules that no model and no task uses.";
}

impl Act for RuleVersionDelete {
    type Input = RuleVersionDeleteInput;
    type Shown = ();
    type Did = RuleVersionDeleted;
    type Failure = RuleVersionDeleteFailure;
}

pub(crate) struct RuleVersionDeleteTarget {
    folder: PathBuf,
    number: u32,
}

impl Performs<RuleVersionDelete> for StartedWork {
    type Target = RuleVersionDeleteTarget;
    /// When it was saved: another copy under that number is another version.
    type Seen = Millis;

    fn offer(&self, input: RuleVersionDeleteInput, _: &Budget) -> OfferOf<RuleVersionDelete, Self> {
        let folder = PathBuf::from(input.repository_path.as_str());
        let target = RuleVersionDeleteTarget {
            folder,
            number: input.number,
        };
        let seen = look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, target: &RuleVersionDeleteTarget) -> Result<Millis, RuleVersionDeleteFailure> {
        look(self, target)
    }

    fn recorded(target: &RuleVersionDeleteTarget, _: &Millis) -> Record {
        Record::default()
            .in_repository(&target.folder)
            .place("folder", &target.folder)
            .number("version", u64::from(target.number))
    }

    fn perform(
        &self,
        cleared: Cleared<'_, RuleVersionDeleteTarget, Millis>,
    ) -> Became<RuleVersionDeleted, RuleVersionDeleteFailure> {
        let target = cleared.target();
        match self.delete_rules(&target.folder, target.number) {
            Ok(()) => Became::Done(RuleVersionDeleted {}),
            Err(why) => Became::NotDone(RuleVersionDeleteFailure::of(why)),
        }
    }
}

fn look(
    work: &StartedWork,
    target: &RuleVersionDeleteTarget,
) -> Result<Millis, RuleVersionDeleteFailure> {
    work.check_unused(&target.folder, target.number)
        .map_err(RuleVersionDeleteFailure::of)
}

#[cfg(test)]
#[cfg(unix)]
#[path = "rule_version_delete_tests.rs"]
pub(crate) mod tests;
