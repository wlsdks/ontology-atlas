use hand_rules::names::{AppCopy, BundleId};
use turn_door::{ConversationKey, Road};
use uuid::Uuid;

use crate::conversation::{AlsoRead, Refused};
use crate::state::{AppId, AppName, HandAsk, HandAskId, HandConversation, moment};
use hand_rules::shut::runs_code;

/// A question that waits for the person. It stays when the call that asked has stopped waiting, and the
/// next call of the same conversation joins it.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Ask {
    pub(crate) id: Uuid,
    pub(crate) of: ConversationKey,
    pub(crate) app: AppCopy,
    pub(crate) name: String,
    /// What its signature said as the person was asked, which is what they allow.
    pub(crate) requirement: String,
    pub(crate) has_known_signer: bool,
    pub(crate) asked_ms: i64,
    /// The app is allowed, and this request has read others.
    pub(crate) also_read: Option<AlsoRead>,
}

/// The one that came first, first.
#[derive(Debug, Default)]
pub(crate) struct Asks(Vec<Ask>);

impl Ask {
    pub(crate) fn told(&self) -> HandAsk {
        HandAsk {
            id: HandAskId::from(self.id),
            conversation: HandConversation::from(&self.of),
            app: AppName {
                id: AppId::from(&self.app.id),
                name: self.name.clone(),
            },
            agent: agent_on(self.of.road).to_owned(),
            unknown_signer_place: (!self.has_known_signer)
                .then(|| self.app.path.to_string_lossy().into_owned()),
            runs_code: runs_code(&self.app.id),
            asked_at: moment(self.asked_ms),
            also_read: self.also_read.as_ref().map(|read| read.last.clone()),
        }
    }

    /// What a no to it refuses.
    pub(crate) const fn refusal(&self) -> Refused {
        match self.also_read {
            Some(_) => Refused::Acts,
            None => Refused::App,
        }
    }

    /// The same question, of an app that has been replaced since.
    pub(crate) fn is_about_one_replaced_by(&self, now: &Self) -> bool {
        self.is_the_same_as(now) && self.requirement != now.requirement
    }

    pub(crate) fn is_the_same_as(&self, other: &Self) -> bool {
        self.of == other.of
            && self.app.id == other.app.id
            && self.also_read.is_some() == other.also_read.is_some()
    }
}

/// Only Claude is handed the hand, on either road.
const fn agent_on(road: Road) -> &'static str {
    match road {
        Road::Chat => "Claude Agent",
        Road::Work => "Claude Code",
    }
}

impl Asks {
    /// `false` when the same question was open already.
    pub(crate) fn open(&mut self, ask: Ask) -> bool {
        let is_new = !self.0.iter().any(|one| one.is_the_same_as(&ask));
        if is_new {
            self.0.push(ask);
        }
        is_new
    }

    #[cfg(any(test, feature = "test-hooks"))]
    pub(crate) fn first(&self) -> Option<&Ask> {
        self.0.first()
    }

    pub(crate) fn find(&self, id: &str) -> Option<&Ask> {
        self.0.iter().find(|ask| ask.id.to_string() == id)
    }

    pub(crate) fn waits_for(&self, of: ConversationKey, app: &BundleId) -> bool {
        self.0.iter().any(|ask| ask.of == of && ask.app.id == *app)
    }

    pub(crate) fn take(&mut self, is_over: impl Fn(&Ask) -> bool) -> Vec<Ask> {
        self.0.extract_if(.., |ask| is_over(ask)).collect()
    }
}

#[cfg(test)]
mod tests {
    use turn_door::AskedBy;

    use super::*;
    use crate::planted::{installed, turn};

    fn ask(conversation: u128, also_read: Option<AlsoRead>) -> Ask {
        let app = installed("com.apple.mail", "Mail");
        Ask {
            id: Uuid::new_v4(),
            of: turn(conversation, AskedBy::Person).of,
            app: app.copy,
            name: app.name,
            requirement: "anchor apple".into(),
            has_known_signer: true,
            asked_ms: 0,
            also_read,
        }
    }

    #[test]
    fn a_conversation_asks_once_for_an_app_and_another_asks_for_itself() {
        let mut asks = Asks::default();
        let first = ask(1, None);
        assert!(asks.open(first.clone()));
        assert!(!asks.open(ask(1, None)));
        assert!(asks.open(ask(2, None)));
        let chat = AppName {
            id: AppId::from(&installed("com.example.chat", "Chat").copy.id),
            name: "Chat".into(),
        };
        let read = AlsoRead {
            all: vec![chat.id.clone()],
            last: chat,
        };
        assert!(asks.open(ask(1, Some(read))));
        assert_eq!(asks.find(&first.id.to_string()), Some(&first));
        assert_eq!(asks.take(|one| one.of == first.of).len(), 2);
        assert_eq!(asks.find(&first.id.to_string()), None);
    }
}
