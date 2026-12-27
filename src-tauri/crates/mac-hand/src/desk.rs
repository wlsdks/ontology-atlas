use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, Once, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use act_door::{Attached, StreamOwner};
use actor_kit::blocking::start_blocking;
use confined_files::epoch_milliseconds;
use hand_rules::names::{AppPicked, HOLD};
use tokio::runtime::Handle;

use crate::atlas_hand::{Hand, NoHand};
use crate::board::Board;
use crate::operations::{HandState, HandStateSnapshot};
use crate::picks::Picks;
use crate::picks_item::{KeptPicks, NoItem, NotChanged, PICKS_STAND_IN, PicksItem};
use crate::record_file::{Found, RecordFile};
use crate::records::Records;
use crate::state::HandTrouble;
use crate::system_calls::installed_apps::InstalledApp;
use crate::system_calls::{Computer, NoComputer};

/// The one desk of the app. Every clone is the same desk.
#[derive(Clone)]
pub struct Desk(Arc<Held>);

/// What the desk stands on; a test plants each of them.
pub(crate) struct Parts {
    /// `false` where there is no hand at all.
    pub(crate) is_offered: bool,
    pub(crate) computer: Box<dyn Computer>,
    pub(crate) item: Box<dyn PicksItem>,
    pub(crate) hand: Box<dyn Hand>,
    /// Whether a helper answers this Atlas at all: it takes one with a signing certificate.
    pub(crate) is_answered: bool,
    /// The folder of the record.
    pub(crate) records: Option<PathBuf>,
    /// Where work goes that nobody waits for. Without one it is done in place.
    pub(crate) later: Option<Handle>,
    pub(crate) hold: Duration,
}

impl Parts {
    /// What keeps the hand from working, whatever is picked.
    fn trouble(&self) -> Option<HandTrouble> {
        (self.is_offered && !self.is_answered).then_some(HandTrouble::AtlasNotSigned)
    }
}

struct Held {
    parts: Parts,
    board: Mutex<Board>,
    /// `None` while it cannot be written: no act goes out then. Its lock is held over the disk, so nobody
    /// takes the board's while he has it.
    record: Mutex<Option<RecordFile>>,
    /// Something changed on the board that a call may wait for.
    changed: Condvar,
    /// The Keychain and the record are read once, by whoever needs them first.
    read: Once,
    /// The picks as Atlas knows them. Its lock is held over the Keychain, so there is one change at a time.
    picking: Mutex<KeptPicks>,
    /// The apps as they were found last.
    apps: Mutex<Option<(Instant, Arc<Vec<InstalledApp>>)>>,
    told: Arc<StreamOwner<HandState>>,
}

impl Default for Desk {
    /// Where the hand is not offered: it lends no tool, knows no app and reads nothing.
    fn default() -> Self {
        Self::over(Parts {
            is_offered: false,
            computer: Box::new(NoComputer),
            item: Box::new(NoItem),
            hand: Box::new(NoHand),
            is_answered: false,
            records: None,
            later: None,
            hold: HOLD,
        })
    }
}

impl Desk {
    /// The desk of the running app, whose version is `build`. It reads and starts nothing before somebody
    /// asks for it.
    pub fn of_this_app(app_data: &Path, later: &Handle, build: &'static str) -> Self {
        // A build whose picks are in memory is one of a test, which must not reach the person's own files.
        if crate::IS_OFFERED && !PICKS_STAND_IN {
            Self::on_this_mac(app_data, later, build)
        } else {
            Self::default()
        }
    }

    #[cfg(target_os = "macos")]
    fn on_this_mac(app_data: &Path, later: &Handle, build: &'static str) -> Self {
        use crate::atlas_hand::seat::{Seat, Starts};
        use crate::atlas_hand::stand_in::{NAMED, StandIn};
        use crate::atlas_hand::start::Bundled;

        let is_answered = NAMED.is_some() || machine_calls::signed_by::is_signed_for_the_hand();
        let starts: Box<dyn Starts> = match NAMED {
            Some(program) => Box::new(StandIn(program)),
            None => Box::new(Bundled),
        };
        let hand: Box<dyn Hand> = if is_answered {
            Box::new(Seat::new(starts, build, later.clone()))
        } else {
            Box::new(NoHand)
        };
        Self::over(Parts {
            is_offered: true,
            computer: Box::new(crate::system_calls::ThisMac),
            item: crate::picks_item::keychain::Keychain::open().map_or_else(
                || Box::new(NoItem) as Box<dyn PicksItem>,
                |item| Box::new(item),
            ),
            hand,
            is_answered,
            records: Some(app_data.join("hand")),
            later: Some(later.clone()),
            hold: HOLD,
        })
    }

    #[cfg(not(target_os = "macos"))]
    fn on_this_mac(_: &Path, _: &Handle, _: &'static str) -> Self {
        Self::default()
    }

    pub(crate) fn over(parts: Parts) -> Self {
        let told = Arc::new(StreamOwner::new(HandStateSnapshot {
            is_offered: parts.is_offered,
            is_list_added_to: parts.computer.is_list_added_to(),
            trouble: parts.trouble(),
            picks: Vec::new(),
            asks: Vec::new(),
            at_work: Vec::new(),
            records: Vec::new(),
        }));
        Self(Arc::new(Held {
            parts,
            board: Mutex::new(Board::telling(Arc::clone(&told))),
            record: Mutex::new(None),
            changed: Condvar::new(),
            read: Once::new(),
            picking: Mutex::new(KeptPicks::default()),
            apps: Mutex::new(None),
            told,
        }))
    }

    pub(crate) fn parts(&self) -> &Parts {
        &self.0.parts
    }

    pub(crate) fn hand(&self) -> &dyn Hand {
        self.0.parts.hand.as_ref()
    }

    pub(crate) fn board(&self) -> MutexGuard<'_, Board> {
        self.0.board.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(crate) fn record(&self) -> MutexGuard<'_, Option<RecordFile>> {
        self.0.record.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The board again once something changed on it, or a moment later.
    pub(crate) fn wait<'a>(
        &self,
        board: MutexGuard<'a, Board>,
        at_most: Duration,
    ) -> MutexGuard<'a, Board> {
        let waited = self.0.changed.wait_timeout(board, at_most);
        waited.unwrap_or_else(PoisonError::into_inner).0
    }

    /// Whoever waits looks again.
    pub(crate) fn has_changed(&self) {
        self.0.changed.notify_all();
    }

    /// Runs on a thread of its own, and a quit waits for it a moment.
    pub(crate) fn later(&self, work: impl FnOnce(&Self) + Send + 'static) {
        match &self.0.parts.later {
            Some(runtime) => {
                let desk = self.clone();
                start_blocking(runtime, move || work(&desk));
            }
            None => work(self),
        }
    }

    /// Without reading what was kept: that follows as soon as it is read.
    pub(crate) fn attach(&self) -> Attached<HandState> {
        if self.0.parts.is_offered {
            self.later(|desk| {
                desk.read_what_is_kept();
                desk.trims_the_record();
            });
        }
        self.0.told.attach()
    }

    #[cfg(test)]
    pub(crate) fn follow(&self) -> act_door::Follower<HandState> {
        self.0.told.follow()
    }

    /// The first who comes reads; whoever comes meanwhile waits for it.
    pub(crate) fn read_what_is_kept(&self) {
        self.0.read.call_once(|| {
            let picks = {
                let mut kept = self.picking();
                kept.picks(self.parts().item.as_ref()).cloned()
            };
            let picks = picks.map(|picks| self.present(picks));
            let found = self.open_record().map(|(file, found)| {
                *self.record() = Some(file);
                found
            });
            let mut board = self.board();
            let trouble = match picks {
                Ok(picks) => {
                    board.set_picks(picks);
                    None
                }
                Err(why) => Some(HandTrouble::from(why)),
            };
            if let Some(found) = found {
                board.set_records(Records::of(found.runs));
            }
            self.tell_trouble(&board, trouble);
        });
    }

    pub(crate) fn open_record(&self) -> Option<(RecordFile, Found)> {
        let folder = self.parts().records.as_deref()?;
        let opened = RecordFile::open(folder, now_ms());
        opened
            .inspect_err(|error| log::warn!("the record of the hand does not open: {error}"))
            .ok()
    }

    fn tell_trouble(&self, board: &Board, of_the_picks: Option<HandTrouble>) {
        board.tell_trouble(self.parts().trouble().or(of_the_picks));
    }

    /// Those whose copy still stands where it was picked, signed as it was. Any other is another app.
    fn present(&self, mut picks: Picks) -> Picks {
        if !picks.all().is_empty() {
            let apps = self.apps(Duration::ZERO);
            picks.keep(|picked| {
                apps.iter().any(|app| app.copy == picked.app)
                    && self
                        .parts()
                        .computer
                        .signature(&picked.app.path)
                        .is_some_and(|now| {
                            !now.requirement.is_empty() && now.requirement == picked.requirement
                        })
            });
        }
        picks
    }

    /// An app that was replaced since it was picked leaves the list, and is asked for like any other.
    pub(crate) fn lets_replaced_picks_go(&self) {
        let _one = self.picking();
        let picks = self.board().picks.clone();
        let picks = self.present(picks);
        self.board().set_picks(picks);
    }

    fn picking(&self) -> MutexGuard<'_, KeptPicks> {
        self.0
            .picking
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    /// The apps of this computer, as they were found at most `ago`.
    pub(crate) fn apps(&self, ago: Duration) -> Arc<Vec<InstalledApp>> {
        let mut last = self.0.apps.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some((at, apps)) = last.as_ref()
            && at.elapsed() < ago
        {
            return Arc::clone(apps);
        }
        let apps = Arc::new(self.parts().computer.apps());
        *last = Some((Instant::now(), Arc::clone(&apps)));
        apps
    }

    pub(crate) fn pick(&self, picked: AppPicked) -> Result<(), NotChanged> {
        self.change_picks(|picks| picks.add(picked))
    }

    /// Writes the change to the Keychain first: what it did not keep is not picked.
    pub(crate) fn change_picks(&self, edit: impl FnOnce(&mut Picks)) -> Result<(), NotChanged> {
        self.read_what_is_kept();
        let mut kept = self.picking();
        let changed = kept.change(self.parts().item.as_ref(), edit);
        let changed = changed.map(|picks| self.present(picks));
        let mut board = self.board();
        match changed {
            Ok(picks) => {
                board.set_picks(picks);
                self.tell_trouble(&board, None);
                self.has_changed();
                Ok(())
            }
            Err(NotChanged::NotRead(why)) => {
                board.set_picks(Picks::default());
                self.tell_trouble(&board, Some(why.into()));
                Err(NotChanged::NotRead(why))
            }
            Err(why) => Err(why),
        }
    }
}

pub(crate) fn now_ms() -> i64 {
    epoch_milliseconds(SystemTime::now())
}
