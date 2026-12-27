//! The guide beside System Settings, as far as the desk knows it: what it tells the person to press, and
//! what is true once macOS allows the hand. The app shell draws it. Only while one stands does the desk
//! look whether the permission is there.

use std::time::{Duration, Instant};

use actor_kit::blocking::run_blocking;
use hand_rules::names::AppCopy;
use tokio::sync::watch;
use uuid::Uuid;

use crate::Desk;
use crate::board::Board;
use crate::state::{HandPermission, HandWaits};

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
    /// The call gave up, and its conversation has the button that sends the agent on.
    PersonGoesOn,
    Nothing,
}

/// How the desk looks whether the person has given the permission.
#[derive(Clone, Copy)]
pub(crate) struct Looks {
    every: Duration,
    /// Where no window shows the guide, as in a run out of sight, nobody could end it.
    at_most_unseen: Duration,
}

impl Default for Looks {
    fn default() -> Self {
        Self {
            every: Duration::from_secs(2),
            at_most_unseen: Duration::from_mins(3),
        }
    }
}

#[cfg(any(test, feature = "test-hooks"))]
impl Looks {
    pub(crate) const PLANTED: Self = Self {
        every: Duration::from_millis(2),
        at_most_unseen: Duration::from_millis(400),
    };
}

pub(crate) struct Guide {
    told: watch::Sender<Option<Told>>,
    presses: u64,
    pub(crate) is_looking: bool,
    unseen_until: Instant,
    /// Calls held for macOS's permission at this moment.
    calls: usize,
    /// The turn whose call was held for it last and got through.
    got_through: Option<Uuid>,
}

impl Default for Guide {
    fn default() -> Self {
        Self {
            told: watch::Sender::new(None),
            presses: 0,
            is_looking: false,
            unseen_until: Instant::now(),
            calls: 0,
            got_through: None,
        }
    }
}

impl Guide {
    pub(crate) const fn call_waits(&mut self) {
        self.calls += 1;
    }

    pub(crate) const fn call_waits_no_more(&mut self, turn: Uuid, got_through: bool) {
        self.calls -= 1;
        if got_through {
            self.got_through = Some(turn);
        }
    }

    fn standing(&self) -> Option<Told> {
        *self.told.borrow()
    }

    fn stands(&mut self, unseen_until: Instant) -> u64 {
        self.presses += 1;
        self.unseen_until = unseen_until;
        self.got_through = None;
        self.presses
    }

    fn tells(&self, told: Option<Told>) {
        self.told.send_if_modified(|before| {
            let is_new = *before != told;
            *before = told;
            is_new
        });
    }

    fn still_stands_for(&self, press: u64) -> bool {
        self.standing().is_some_and(|told| told.press == press)
    }

    /// The press the next look is for. `None` ends the looks.
    fn looks_for(&mut self) -> Option<u64> {
        let is_unseen = self.told.receiver_count() == 0;
        if is_unseen && Instant::now() >= self.unseen_until {
            self.tells(None);
        }
        let told = self.standing();
        let told = told.filter(|told| !matches!(told.says, Says::Allowed(_)));
        self.is_looking = told.is_some();
        told.map(|told| told.press)
    }
}

impl Board {
    fn then(&self) -> Then {
        let mut works = self.works.all();
        let has_got_through = self.guide.got_through.is_some_and(|turn| {
            let mut works = self.works.all();
            works.any(|work| work.turn == turn && work.is_turn_open)
        });
        if self.guide.calls > 0 || has_got_through {
            Then::GoesOn
        } else if works.any(|work| waits_for_macos(work.waits)) {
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

impl Desk {
    /// What the guide says from now on; nothing while none stands.
    pub fn guides(&self) -> watch::Receiver<Option<Told>> {
        self.board().guide.told.subscribe()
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
                let _ = desk.sees_what_is_allowed();
            });
        }
    }

    /// Nobody can press anything any more. One who quits it right after the last press is still told.
    pub fn settings_have_quit(&self, press: u64) {
        self.later(move |desk| {
            let says = desk.sees_what_is_allowed();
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
        let says = self.says_of(is).unwrap_or_else(|| self.how());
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
        let every = self.parts().looks.every;
        let (desk, blocking) = (self.clone(), runtime.clone());
        runtime.spawn(async move {
            loop {
                tokio::time::sleep(every).await;
                let one = desk.clone();
                // An error is a quit.
                if run_blocking(blocking.clone(), move || Ok(one.looks_once())).await != Ok(true) {
                    return;
                }
            }
        });
    }

    /// `false` once nobody needs another look.
    fn looks_once(&self) -> bool {
        let press = self.board().guide.looks_for();
        let Some(press) = press else {
            return false;
        };
        // A helper that gives no answer is asked again for as long as the guide stands.
        if let Some(says) = self.sees_what_is_allowed() {
            self.board().guide_says(press, says);
            if matches!(says, Says::Allowed(_)) {
                self.has_changed();
            }
        }
        true
    }

    fn sees_what_is_allowed(&self) -> Option<Says> {
        self.says_of(self.asks_macos(None).ok()?)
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
    fn says_of(&self, is: HandPermission) -> Option<Says> {
        if is != HandPermission::Allowed {
            return Some(self.how());
        }
        let apps = self.board().not_yet_allowed();
        let mut has_missing = false;
        for app in apps {
            has_missing |= self.asks_macos(Some(&app)).ok()? != HandPermission::Allowed;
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
