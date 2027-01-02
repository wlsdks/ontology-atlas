use std::path::PathBuf;
use std::sync::Arc;

use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, Text, wire};

use super::tickets_rule_add::{FilesSeen, TicketsRuleAddFailure};
use crate::compositions::tickets::reads::Reads;
use crate::compositions::tickets::repository::{Repository, locked};
use crate::compositions::tickets::row::LONGEST_PATH;

/// Undo of `tickets_rule_add`: only what that press added since Atlas opened, and only while it stands there
/// word for word. Every other word of the files stays.
pub(crate) struct TicketsRuleTakeBack;

#[wire(input)]
pub(crate) struct TicketsRuleTakeBackInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
}

impl Operation for TicketsRuleTakeBack {
    const NAME: &'static str = "tickets_rule_take_back";
    const SUMMARY: &'static str = "Takes the rule for tickets out again where the person's last press added it, and a file away that the press made and that holds nothing else.";
}

impl Act for TicketsRuleTakeBack {
    type Input = TicketsRuleTakeBackInput;
    type Shown = ();
    type Did = ();
    type Failure = TicketsRuleAddFailure;
}

pub(crate) struct TakeBackFrom {
    top: PathBuf,
    repository: Arc<Repository>,
}

impl TakeBackFrom {
    fn seen(&self) -> Result<FilesSeen, TicketsRuleAddFailure> {
        let added = locked(&self.repository.rule_added);
        let added = added.as_ref().filter(|added| !added.names().is_empty());
        let added = added.ok_or(TicketsRuleAddFailure::NothingAdded)?;
        Ok(FilesSeen(added.seen()))
    }
}

impl Performs<TicketsRuleTakeBack> for Reads {
    type Target = TakeBackFrom;
    type Seen = FilesSeen;

    fn offer(
        &self,
        input: TicketsRuleTakeBackInput,
        _: &Budget,
    ) -> OfferOf<TicketsRuleTakeBack, Self> {
        let asked = self.asked(input.repository_path.as_str());
        let asked = asked.map_err(|why| Halt::Refused(TicketsRuleAddFailure::of_unread(why)))?;
        let from = TakeBackFrom {
            top: asked.store.top().to_path_buf(),
            repository: asked.repository,
        };
        let seen = from.seen().map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(from, seen)],
        })
    }

    fn look(&self, from: &TakeBackFrom) -> Result<FilesSeen, TicketsRuleAddFailure> {
        from.seen()
    }

    fn recorded(from: &TakeBackFrom, _: &FilesSeen) -> Record {
        Record::default()
            .in_repository(&from.top)
            .place("folder", &from.top)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, TakeBackFrom, FilesSeen>,
    ) -> Became<(), TicketsRuleAddFailure> {
        let mut last = locked(&cleared.target().repository.rule_added);
        let Some(added) = last.as_ref() else {
            return Became::NotDone(TicketsRuleAddFailure::NothingAdded);
        };
        match added.take_back() {
            Ok(()) => {
                *last = None;
                Became::Done(())
            }
            Err(why) => Became::NotDone(TicketsRuleAddFailure::of_unwritten(why)),
        }
    }
}

#[cfg(test)]
#[path = "tickets_rule_take_back_tests.rs"]
mod tests;
