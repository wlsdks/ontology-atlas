use std::path::{Path, PathBuf};
use std::sync::Arc;

use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};

use crate::compositions::tickets::reads::Reads;
use crate::compositions::tickets::repository::{Repository, locked};
use crate::compositions::tickets::row::{LONGEST_PATH, TicketsUnread};
use crate::compositions::tickets::rule::{NotAdded, RuleFiles};

/// The person's press on the text they were shown. It only ever adds, and only what Atlas holds itself.
pub(crate) struct TicketsRuleAdd;

const LONGEST_SEEN: usize = 100;

#[wire(input)]
pub(crate) struct TicketsRuleAddInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    /// As `tickets_rule` gave it with the text the person was shown.
    seen: Text<LONGEST_SEEN>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TicketsRuleAddFailure {
    NotGranted,
    NoRepository,
    /// A file is another than the person was shown.
    FileChanged,
    AlreadyThere,
    /// Nothing that Atlas added since it was opened stands there any more.
    NothingAdded,
    FileUnread,
    NotSaved,
}

#[lists_codes]
impl FailureCode for TicketsRuleAddFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NotGranted => "tickets-rule-not-granted",
            Self::NoRepository => "tickets-rule-no-repository",
            Self::FileChanged => "tickets-rule-file-changed",
            Self::AlreadyThere => "tickets-rule-already-there",
            Self::NothingAdded => "tickets-rule-nothing-added",
            Self::FileUnread => "tickets-rule-file-unread",
            Self::NotSaved => "tickets-rule-not-saved",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotGranted => FailureClass::NotAllowed,
            Self::NoRepository | Self::FileChanged | Self::AlreadyThere | Self::NothingAdded => {
                FailureClass::Changed
            }
            Self::FileUnread | Self::NotSaved => FailureClass::Outside,
        }
    }
}

impl Operation for TicketsRuleAdd {
    const NAME: &'static str = "tickets_rule_add";
    const SUMMARY: &'static str = "Adds the rule that asks agents to write tickets at the end of each instruction file of the repository that agents read.";
}

impl Act for TicketsRuleAdd {
    type Input = TicketsRuleAddInput;
    type Shown = ();
    type Did = ();
    type Failure = TicketsRuleAddFailure;
}

pub(crate) struct AddTo {
    top: PathBuf,
    repository: Arc<Repository>,
}

/// The files as they stood, by [`RuleFiles::seen`].
#[derive(PartialEq)]
pub(crate) struct FilesSeen(pub(super) String);

fn files_to_add_to(top: &Path) -> Result<RuleFiles, TicketsRuleAddFailure> {
    let files = RuleFiles::of(top).map_err(|_| TicketsRuleAddFailure::FileUnread)?;
    if files.to_write().is_empty() {
        return Err(TicketsRuleAddFailure::AlreadyThere);
    }
    Ok(files)
}

impl Performs<TicketsRuleAdd> for Reads {
    type Target = AddTo;
    type Seen = FilesSeen;

    fn offer(&self, input: TicketsRuleAddInput, _: &Budget) -> OfferOf<TicketsRuleAdd, Self> {
        let asked = self.asked(input.repository_path.as_str());
        let asked = asked.map_err(|why| Halt::Refused(TicketsRuleAddFailure::of_unread(why)))?;
        let top = asked.store.top().to_path_buf();
        let seen = files_to_add_to(&top).map_err(Halt::Refused)?.seen();
        if seen != input.seen.as_str() {
            return Err(Halt::Refused(TicketsRuleAddFailure::FileChanged));
        }
        Ok(Offered {
            shown: (),
            targets: vec![(
                AddTo {
                    top,
                    repository: asked.repository,
                },
                FilesSeen(seen),
            )],
        })
    }

    fn look(&self, target: &AddTo) -> Result<FilesSeen, TicketsRuleAddFailure> {
        Ok(FilesSeen(files_to_add_to(&target.top)?.seen()))
    }

    fn recorded(target: &AddTo, _: &FilesSeen) -> Record {
        Record::default()
            .in_repository(&target.top)
            .place("folder", &target.top)
    }

    fn perform(&self, cleared: Cleared<'_, AddTo, FilesSeen>) -> Became<(), TicketsRuleAddFailure> {
        let AddTo { top, repository } = cleared.target();
        let mut added = locked(&repository.rule_added);
        let files = match files_to_add_to(top) {
            Ok(files) => files,
            Err(why) => return Became::NotDone(why),
        };
        let became = match files.add_it() {
            Ok(()) => Became::Done(()),
            Err(NotAdded::InPart) => Became::Unknown,
            Err(NotAdded::Changed) => return Became::NotDone(TicketsRuleAddFailure::FileChanged),
            Err(NotAdded::NotSaved) => return Became::NotDone(TicketsRuleAddFailure::NotSaved),
        };
        added.insert(top.clone(), files.adds());
        became
    }
}

impl TicketsRuleAddFailure {
    pub(super) const fn of_unread(why: TicketsUnread) -> Self {
        match why {
            TicketsUnread::NotGranted => Self::NotGranted,
            TicketsUnread::NoRepository => Self::NoRepository,
            TicketsUnread::Unreadable => Self::FileUnread,
        }
    }
}

#[cfg(test)]
#[path = "tickets_rule_add_tests.rs"]
mod tests;
