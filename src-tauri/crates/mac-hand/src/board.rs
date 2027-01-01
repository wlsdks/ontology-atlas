use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use act_door::StreamOwner;
use hand_rules::names::{AppCopy, AppPicked, BundleId};
use hand_rules::shut::runs_code;
use turn_door::{ConversationKey, Turn};
use uuid::Uuid;

use crate::asks::{Ask, Asks};
use crate::at_work::{Work, Works, place};
use crate::atlas_hand::Life;
use crate::control::Control;
use crate::conversation::Conversation;
use crate::every_app::EveryApp;
use crate::guide::Guide;
use crate::operations::{HandState, HandStateItem};
use crate::picks::Picks;
use crate::records::Records;
use crate::run::Run;
use crate::state::{AppId, AppName, HandPermission, HandRecord, HandTrouble, HandWaits, PickRow};
use crate::switch::Halted;
use crate::switch::Switch;
use crate::system_calls::installed_apps::{InstalledApp, Signature};

/// How far the picks of the Keychain are read.
#[derive(Debug, Default)]
pub(crate) struct Reading {
    /// How often it was tried to an end.
    pub(crate) tried: u64,
    /// The turn whose call tried last. A no to macOS holds for its other calls.
    pub(crate) tried_in: Option<Uuid>,
    pub(crate) is_under_way: bool,
    pub(crate) is_done: bool,
}

/// All the desk knows, behind one lock, and what of it the page was told. Whatever changes here is told
/// before the lock is free, so the page hears it in its order.
pub(crate) struct Board {
    pub(crate) switch: Switch,
    pub(crate) picks: Picks,
    pub(crate) every_app: EveryApp,
    pub(crate) reading: Reading,
    pub(crate) asks: Asks,
    pub(crate) works: Works,
    pub(crate) records: Records,
    conversations: HashMap<ConversationKey, Conversation>,
    /// As macOS said last, by app, and to which helper.
    permissions: HashMap<BundleId, (HandPermission, Option<Life>)>,
    /// Of any app at all.
    permission_at_all: HandPermission,
    pub(crate) guide: Guide,
    pub(crate) control: Control,
    /// What a press has stopped already whose change is still to be made, by the conversation; `None` is Off.
    pub(crate) halted: HashMap<Option<String>, Halted>,
    told: Arc<StreamOwner<HandState>>,
}

impl Board {
    pub(crate) fn telling(
        told: Arc<StreamOwner<HandState>>,
        switch: Switch,
        control: Control,
    ) -> Self {
        Self {
            switch,
            picks: Picks::default(),
            every_app: EveryApp::default(),
            reading: Reading::default(),
            asks: Asks::default(),
            works: Works::default(),
            records: Records::default(),
            conversations: HashMap::new(),
            permissions: HashMap::new(),
            permission_at_all: HandPermission::Unknown,
            guide: Guide::default(),
            control,
            halted: HashMap::new(),
            told,
        }
    }

    pub(crate) fn tell(&self, item: HandStateItem) {
        if let Err(error) = self.told.publish(item) {
            log::warn!("the state of the hand was not told: {error}");
        }
        self.tell_control();
    }

    pub(crate) fn tell_trouble(&self, trouble: Option<HandTrouble>) {
        self.tell(HandStateItem::Troubled { trouble });
    }

    pub(crate) fn talk(&mut self, of: ConversationKey) -> &mut Conversation {
        self.conversations.entry(of).or_default()
    }

    pub(crate) fn talk_named(&mut self, id: &str) -> Option<(ConversationKey, &mut Conversation)> {
        let mut all = self.conversations.iter_mut();
        let (key, talk) = all.find(|(key, _)| key.id.to_string() == id)?;
        Some((*key, talk))
    }

    pub(crate) fn talks(&mut self) -> impl Iterator<Item = &mut Conversation> {
        self.conversations.values_mut()
    }

    /// The very app the person allowed, as its signature tells.
    pub(crate) fn may_use(
        &mut self,
        of: ConversationKey,
        app: &AppCopy,
        signature: &Signature,
    ) -> bool {
        let requirement = &signature.requirement;
        // A no of the person goes before what they allowed more widely or earlier.
        if self.talk(of).needs_new_yes(&app.id) {
            return false;
        }
        let needs_no_yes_of_its_own =
            self.picks.is_every_app_allowed() && signature.has_known_signer && !runs_code(&app.id);
        // Held also where it is picked, so that another in its place is not let in by the wider yes.
        let is_held = needs_no_yes_of_its_own && self.talk(of).holds(app, requirement);
        is_held || self.picks.fits(app, requirement) || self.talk(of).has_grant(app, requirement)
    }

    pub(crate) fn permission(&self, app: &BundleId) -> HandPermission {
        let known = self.permissions.get(app).map(|(is, _)| *is);
        known.unwrap_or(HandPermission::Unknown)
    }

    /// `Allowed` where macOS said so to this very helper.
    pub(crate) fn allowed_by(&self, app: &BundleId, life: Option<Life>) -> Option<HandPermission> {
        let (is, to) = self.permissions.get(app)?;
        (*is == HandPermission::Allowed && life.is_some() && *to == life).then_some(*is)
    }

    pub(crate) const fn permission_at_all(&self) -> HandPermission {
        self.permission_at_all
    }

    pub(crate) fn set_permission(&mut self, app: &BundleId, is: HandPermission, to: Option<Life>) {
        self.macos_says(if is == HandPermission::Off {
            HandPermission::Off
        } else {
            HandPermission::Allowed
        });
        let was = self.permissions.insert(app.clone(), (is, to));
        if was.map(|(was, _)| was) != Some(is) {
            self.tell_row(app);
        }
        self.tell_control();
    }

    fn macos_says(&mut self, permission: HandPermission) {
        if self.permission_at_all != permission {
            self.permission_at_all = permission;
            self.tell(HandStateItem::MacosSays { permission });
        }
    }

    /// Off for one is off for all; allowed at all says nothing of an app.
    pub(crate) fn set_permission_at_all(&mut self, is: HandPermission) {
        self.macos_says(is);
        let was_off = |known: HandPermission| known == HandPermission::Off;
        for id in self
            .picks
            .all()
            .iter()
            .map(|one| one.app.id.clone())
            .collect::<Vec<_>>()
        {
            if is == HandPermission::Off {
                self.set_permission(&id, HandPermission::Off, None);
            } else if was_off(self.permission(&id)) {
                self.permissions.remove(&id);
                self.tell_row(&id);
            }
        }
        self.tell_control();
    }

    pub(crate) fn row_of(&self, picked: &AppPicked) -> PickRow {
        let AppName { id, name } = AppName::from(picked);
        PickRow {
            permission: self.permission(&picked.app.id),
            last: self.records.last_of(&id),
            needs_own_yes: runs_code(&picked.app.id)
                || self.picks.is_of_unknown_maker(&picked.app.id),
            id,
            name,
        }
    }

    fn tell_row(&self, app: &BundleId) {
        if let Some(picked) = self.picks.find(app.as_str()) {
            self.tell(HandStateItem::Picked {
                row: self.row_of(picked),
            });
        }
    }

    /// The rows of `picks` in the place of those before.
    pub(crate) fn set_picks(&mut self, mut picks: Picks) {
        self.every_app.holds_back(&mut picks);
        let before = std::mem::replace(&mut self.picks, picks);
        self.tells_whether_every_app();
        let gone = before.all().iter().map(|one| &one.app.id);
        for id in gone.filter(|id| self.picks.find(id.as_str()).is_none()) {
            self.tell(HandStateItem::Unpicked {
                app: AppId::from(id),
            });
        }
        for picked in self.picks.all().iter().filter(|one| !before.has(&one.app)) {
            self.tell(HandStateItem::Picked {
                row: self.row_of(picked),
            });
        }
    }

    pub(crate) fn ask(&mut self, ask: Ask) {
        let told = ask.told();
        if self.asks.open(ask) {
            self.tell(HandStateItem::Asks { ask: told });
        }
    }

    pub(crate) fn close_asks(&mut self, is_over: impl Fn(&Ask) -> bool) {
        for ask in self.asks.take(is_over) {
            self.tell(HandStateItem::Answered { ask: ask.told().id });
        }
    }

    /// The work of this turn in the app, begun where there is none. One of an earlier turn that only waited
    /// becomes this turn's; one that still ends is left alone, and `None` says so.
    fn work(&mut self, turn: &Turn, app: &InstalledApp, at_ms: i64) -> Option<&mut Work> {
        let id = &app.copy.id;
        match self.works.of_mut(turn.of, id) {
            Some(work) if work.turn != turn.id && work.run.is_some() => return None,
            Some(work) => {
                if work.turn != turn.id {
                    *work = Work {
                        waits: work.waits,
                        ..Work::begin(turn.of, app.clone(), turn.id, at_ms)
                    };
                }
            }
            None => {
                let work = Work::begin(turn.of, app.clone(), turn.id, at_ms);
                self.works.add(work);
            }
        }
        self.works.of_mut(turn.of, id)
    }

    pub(crate) fn tell_work(&self, of: ConversationKey, app: &BundleId) {
        if let Some(work) = self.works.of(of, app) {
            let at_work = work.told();
            self.tell(HandStateItem::Works { at_work });
        }
    }

    pub(crate) fn waits(&mut self, turn: &Turn, app: &InstalledApp, waits: HandWaits, at_ms: i64) {
        let of_this = |work: &Work| (work.turn, work.waits);
        let was = self.works.of(turn.of, &app.copy.id).map(of_this);
        if was != Some((turn.id, waits))
            && let Some(work) = self.work(turn, app, at_ms)
        {
            work.waits = waits;
            self.tell_work(turn.of, &app.copy.id);
        }
    }

    /// The hand is in the app for this turn from now on. `false` while another call has it.
    pub(crate) fn take_hand(&mut self, turn: &Turn, app: &InstalledApp, at_ms: i64) -> bool {
        let words = self.talk(turn.of).words();
        let Some(work) = self.work(turn, app, at_ms).filter(|work| !work.is_busy) else {
            return false;
        };
        work.is_busy = true;
        let changed = work.run.is_none() || work.waits != HandWaits::Nothing;
        work.waits = HandWaits::Nothing;
        work.run.get_or_insert_with(|| Run::begin(at_ms, words));
        if changed {
            self.tell_work(turn.of, &app.copy.id);
        }
        true
    }

    /// Nothing of it is held for the person any more; one whose turn is over has nothing left.
    pub(crate) fn waits_no_more(&mut self, of: ConversationKey, which: impl Fn(&Work) -> bool) {
        let mut told = Vec::new();
        for work in self
            .works
            .all_mut()
            .filter(|work| work.of == of && which(work))
        {
            if work.waits != HandWaits::Nothing {
                work.waits = HandWaits::Nothing;
                told.push(work.app.copy.id.clone());
            }
        }
        self.drop_works(|work| {
            let has_nothing = work.run.is_none() && !work.is_turn_open;
            work.of == of && has_nothing && work.waits == HandWaits::Nothing
        });
        for app in &told {
            self.tell_work(of, app);
        }
    }

    /// What has neither the hand in an app nor a question open.
    pub(crate) fn drop_answered(&mut self, of: ConversationKey) {
        let is_over = |work: &Work| {
            let is_asked = self.asks.waits_for(of, &work.app.copy.id);
            work.of == of && work.run.is_none() && !is_asked
        };
        for work in self.works.take(is_over) {
            self.tell_left(&work);
        }
    }

    pub(crate) fn drop_works(&mut self, is_over: impl Fn(&Work) -> bool) {
        for work in self.works.take(is_over) {
            self.tell_left(&work);
        }
    }

    fn tell_left(&self, work: &Work) {
        let (conversation, app) = place(work);
        self.tell(HandStateItem::Left { conversation, app });
    }

    /// Those of the file, told as if they came one by one.
    pub(crate) fn set_records(&mut self, records: Records) {
        for record in records.all() {
            let record = record.clone();
            self.tell(HandStateItem::Recorded { record });
        }
        self.records = records;
        for picked in self.picks.all() {
            self.tell(HandStateItem::Picked {
                row: self.row_of(picked),
            });
        }
    }

    pub(crate) fn add_record(&mut self, app: &BundleId, record: HandRecord) {
        self.records.add(record.clone());
        self.tell(HandStateItem::Recorded { record });
        self.tell_row(app);
    }

    pub(crate) fn forget_records(&mut self, gone: &HashSet<Uuid>, now_ms: i64) {
        for record in self.records.forget(gone, now_ms) {
            self.tell(HandStateItem::Forgotten { record });
        }
    }
}
