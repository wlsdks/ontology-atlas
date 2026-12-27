use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, FailureClass, FailureCode, Operation, lists_codes, wire};
use started_work::{SettingNotKept, SettingsFile, StartedWork};

/// A person's consent, and so an act: what was kept for every project goes out of use.
pub(crate) struct NewTaskSettingsStartOver;

#[wire(input)]
pub(crate) struct NewTaskSettingsStartOverInput {}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct NewTaskSettingsStartedOver {
    /// The damaged file lies beside its place now. `false`: it was not damaged, and stays as it is.
    is_set_aside: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum NewTaskSettingsStartOverFailure {
    /// A newer Atlas's, or out of reach.
    FileUnread,
    NotSaved,
}

#[lists_codes]
impl FailureCode for NewTaskSettingsStartOverFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::FileUnread => "new-task-settings-start-over-file-unread",
            Self::NotSaved => "new-task-settings-start-over-not-saved",
        }
    }

    fn class(&self) -> FailureClass {
        FailureClass::Outside
    }
}

impl Operation for NewTaskSettingsStartOver {
    const NAME: &'static str = "new_task_settings_start_over";
    const SUMMARY: &'static str = "Moves a damaged file with the settings of new tasks aside, so that they can be kept again.";
}

impl Act for NewTaskSettingsStartOver {
    type Input = NewTaskSettingsStartOverInput;
    type Shown = ();
    type Did = NewTaskSettingsStartedOver;
    type Failure = NewTaskSettingsStartOverFailure;
}

impl Performs<NewTaskSettingsStartOver> for StartedWork {
    type Target = ();
    type Seen = SettingsFile;

    fn offer(
        &self,
        _: NewTaskSettingsStartOverInput,
        _: &Budget,
    ) -> OfferOf<NewTaskSettingsStartOver, Self> {
        Ok(Offered {
            shown: (),
            targets: vec![((), self.how_settings_stand())],
        })
    }

    fn look(&self, (): &()) -> Result<SettingsFile, NewTaskSettingsStartOverFailure> {
        Ok(self.how_settings_stand())
    }

    fn recorded((): &(), _: &SettingsFile) -> Record {
        Record::default().name("name", "project-settings.json")
    }

    fn perform(
        &self,
        _: Cleared<'_, (), SettingsFile>,
    ) -> Became<NewTaskSettingsStartedOver, NewTaskSettingsStartOverFailure> {
        match self.start_settings_over() {
            Ok(is_set_aside) => Became::Done(NewTaskSettingsStartedOver { is_set_aside }),
            Err(SettingNotKept::FileUnread) => {
                Became::NotDone(NewTaskSettingsStartOverFailure::FileUnread)
            }
            Err(_) => Became::NotDone(NewTaskSettingsStartOverFailure::NotSaved),
        }
    }
}

#[cfg(test)]
#[cfg(unix)]
#[path = "new_task_settings_start_over_tests.rs"]
pub(crate) mod tests;
