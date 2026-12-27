use std::convert::Infallible;

use act_door::{Attached, Opens};
use atlas_contract::{Operation, Stream, wire};

use crate::Desk;
use crate::state::{
    AppId, HandAsk, HandAskId, HandAtWork, HandControl, HandConversation, HandPermission, HandRecord, HandRecordId,
    HandSwitch, HandTrouble, PickRow,
};

pub(crate) struct HandState;

#[wire(input)]
pub(crate) struct HandStateInput {}

#[wire(output)]
#[derive(Clone, Debug)]
pub(crate) struct HandStateSnapshot {
    /// `false` where there is no hand at all: not a Mac, or a build without it.
    pub(crate) is_offered: bool,
    pub(crate) switch: HandSwitch,
    pub(crate) control: HandControl,
    /// The person adds Atlas Hand to the list in System Settings, as macOS 27.3 wants it. Before that it is in
    /// the list, and they switch it on.
    pub(crate) is_list_added_to: bool,
    pub(crate) trouble: Option<HandTrouble>,
    /// What macOS lets the helper do at all, whatever is picked.
    pub(crate) permission: HandPermission,
    /// Agents are asked about no app beside those that need a yes of their own. Never `true` before the
    /// person's choices are read.
    pub(crate) is_every_app_allowed: bool,
    pub(crate) picks: Vec<PickRow>,
    /// The one that came first, first.
    pub(crate) asks: Vec<HandAsk>,
    pub(crate) at_work: Vec<HandAtWork>,
    /// The oldest first.
    pub(crate) records: Vec<HandRecord>,
}

/// Each takes the place of what was told of the same thing before, or takes it away.
#[wire(output)]
pub(crate) enum HandStateItem {
    Switched {
        switch: HandSwitch,
    },
    ControlSet {
        control: HandControl,
    },
    Troubled {
        /// `null` once there is none.
        trouble: Option<HandTrouble>,
    },
    MacosSays {
        permission: HandPermission,
    },
    EveryAppSet {
        is_allowed: bool,
    },
    Picked {
        row: PickRow,
    },
    Unpicked {
        app: AppId,
    },
    Asks {
        ask: HandAsk,
    },
    Answered {
        ask: HandAskId,
    },
    Works {
        at_work: HandAtWork,
    },
    /// This conversation has nothing under way in this app any more.
    Left {
        conversation: HandConversation,
        app: AppId,
    },
    Recorded {
        record: HandRecord,
    },
    Forgotten {
        record: HandRecordId,
    },
}

impl Operation for HandState {
    const NAME: &'static str = "hand_state";
    const SUMMARY: &'static str =
        "Which Mac apps are allowed, what an agent asks for, does and did in them.";
}

impl Stream for HandState {
    const NEVER_WAITS: &'static str = "it attaches to the one state in memory";
    type Input = HandStateInput;
    type Snapshot = HandStateSnapshot;
    type Item = HandStateItem;
    type Failure = Infallible;

    fn fold(present: &mut HandStateSnapshot, item: HandStateItem) {
        match item {
            HandStateItem::Switched { switch } => present.switch = switch,
            HandStateItem::ControlSet { control } => present.control = control,
            HandStateItem::Troubled { trouble } => present.trouble = trouble,
            HandStateItem::MacosSays { permission } => present.permission = permission,
            HandStateItem::EveryAppSet { is_allowed } => present.is_every_app_allowed = is_allowed,
            HandStateItem::Picked { row } => {
                put(&mut present.picks, row, |one, new| one.id == new.id);
            }
            HandStateItem::Unpicked { app } => present.picks.retain(|one| one.id != app),
            HandStateItem::Asks { ask } => {
                put(&mut present.asks, ask, |one, new| one.id == new.id);
            }
            HandStateItem::Answered { ask } => present.asks.retain(|one| one.id != ask),
            HandStateItem::Works { at_work } => {
                put(&mut present.at_work, at_work, |one, new| {
                    one.conversation == new.conversation && one.app.id == new.app.id
                });
            }
            HandStateItem::Left { conversation, app } => {
                let is_left =
                    |one: &HandAtWork| one.conversation == conversation && one.app.id == app;
                present.at_work.retain(|one| !is_left(one));
            }
            HandStateItem::Recorded { record } => {
                put(&mut present.records, record, |one, new| one.id == new.id);
            }
            HandStateItem::Forgotten { record } => present.records.retain(|one| one.id != record),
        }
    }
}

/// In the place of the one that is the same, else at the end.
fn put<One>(all: &mut Vec<One>, new: One, is_same: impl Fn(&One, &One) -> bool) {
    match all.iter_mut().find(|one| is_same(one, &new)) {
        Some(one) => *one = new,
        None => all.push(new),
    }
}

impl Opens<HandState> for Desk {
    fn open(&self, _: HandStateInput) -> Result<Attached<HandState>, Infallible> {
        Ok(self.attach())
    }
}

#[cfg(test)]
#[path = "hand_state_tests.rs"]
mod tests;
