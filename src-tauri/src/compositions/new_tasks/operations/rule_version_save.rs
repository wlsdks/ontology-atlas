use std::path::PathBuf;

use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};
use started_work::{RulesNotKept, StartedWork};

use super::new_task_settings::LONGEST_PATH;

/// What is saved is told to agents later, so each one is a press of the person's.
pub(crate) struct RuleVersionSave;

#[wire(input)]
pub(crate) struct RuleVersionSaveInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct RuleVersionSaved {
    /// An earlier one where that says the same.
    number: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RuleVersionSaveFailure {
    NoProject,
    NothingToSave,
    NotReadable,
    FileUnread,
    NotSaved,
}

impl RuleVersionSaveFailure {
    fn of(why: RulesNotKept) -> Self {
        match why {
            RulesNotKept::NoProject => Self::NoProject,
            RulesNotKept::NothingToSave => Self::NothingToSave,
            RulesNotKept::NotReadable => Self::NotReadable,
            RulesNotKept::FileUnread => Self::FileUnread,
            RulesNotKept::NoSuchVersion
            | RulesNotKept::NoSuchModel
            | RulesNotKept::InUse
            | RulesNotKept::NotSaved => Self::NotSaved,
        }
    }
}

#[lists_codes]
impl FailureCode for RuleVersionSaveFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NoProject => "rule-version-save-no-project",
            Self::NothingToSave => "rule-version-save-nothing-to-save",
            Self::NotReadable => "rule-version-save-not-readable",
            Self::FileUnread => "rule-version-save-file-unread",
            Self::NotSaved => "rule-version-save-not-saved",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NoProject | Self::NothingToSave | Self::NotReadable => FailureClass::Changed,
            Self::FileUnread | Self::NotSaved => FailureClass::Outside,
        }
    }
}

impl Operation for RuleVersionSave {
    const NAME: &'static str = "rule_version_save";
    const SUMMARY: &'static str =
        "Saves the rules that stand in a project's folder as its next version.";
}

impl Act for RuleVersionSave {
    type Input = RuleVersionSaveInput;
    type Shown = ();
    type Did = RuleVersionSaved;
    type Failure = RuleVersionSaveFailure;
}

pub(crate) struct RuleVersionSaveTarget {
    folder: PathBuf,
}

impl Performs<RuleVersionSave> for StartedWork {
    type Target = RuleVersionSaveTarget;
    type Seen = u32;

    fn offer(&self, input: RuleVersionSaveInput, _: &Budget) -> OfferOf<RuleVersionSave, Self> {
        let folder = PathBuf::from(input.repository_path.as_str());
        let target = RuleVersionSaveTarget { folder };
        let seen = look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, target: &RuleVersionSaveTarget) -> Result<u32, RuleVersionSaveFailure> {
        look(self, target)
    }

    fn recorded(target: &RuleVersionSaveTarget, seen: &u32) -> Record {
        Record::default()
            .in_repository(&target.folder)
            .place("folder", &target.folder)
            .number("version", u64::from(*seen))
    }

    fn perform(
        &self,
        cleared: Cleared<'_, RuleVersionSaveTarget, u32>,
    ) -> Became<RuleVersionSaved, RuleVersionSaveFailure> {
        match self.save_rules(&cleared.target().folder) {
            Ok(number) => Became::Done(RuleVersionSaved { number }),
            Err(why) => Became::NotDone(RuleVersionSaveFailure::of(why)),
        }
    }
}

/// The number it would get. Another number means that somebody saved meanwhile.
fn look(work: &StartedWork, target: &RuleVersionSaveTarget) -> Result<u32, RuleVersionSaveFailure> {
    work.next_rules(&target.folder)
        .map_err(RuleVersionSaveFailure::of)
}

#[cfg(test)]
#[cfg(unix)]
#[path = "rule_version_save_tests.rs"]
pub(crate) mod tests;
