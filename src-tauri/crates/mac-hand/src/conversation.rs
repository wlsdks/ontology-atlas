use hand_rules::names::{AppCopy, BundleId};
use turn_door::{AskedBy, Turn};
use uuid::Uuid;

use crate::state::AppName;

/// What the person allowed and refused in one conversation, and the turn that is open in it. It lives in
/// memory alone, so Atlas forgets it as it quits.
///
/// A request is a turn the person wrote with the turns that go on from it, which Atlas wrote for a press.
#[derive(Debug, Default)]
pub(crate) struct Conversation {
    open: Option<Turn>,
    granted: Vec<AppCopy>,
    refused: Vec<(BundleId, Refused)>,
    /// The apps whose words the agent has read in this request.
    read: Vec<AppName>,
    /// Apps the person lets this request act in, though it has read another one.
    acts_beside: Vec<BundleId>,
    /// Apps it may act in while the person uses them.
    acts_in_front: Vec<BundleId>,
    stopped: Option<AppName>,
}

/// How far a refusal goes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Refused {
    /// The app was not picked, and is not to be read either.
    App,
    /// It is allowed, and this request has read another app.
    Acts,
}

impl Conversation {
    /// Only what the person writes lifts their own Stop and Refuse.
    pub(crate) fn begin(&mut self, turn: Turn) {
        if turn.by == AskedBy::Person {
            *self = Self {
                granted: std::mem::take(&mut self.granted),
                ..Self::default()
            };
        }
        self.open = Some(turn);
    }

    pub(crate) fn end(&mut self, turn: Uuid) {
        self.open.take_if(|open| open.id == turn);
    }

    pub(crate) const fn open_turn(&self) -> Option<Turn> {
        self.open
    }

    pub(crate) fn has_open_turn(&self) -> bool {
        self.open.is_some()
    }

    pub(crate) fn is_open(&self, turn: Uuid) -> bool {
        self.open.is_some_and(|open| open.id == turn)
    }

    pub(crate) fn grant(&mut self, app: AppCopy) {
        if !self.has_grant(&app) {
            self.granted.push(app);
        }
    }

    pub(crate) fn has_grant(&self, app: &AppCopy) -> bool {
        self.granted.contains(app)
    }

    pub(crate) fn take_grant_back(&mut self, id: &BundleId) {
        self.granted.retain(|app| app.id != *id);
    }

    pub(crate) fn refuse(&mut self, id: BundleId, how: Refused) {
        self.refused.push((id, how));
    }

    pub(crate) fn has_refused(&self, id: &BundleId, how: Refused) -> bool {
        let mut refused = self.refused.iter();
        refused.any(|(refused, one)| refused == id && *one == how)
    }

    pub(crate) fn has_read(&mut self, app: AppName) {
        self.read.retain(|one| one.id != app.id);
        self.read.push(app);
    }

    /// The app this request read last before it wants to act in `id`, where nobody has allowed that.
    pub(crate) fn also_read(&self, id: &BundleId) -> Option<&AppName> {
        if self.acts_beside.contains(id) {
            return None;
        }
        self.read.iter().rfind(|app| app.id.as_str() != id.as_str())
    }

    pub(crate) fn may_act_beside(&mut self, id: BundleId) {
        self.acts_beside.push(id);
    }

    pub(crate) fn may_act_in_front(&mut self, id: BundleId) {
        self.acts_in_front.push(id);
    }

    pub(crate) fn acts_in_front(&self, id: &BundleId) -> bool {
        self.acts_in_front.contains(id)
    }

    /// `app` is where it worked.
    pub(crate) fn stop(&mut self, app: AppName) {
        self.stopped = Some(app);
    }

    pub(crate) fn go_on(&mut self) {
        self.stopped = None;
    }

    pub(crate) fn stopped_in(&self) -> Option<&AppName> {
        self.stopped.as_ref()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::planted::{installed, turn};
    use crate::state::AppId;

    fn name(id: &str) -> AppName {
        AppName {
            id: AppId::from(&installed(id, id).copy.id),
            name: id.into(),
        }
    }

    #[test]
    fn only_the_persons_own_words_lift_a_stop_and_a_refusal() {
        let mail = installed("com.apple.mail", "Mail").copy;
        let mut talk = Conversation::default();
        talk.begin(turn(1, AskedBy::Person));
        talk.grant(mail.clone());
        talk.refuse(mail.id.clone(), Refused::Acts);
        talk.stop(name("com.apple.mail"));
        talk.begin(turn(2, AskedBy::App));
        assert!(talk.stopped_in().is_some());
        assert!(talk.has_refused(&mail.id, Refused::Acts));
        assert!(!talk.has_refused(&mail.id, Refused::App));
        talk.begin(turn(3, AskedBy::Person));
        assert!(talk.stopped_in().is_none());
        assert!(!talk.has_refused(&mail.id, Refused::Acts));
        assert!(talk.has_grant(&mail));
    }

    #[test]
    fn a_turn_that_is_over_is_not_ended_by_the_word_of_an_earlier_one() {
        let mut talk = Conversation::default();
        let (first, second) = (turn(1, AskedBy::Person), turn(2, AskedBy::App));
        talk.begin(first);
        talk.begin(second);
        talk.end(first.id);
        assert!(talk.is_open(second.id) && !talk.is_open(first.id));
        talk.end(second.id);
        assert!(!talk.has_open_turn());
    }

    #[test]
    fn a_request_that_read_another_app_is_told_which_until_the_person_allows_it() {
        let mail = installed("com.apple.mail", "Mail").copy.id;
        let mut talk = Conversation::default();
        talk.begin(turn(1, AskedBy::Person));
        talk.has_read(name("com.apple.mail"));
        assert_eq!(talk.also_read(&mail), None);
        talk.has_read(name("com.example.chat"));
        talk.begin(turn(2, AskedBy::App));
        assert_eq!(talk.also_read(&mail), Some(&name("com.example.chat")));
        talk.may_act_beside(mail.clone());
        assert_eq!(talk.also_read(&mail), None);
        talk.begin(turn(3, AskedBy::Person));
        talk.has_read(name("com.example.chat"));
        assert!(talk.also_read(&mail).is_some());
    }
}
