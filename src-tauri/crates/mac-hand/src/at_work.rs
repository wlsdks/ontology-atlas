use hand_rules::names::BundleId;
use turn_door::{ConversationKey, Turn};
use uuid::Uuid;

use crate::atlas_hand::Life;
use crate::run::Run;
use crate::state::{AppId, AppName, HandAtWork, HandConversation, HandWaits, StoppedWork, moment};
use crate::system_calls::installed_apps::InstalledApp;

/// What one conversation does, or waits for, in one app.
#[derive(Debug)]
pub(crate) struct Work {
    pub(crate) of: ConversationKey,
    pub(crate) app: InstalledApp,
    pub(crate) turn: Uuid,
    pub(crate) began_ms: i64,
    pub(crate) last_act_ms: i64,
    pub(crate) waits: HandWaits,
    pub(crate) is_turn_open: bool,
    /// Since it has the hand in the app, which no other conversation has then.
    pub(crate) run: Option<Run>,
    /// A call, or the end of its turn, is under way: the next one waits for it.
    pub(crate) is_busy: bool,
    /// The act on its way: the helper that has it, and the number by which that one names it.
    pub(crate) sent: Option<(Life, u64)>,
    /// When it acted before the act on its way, which the helper may keep back.
    pub(crate) acted_before_ms: i64,
    /// The person stopped it, and has not let it go on. Once its turn is over it stays as it was then: what
    /// they write next lifts the stop itself.
    pub(crate) is_stopped: bool,
}

#[derive(Debug, Default)]
pub(crate) struct Works(Vec<Work>);

impl Work {
    pub(crate) fn begin(of: ConversationKey, app: InstalledApp, turn: Uuid, at_ms: i64) -> Self {
        Self {
            of,
            app,
            turn,
            began_ms: at_ms,
            last_act_ms: at_ms,
            waits: HandWaits::Nothing,
            is_turn_open: true,
            run: None,
            is_busy: false,
            sent: None,
            acted_before_ms: at_ms,
            is_stopped: false,
        }
    }

    pub(crate) fn is_of(&self, of: ConversationKey, app: &BundleId) -> bool {
        self.of == of && self.app.copy.id == *app
    }

    pub(crate) fn name(&self) -> AppName {
        AppName::from(&self.app)
    }

    pub(crate) fn told(&self) -> HandAtWork {
        let steps = self.run.iter().flat_map(|run| run.steps.iter());
        HandAtWork {
            conversation: HandConversation::from(&self.of),
            app: self.name(),
            began_at: moment(self.began_ms),
            last_act_at: moment(self.last_act_ms),
            waits: self.waits,
            is_stopped: self.is_stopped,
            is_turn_open: self.is_turn_open,
            steps: steps.cloned().map(Into::into).collect(),
        }
    }
}

impl From<&Work> for StoppedWork {
    fn from(work: &Work) -> Self {
        Self {
            conversation: HandConversation::from(&work.of),
            app: work.name(),
        }
    }
}

impl Works {
    pub(crate) fn of(&self, of: ConversationKey, app: &BundleId) -> Option<&Work> {
        self.0.iter().find(|work| work.is_of(of, app))
    }

    pub(crate) fn of_mut(&mut self, of: ConversationKey, app: &BundleId) -> Option<&mut Work> {
        self.0.iter_mut().find(|work| work.is_of(of, app))
    }

    /// The work of this very turn. A call that comes back late finds the next one's in its place.
    pub(crate) fn of_turn(&mut self, turn: &Turn, app: &BundleId) -> Option<&mut Work> {
        self.of_mut(turn.of, app)
            .filter(|work| work.turn == turn.id)
    }

    pub(crate) fn in_conversation(&self, id: &str) -> impl Iterator<Item = &Work> {
        self.0
            .iter()
            .filter(move |work| work.of.id.to_string() == id)
    }

    /// Whether another conversation has the hand in the app.
    pub(crate) fn is_in_use(&self, by_other_than: ConversationKey, app: &BundleId) -> bool {
        let mut works = self.0.iter();
        works.any(|work| work.of != by_other_than && work.app.copy.id == *app && work.run.is_some())
    }

    pub(crate) fn all(&self) -> impl Iterator<Item = &Work> {
        self.0.iter()
    }

    pub(crate) fn all_mut(&mut self) -> impl Iterator<Item = &mut Work> {
        self.0.iter_mut()
    }

    pub(crate) fn add(&mut self, work: Work) {
        self.0.push(work);
    }

    pub(crate) fn take(&mut self, is_over: impl Fn(&Work) -> bool) -> Vec<Work> {
        self.0.extract_if(.., |work| is_over(work)).collect()
    }
}

/// The place of a work, as the page names what has left.
pub(crate) fn place(work: &Work) -> (HandConversation, AppId) {
    (HandConversation::from(&work.of), work.name().id)
}
