use hand_rules::names::{AppCopy, BundleId};
use turn_door::{AskedBy, Turn};
use uuid::Uuid;

use crate::kept_words::KeptWords;
use crate::state::{AppId, AppName};

/// What the person allowed and refused in one conversation, and the turn that is open in it. It lives in
/// memory alone, and what was allowed for the conversation goes with the agent that ran as it was given.
///
/// A request is a turn the person wrote with the turns that go on from it, which Atlas wrote for a press.
#[derive(Debug, Default)]
pub(crate) struct Conversation {
    open: Option<Turn>,
    /// The turn that began last, open or over.
    last: Option<Uuid>,
    granted: Vec<Grant>,
    /// Each app this request came into because every app is allowed, as its signature was then.
    held: Vec<Grant>,
    refused: Vec<(BundleId, Refused)>,
    /// Apps the person said no to. Whatever else allows them, they are asked for until a yes to that very app.
    needs_new_yes: Vec<BundleId>,
    /// The apps whose words the agent has read in this request.
    read: Vec<AppName>,
    /// Apps the person lets this request act in, each with the apps it had read when they were asked.
    acts_beside: Vec<(BundleId, Vec<AppId>)>,
    /// Apps it may act in while the person uses them.
    acts_in_front: Vec<BundleId>,
    stopped: Option<AppName>,
    /// What was written in it, in every turn.
    words: KeptWords,
}

/// An app the person allowed until the agent of the conversation ends, and what its signature said then.
pub(crate) type Grant = (AppCopy, String);

/// The apps a request has read beside the one it wants to act in.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct AlsoRead {
    /// The one the person is told of: read last, and not yet allowed.
    pub(crate) last: AppName,
    pub(crate) all: Vec<AppId>,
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
    /// Only what the person writes lifts their own Stop and Refuse. An app they refused is then asked for.
    pub(crate) fn begin(&mut self, turn: Turn) {
        if turn.by == AskedBy::Person {
            *self = Self {
                granted: std::mem::take(&mut self.granted),
                needs_new_yes: std::mem::take(&mut self.needs_new_yes),
                words: self.words.clone(),
                ..Self::default()
            };
        }
        self.open = Some(turn);
        self.last = Some(turn.id);
    }

    pub(crate) fn words(&self) -> KeptWords {
        self.words.clone()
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

    pub(crate) fn is_last(&self, turn: Uuid) -> bool {
        self.last == Some(turn)
    }

    pub(crate) fn grant(&mut self, app: AppCopy, requirement: String) {
        self.take_grant_back(&app.id);
        self.has_new_yes(&app.id);
        self.granted.push((app, requirement));
    }

    pub(crate) fn has_grant(&self, app: &AppCopy, requirement: &str) -> bool {
        let mut granted = self.granted.iter();
        !requirement.is_empty() && granted.any(|(one, said)| one == app && said == requirement)
    }

    pub(crate) fn take_grant_back(&mut self, id: &BundleId) {
        self.granted.retain(|(app, _)| app.id != *id);
    }

    /// By which it may be in the app beside the picks.
    pub(crate) fn grant_of(&self, id: &BundleId) -> Option<Grant> {
        let mut all = self.granted.iter().chain(&self.held);
        all.find(|(app, _)| app.id == *id).cloned()
    }

    pub(crate) fn takes_all_grants_back(&mut self) {
        self.granted.clear();
        self.held.clear();
    }

    /// Whether the app is signed as it was when this request first came to it. The first time is now.
    pub(crate) fn holds(&mut self, app: &AppCopy, requirement: &str) -> bool {
        if requirement.is_empty() {
            return false;
        }
        if let Some((one, said)) = self.held.iter().find(|(one, _)| one.id == app.id) {
            return one == app && said == requirement;
        }
        self.held.push((app.clone(), requirement.to_owned()));
        true
    }

    pub(crate) fn refuse(&mut self, id: BundleId, how: Refused) {
        if how == Refused::App {
            self.take_grant_back(&id);
            self.needs_new_yes.push(id.clone());
        }
        self.refused.push((id, how));
    }

    pub(crate) fn needs_new_yes(&self, id: &BundleId) -> bool {
        self.needs_new_yes.contains(id)
    }

    /// To this very app, which lifts an earlier no to it.
    pub(crate) fn has_new_yes(&mut self, id: &BundleId) {
        self.needs_new_yes.retain(|one| one != id);
        self.refused
            .retain(|(one, how)| one != id || *how != Refused::App);
    }

    pub(crate) fn has_refused(&self, id: &BundleId, how: Refused) -> bool {
        let mut refused = self.refused.iter();
        refused.any(|(refused, one)| refused == id && *one == how)
    }

    pub(crate) fn has_read(&mut self, app: AppName) {
        self.read.retain(|one| one.id != app.id);
        self.read.push(app);
    }

    /// What this request has read beside `id`, where the person has not let it act there with all of it.
    pub(crate) fn also_read(&self, id: &BundleId) -> Option<AlsoRead> {
        let allowed = self.acts_beside.iter().filter(|(app, _)| app == id);
        let allowed: Vec<&AppId> = allowed.flat_map(|(_, read)| read).collect();
        let others = self
            .read
            .iter()
            .filter(|app| app.id.as_str() != id.as_str());
        let last = others.clone().rfind(|app| !allowed.contains(&&app.id))?;
        Some(AlsoRead {
            last: last.clone(),
            all: others.map(|app| app.id.clone()).collect(),
        })
    }

    /// `read` is what it had read as the person was asked: what it reads later they have not allowed.
    pub(crate) fn may_act_beside(&mut self, id: BundleId, read: Vec<AppId>) {
        self.acts_beside.push((id, read));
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
        talk.grant(mail.clone(), "anchor apple".into());
        talk.refuse(mail.id.clone(), Refused::Acts);
        talk.stop(name("com.apple.mail"));
        talk.begin(turn(2, AskedBy::App));
        assert!(talk.stopped_in().is_some());
        assert!(talk.has_refused(&mail.id, Refused::Acts));
        assert!(!talk.has_refused(&mail.id, Refused::App));
        talk.begin(turn(3, AskedBy::Person));
        assert!(talk.stopped_in().is_none());
        assert!(!talk.has_refused(&mail.id, Refused::Acts));
        assert!(talk.has_grant(&mail, "anchor apple"));
        assert!(!talk.has_grant(&mail, "cdhash") && !talk.has_grant(&mail, ""));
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
        let read = talk.also_read(&mail).expect("another one was read");
        assert_eq!(read.last, name("com.example.chat"));
        talk.may_act_beside(mail.clone(), read.all);
        assert_eq!(talk.also_read(&mail), None);
        talk.begin(turn(3, AskedBy::Person));
        talk.has_read(name("com.example.chat"));
        assert!(talk.also_read(&mail).is_some());
    }
}
