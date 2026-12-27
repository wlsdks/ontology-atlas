//! The guide beside System Settings, as far as the desk knows it: what it tells the person to press, and
//! what is true once macOS allows the hand. The app shell draws it. Only while one stands does the desk
//! look whether the permission is there.

use std::collections::HashSet;
use std::sync::Arc;
use std::time::{Duration, Instant};

use actor_kit::blocking::run_blocking;
use hand_rules::names::{AppCopy, BundleId};
use tokio::sync::{Notify, watch};
use tokio::time::timeout;
use turn_door::{Cancelled, Turn};
use uuid::Uuid;

use crate::Desk;
use crate::atlas_hand::NoAnswer;
use crate::board::Board;
use crate::calls::is_over;
use crate::state::{HandPermission, HandWaits};
use crate::switch::Asker;

/// What the guide says now, for the press that asked for it. A later press has a higher number.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Told {
    pub press: u64,
    pub says: Says,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Says {
    /// Since macOS 27.3 the person adds the helper to the list, and confirms what it will be able to do.
    Add,
    /// Before that the helper is in the list, and is switched on.
    SwitchOn,
    /// macOS lets it into chosen apps, and one that is needed is not among them.
    OnlyChosenApps,
    Allowed(Then),
}

/// What happens now that it is allowed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Then {
    /// A call of an agent waits for this very permission, or has just got through.
    GoesOn,
    /// The call gave up and its turn is over, so its conversation has the button that sends the agent on.
    PersonGoesOn,
    Nothing,
}

/// How the desk looks whether the person has given the permission.
#[derive(Clone, Copy)]
pub(crate) struct Looks {
    every: Duration,
    /// While the person is elsewhere.
    every_out_of_sight: Duration,
    /// Once it is allowed the board alone is looked at: what goes on then may change while the person reads.
    every_once_allowed: Duration,
    /// Where no window shows the guide, as in a run out of sight, nobody could end it.
    at_most_unseen: Duration,
}

impl Default for Looks {
    fn default() -> Self {
        Self {
            every: Duration::from_secs(2),
            every_out_of_sight: Duration::from_secs(10),
            every_once_allowed: Duration::from_millis(250),
            at_most_unseen: Duration::from_mins(3),
        }
    }
}

#[cfg(any(test, feature = "test-hooks"))]
impl Looks {
    pub(crate) const PLANTED: Self = Self {
        every: Duration::from_millis(2),
        every_out_of_sight: Duration::from_hours(1),
        every_once_allowed: Duration::from_millis(2),
        at_most_unseen: Duration::from_millis(400),
    };
}

pub(crate) struct Guide {
    told: watch::Sender<Option<Told>>,
    presses: u64,
    pub(crate) is_looking: bool,
    unseen_until: Instant,
    is_in_sight: bool,
    looks_at_once: bool,
    /// Whoever waits for the next look reckons anew when it comes.
    changes: Arc<Notify>,
    /// Those macOS was let ask about since the press.
    prompted: HashSet<BundleId>,
    /// Calls held for macOS's permission at this moment.
    calls: Vec<HeldCall>,
    /// The turn whose call was held for it last and got through.
    got_through: Option<Turn>,
}

struct HeldCall {
    id: Uuid,
    turn: Turn,
    cancelled: Cancelled,
}

impl Default for Guide {
    fn default() -> Self {
        Self {
            told: watch::Sender::new(None),
            presses: 0,
            is_looking: false,
            unseen_until: Instant::now(),
            is_in_sight: true,
            looks_at_once: false,
            changes: Arc::default(),
            prompted: HashSet::new(),
            calls: Vec::new(),
            got_through: None,
        }
    }
}

impl Guide {
    /// The number by which [`Self::call_waits_no_more`] knows it.
    pub(crate) fn call_waits(&mut self, turn: &Turn, cancelled: &Cancelled) -> Uuid {
        let id = Uuid::new_v4();
        self.calls.push(HeldCall {
            id,
            turn: *turn,
            cancelled: cancelled.clone(),
        });
        id
    }

    pub(crate) fn call_waits_no_more(&mut self, id: Uuid, got_through: bool) {
        for call in self.calls.extract_if(.., |call| call.id == id) {
            if got_through {
                self.got_through = Some(call.turn);
            }
        }
    }

    fn standing(&self) -> Option<Told> {
        *self.told.borrow()
    }

    fn stands(&mut self, unseen_until: Instant) -> u64 {
        self.presses += 1;
        self.unseen_until = unseen_until;
        self.got_through = None;
        self.is_in_sight = true;
        self.looks_at_once = false;
        self.presses
    }

    fn tells(&self, told: Option<Told>) {
        let is_told = self.told.send_if_modified(|before| {
            let is_new = *before != told;
            *before = told;
            is_new
        });
        if is_told {
            self.changes.notify_one();
        }
    }

    fn comes_in_sight(&mut self, is_in_sight: bool) {
        if self.is_in_sight != is_in_sight {
            self.is_in_sight = is_in_sight;
            self.looks_at_once = is_in_sight;
            self.changes.notify_one();
        }
    }

    fn looks_again_in(&self, looks: Looks) -> Duration {
        match self.standing().map(|told| told.says) {
            None => Duration::ZERO,
            Some(Says::Allowed(_)) => looks.every_once_allowed,
            Some(_) if self.looks_at_once => Duration::ZERO,
            Some(_) if self.is_in_sight => looks.every,
            Some(_) => looks.every_out_of_sight,
        }
    }

    fn still_stands_for(&self, press: u64) -> bool {
        self.standing().is_some_and(|told| told.press == press)
    }

    /// What the next look is for. `None` ends the looks.
    fn looks_for(&mut self) -> Option<Told> {
        let is_unseen = self.told.receiver_count() == 0;
        if is_unseen && Instant::now() >= self.unseen_until {
            self.tells(None);
        }
        self.looks_at_once = false;
        let told = self.standing();
        self.is_looking = told.is_some();
        told
    }
}

impl Board {
    fn then(&mut self) -> Then {
        let held = self.guide.calls.iter();
        let mut goes_on: Vec<_> = held
            .map(|call| (call.turn, call.cancelled.clone()))
            .collect();
        let got_through = self.guide.got_through;
        goes_on.extend(got_through.map(|turn| (turn, Cancelled::default())));
        let mut goes_on = goes_on.iter();
        let is_left = {
            let mut works = self.works.all();
            works.any(|work| !work.is_turn_open && waits_for_macos(work.waits))
        };
        if goes_on.any(|(turn, cancelled)| is_over(self, turn, cancelled).is_none()) {
            Then::GoesOn
        } else if is_left {
            Then::PersonGoesOn
        } else {
            Then::Nothing
        }
    }

    /// Unless the person has closed that guide since.
    fn guide_says(&self, press: u64, says: Says) {
        if self.guide.still_stands_for(press) {
            self.guide.tells(Some(Told { press, says }));
        }
    }

    fn not_yet_allowed(&self) -> Vec<AppCopy> {
        let works = self.works.all();
        let waiting = works.filter(|work| waits_for_macos(work.waits));
        let waiting = waiting.map(|work| &work.app.copy);
        let picked = self.picks.all().iter().map(|picked| &picked.app);
        let mut apps: Vec<AppCopy> = Vec::new();
        for app in waiting.chain(picked) {
            let is_new = apps.iter().all(|one| one.id != app.id);
            if is_new && self.permission(&app.id) != HandPermission::Allowed {
                apps.push(app.clone());
            }
        }
        apps
    }
}

const fn waits_for_macos(waits: HandWaits) -> bool {
    matches!(waits, HandWaits::Permission | HandWaits::AppPermission)
}

/// Whether macOS may show the person its own question about an app that is set to "Ask First".
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Prompts {
    /// Since they pressed the button that opens System Settings.
    OnceForEachApp,
    Never,
}

/// The desk while it looks. Whatever ends the looks, the next press can begin them again.
struct Looking {
    desk: Desk,
    /// As it found no guide: another press may have begun new looks since.
    has_ended_itself: bool,
}

impl Looking {
    fn found_no_guide(mut self) {
        self.has_ended_itself = true;
    }
}

impl Drop for Looking {
    fn drop(&mut self) {
        if !self.has_ended_itself {
            self.desk.board().guide.is_looking = false;
        }
    }
}

impl Desk {
    /// What the guide says from now on; nothing while none stands.
    pub fn guides(&self) -> watch::Receiver<Option<Told>> {
        self.board().guide.told.subscribe()
    }

    /// Whether the person has it before them. Without a word on it they have.
    pub fn guide_is_in_sight(&self, press: u64, is_in_sight: bool) {
        let mut board = self.board();
        if board.guide.still_stands_for(press) {
            board.guide.comes_in_sight(is_in_sight);
        }
    }

    /// The person closed it, or it has said that the hand is allowed for long enough.
    pub fn guide_is_over(&self, press: u64) {
        let is_allowed = {
            let board = self.board();
            let Some(told) = board.guide.standing().filter(|told| told.press == press) else {
                return;
            };
            board.guide.tells(None);
            matches!(told.says, Says::Allowed(_))
        };
        if !is_allowed {
            // They may have pressed Allow since the last look, and the page shows what macOS says.
            self.later(|desk| {
                let _ = desk.sees_what_is_allowed(Prompts::Never);
            });
        }
    }

    /// Nobody can press anything any more. One who quits it right after the last press is still told.
    pub fn settings_have_quit(&self, press: u64) {
        self.later(move |desk| {
            let says = desk.sees_what_is_allowed(Prompts::Never);
            match says.filter(|says| matches!(says, Says::Allowed(_))) {
                Some(says) => desk.board().guide_says(press, says),
                None => desk.guide_ends(press),
            }
        });
    }

    fn guide_ends(&self, press: u64) {
        let board = self.board();
        if board.guide.still_stands_for(press) {
            board.guide.tells(None);
        }
    }

    /// The page of System Settings is open, and macOS said `is` before.
    pub(crate) fn guide_stands(&self, is: HandPermission) {
        self.board().guide.prompted.clear();
        let says = self.says_of(is, Prompts::OnceForEachApp);
        let says = says.unwrap_or_else(|| self.how());
        let must_look = {
            let mut board = self.board();
            let Looks { at_most_unseen, .. } = self.parts().looks;
            let press = board.guide.stands(Instant::now() + at_most_unseen);
            board.guide.tells(Some(Told { press, says }));
            let looks = board.guide.is_looking;
            !looks && board.guide.looks_for().is_some()
        };
        if must_look {
            self.looks_while_it_stands();
        }
    }

    /// Nothing runs in the pauses, so a quit waits for none.
    fn looks_while_it_stands(&self) {
        let Some(runtime) = &self.parts().later else {
            self.board().guide.is_looking = false;
            return;
        };
        let looks = self.parts().looks;
        let changes = Arc::clone(&self.board().guide.changes);
        let looking = Looking {
            desk: self.clone(),
            has_ended_itself: false,
        };
        let blocking = runtime.clone();
        runtime.spawn(async move {
            loop {
                let pause = looking.desk.board().guide.looks_again_in(looks);
                if timeout(pause, changes.notified()).await.is_ok() {
                    continue;
                }
                let one = looking.desk.clone();
                match run_blocking(blocking.clone(), move || Ok(one.looks_once())).await {
                    Ok(true) => {}
                    Ok(false) => {
                        looking.found_no_guide();
                        return;
                    }
                    // A quit, or a look that broke off.
                    Err(_) => return,
                }
            }
        });
    }

    /// `false` once nobody needs another look.
    fn looks_once(&self) -> bool {
        let press = {
            let mut board = self.board();
            let Some(Told { press, says }) = board.guide.looks_for() else {
                return false;
            };
            if let Says::Allowed(_) = says {
                let then = board.then();
                board.guide_says(press, Says::Allowed(then));
                return true;
            }
            press
        };
        // A helper that gives no answer is asked again for as long as the guide stands.
        if let Some(says) = self.sees_what_is_allowed(Prompts::OnceForEachApp) {
            self.board().guide_says(press, says);
            if matches!(says, Says::Allowed(_)) {
                self.has_changed();
            }
        }
        true
    }

    fn sees_what_is_allowed(&self, prompts: Prompts) -> Option<Says> {
        self.says_of(self.sees_in_macos(None).ok()?, prompts)
    }

    fn how(&self) -> Says {
        if self.parts().computer.is_list_added_to() {
            Says::Add
        } else {
            Says::SwitchOn
        }
    }

    /// `is` what macOS says of all apps. Whether it lets the helper into each one that is needed only a
    /// question for that app tells.
    fn says_of(&self, is: HandPermission, prompts: Prompts) -> Option<Says> {
        if is != HandPermission::Allowed {
            return Some(self.how());
        }
        let apps = self.board().not_yet_allowed();
        let mut has_missing = false;
        for app in apps {
            let is_first = prompts == Prompts::OnceForEachApp
                && self.board().guide.prompted.insert(app.id.clone());
            let is = if is_first {
                self.asks_macos(Asker::Person, Some(&app))
            } else {
                self.sees_in_macos(Some(&app))
            };
            has_missing |= match is {
                Ok(is) => is != HandPermission::Allowed,
                // Nothing the person allows would change it.
                Err(NoAnswer::Never) => false,
                Err(NoAnswer::Gone | NoAnswer::Late | NoAnswer::TurnedOff) => return None,
            };
        }
        Some(if has_missing {
            Says::OnlyChosenApps
        } else {
            Says::Allowed(self.board().then())
        })
    }
}

#[cfg(test)]
#[path = "guide_tests.rs"]
mod tests;
