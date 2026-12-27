use std::path::Path;

use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};
use started_work::{
    NewTaskSetting, SettingChange, SettingNotKept, SettingUndo, SettingsFile, StartedWork,
};

use super::new_task_settings::LONGEST_PATH;

/// A person's consent, and so an act: from its line on, tasks go where it says with no page open.
pub(crate) struct NewTaskSettingKeep;

#[wire(input)]
pub(crate) struct NewTaskSettingKeepInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    setting: NewTaskSetting,
}

#[wire(output)]
pub(crate) struct NewTaskSettingKept {
    /// Pressed as the setting `undo`, it brings back what stood before.
    undo: SettingUndo,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct NewTaskSettingKeepFailure(SettingNotKept);

#[lists_codes]
impl FailureCode for NewTaskSettingKeepFailure {
    fn code(&self) -> &'static str {
        match self.0 {
            SettingNotKept::NoProject => "new-task-setting-no-project",
            SettingNotKept::PrefixRefused => "new-task-setting-prefix-refused",
            SettingNotKept::BranchGone => "new-task-setting-branch-gone",
            SettingNotKept::PlaceUnusable => "new-task-setting-place-unusable",
            SettingNotKept::NoSuchChoice => "new-task-setting-no-such-choice",
            SettingNotKept::FileUnread => "new-task-setting-file-unread",
            SettingNotKept::NotSaved => "new-task-setting-not-saved",
        }
    }

    fn class(&self) -> FailureClass {
        match self.0 {
            SettingNotKept::NoProject
            | SettingNotKept::BranchGone
            | SettingNotKept::PlaceUnusable
            | SettingNotKept::NoSuchChoice => FailureClass::Changed,
            SettingNotKept::PrefixRefused => FailureClass::Invalid,
            SettingNotKept::FileUnread | SettingNotKept::NotSaved => FailureClass::Outside,
        }
    }
}

impl Operation for NewTaskSettingKeep {
    const NAME: &'static str = "new_task_setting_keep";
    const SUMMARY: &'static str =
        "Keeps one setting for the new tasks of a repository, or puts it back.";
}

impl Act for NewTaskSettingKeep {
    type Input = NewTaskSettingKeepInput;
    type Shown = ();
    type Did = NewTaskSettingKept;
    type Failure = NewTaskSettingKeepFailure;
}

impl Performs<NewTaskSettingKeep> for StartedWork {
    type Target = SettingChange;
    /// How the file was found, as a damaged one takes nothing. The value that stands there is no part of it: of two presses the last holds.
    type Seen = SettingsFile;

    fn offer(
        &self,
        input: NewTaskSettingKeepInput,
        _: &Budget,
    ) -> OfferOf<NewTaskSettingKeep, Self> {
        let asked = Path::new(input.repository_path.as_str());
        let change = self.setting_change(asked, &input.setting);
        let target = change.map_err(|why| Halt::Refused(NewTaskSettingKeepFailure(why)))?;
        Ok(Offered {
            shown: (),
            targets: vec![target],
        })
    }

    fn look(&self, change: &SettingChange) -> Result<SettingsFile, NewTaskSettingKeepFailure> {
        self.check_setting(change)
            .map_err(NewTaskSettingKeepFailure)
    }

    fn recorded(change: &SettingChange, _: &SettingsFile) -> Record {
        let to = if change.is_own_way() {
            "own-way"
        } else {
            "kept"
        };
        Record::default()
            .in_repository(change.repository())
            .place("folder", change.repository())
            .name("setting", change.name())
            .name("to", to)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, SettingChange, SettingsFile>,
    ) -> Became<NewTaskSettingKept, NewTaskSettingKeepFailure> {
        match self.keep_setting(cleared.target()) {
            Ok(undo) => Became::Done(NewTaskSettingKept { undo }),
            Err(why) => Became::NotDone(NewTaskSettingKeepFailure(why)),
        }
    }
}

#[cfg(test)]
#[cfg(unix)]
#[path = "new_task_setting_keep_tests.rs"]
pub(crate) mod tests;
