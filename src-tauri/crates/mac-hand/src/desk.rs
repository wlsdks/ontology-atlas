use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, Once, PoisonError, TryLockError};
use std::time::{Duration, Instant, SystemTime};

use act_door::{Attached, StreamOwner};
use actor_kit::blocking::start_blocking;
use confined_files::epoch_milliseconds;
use hand_rules::answers::Code;
use hand_rules::names::{AppPicked, HOLD};
use tokio::runtime::Handle;

use crate::agent_words::Answer;
use crate::atlas_hand::{Hand, NoHand};
use crate::board::{Board, Reading};
use crate::calls::{Call, is_over};
use crate::control::Control;
use crate::every_app::EveryApp;
use crate::guide::Looks;
use crate::kept_item::{KeptItem, NoItem, PICKS_STAND_IN};
use crate::operations::{HandState, HandStateSnapshot};
use crate::picks::{NotRead, Picks};
use crate::picks_item::{KeptPicks, NotChanged};
use crate::record_file::{Found, RecordFile};
use crate::records::Records;
use crate::state::{HandPermission, HandTrouble, HandWaits};
use crate::switch::Switch;
use crate::system_calls::installed_apps::InstalledApp;
use crate::system_calls::{Computer, NoComputer};

const KEYCHAIN_ASKS: &str = "macOS asks the person whether Atlas may read its own list of the apps they allowed. Tell them that \
     you wait, and end your turn; they can let you go on.";

/// The signing of an app looks for the first of these words in its program, to tell whether the hand is in
/// it (`scripts/lib/macos-artifact/hand-signing.mjs`). A build without the hand has them nowhere.
#[cfg(target_os = "macos")]
const HAND_IS_IN_THIS_BUILD: &str = if crate::IS_OFFERED {
    "atlas-mac-hand: the hand is in this build"
} else {
    "atlas-mac-hand: no hand"
};

/// The one desk of the app. Every clone is the same desk.
#[derive(Clone)]
pub struct Desk(Arc<Held>);

/// What the desk stands on; a test plants each of them.
pub(crate) struct Parts {
    /// `false` where there is no hand at all.
    pub(crate) is_offered: bool,
    pub(crate) computer: Box<dyn Computer>,
    pub(crate) item: Box<dyn KeptItem>,
    /// What says that it is off beside the file; `None` where the file alone does.
    pub(crate) off: Option<Box<dyn KeptItem>>,
    pub(crate) hand: Box<dyn Hand>,
    /// Whether a helper answers this Atlas at all: it takes one with a signing certificate.
    pub(crate) is_answered: bool,
    /// The folder of the record.
    pub(crate) records: Option<PathBuf>,
    /// Where work goes that nobody waits for. Without one it is done in place.
    pub(crate) later: Option<Handle>,
    pub(crate) hold: Duration,
    pub(crate) looks: Looks,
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
    /// The record is opened by whoever needs it first.
    record_is_opened: Once,
    /// The picks as Atlas knows them. Its lock is held over the Keychain, so there is one change at a time.
    picking: Mutex<KeptPicks>,
    /// Held over the disk while the switch is kept, so that the last press is the one it keeps.
    switching: Mutex<()>,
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
            off: None,
            hand: Box::new(NoHand),
            is_answered: false,
            records: None,
            later: None,
            hold: HOLD,
            looks: Looks::default(),
        })
    }
}

impl Desk {
    /// The desk of the running app, whose version is `build`. Beside its switch it reads nothing before
    /// somebody asks for it, and starts nothing.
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
        use crate::kept_item::keychain::Keychains;
        use crate::kept_item::place::{IS_FROM_A_WORKFLOW, Signed, place_of};
        use machine_calls::signed_by::{OwnGroup, own_group};

        let signed = match own_group() {
            OwnGroup::Named(group) => Signed::InGroup(group),
            OwnGroup::Without => Signed::WithoutGroup,
            OwnGroup::NotTold => Signed::NotTold,
        };
        let place = place_of(signed, IS_FROM_A_WORKFLOW);
        log::info!("{HAND_IS_IN_THIS_BUILD}, and keeps the person's choices in: {place:?}");
        let Some(keychains) = place.ok().and_then(|place| Keychains::open(&place)) else {
            log::error!("the hand is not offered: there is no place for the person's choices");
            return Self::default();
        };
        let off = keychains.off();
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
            item: Box::new(keychains.picks()),
            off: off.map(|off| Box::new(off) as Box<dyn KeptItem>),
            hand,
            is_answered,
            records: Some(app_data.join("hand")),
            later: Some(later.clone()),
            hold: HOLD,
            looks: Looks::default(),
        })
    }

    #[cfg(not(target_os = "macos"))]
    fn on_this_mac(_: &Path, _: &Handle, _: &'static str) -> Self {
        Self::default()
    }

    pub(crate) fn over(parts: Parts) -> Self {
        let switch = Switch::as_left(
            parts.records.as_deref(),
            parts.off.as_deref(),
            parts.item.as_ref(),
        );
        let control = Control::as_left(parts.records.as_deref());
        let told = Arc::new(StreamOwner::new(HandStateSnapshot {
            is_offered: parts.is_offered,
            switch: switch.told(),
            control: control.told(),
            is_list_added_to: parts.computer.is_list_added_to(),
            trouble: parts.trouble(),
            permission: HandPermission::Unknown,
            every_app: EveryApp::default().told(),
            picks: Vec::new(),
            asks: Vec::new(),
            at_work: Vec::new(),
            records: Vec::new(),
        }));
        Self(Arc::new(Held {
            parts,
            board: Mutex::new(Board::telling(Arc::clone(&told), switch, control)),
            record: Mutex::new(None),
            changed: Condvar::new(),
            record_is_opened: Once::new(),
            picking: Mutex::new(KeptPicks::default()),
            switching: Mutex::default(),
            apps: Mutex::new(None),
            told,
        }))
    }

    /// Whether this Atlas has the hand: the build was made with it and is signed as it has to be.
    pub fn is_offered(&self) -> bool {
        crate::IS_OFFERED && self.0.parts.is_offered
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

    /// Waits for macOS's question about the Keychain as long as it stands. Whoever comes meanwhile shares what
    /// came of it, and one that failed is tried again by the next.
    pub(crate) fn read_what_is_kept(&self) {
        self.opens_the_record();
        let tried = {
            let mut board = self.board();
            if board.reading.is_done {
                return;
            }
            board.reading.is_under_way = true;
            board.reading.tried
        };
        self.reads_the_picks(tried);
    }

    /// The same for a call, which answers in its time and hears a stop.
    pub(crate) fn knows_the_picks(&self, call: &Call<'_>) -> Result<(), Answer> {
        let (tried, is_first) = {
            let mut board = self.board();
            let is_told_no =
                !board.reading.is_under_way && board.reading.tried_in == Some(call.turn.id);
            if board.reading.is_done || is_told_no {
                return Ok(());
            }
            if let Some(code) = is_over(&mut board, call.turn, call.cancelled) {
                return Err(code.into());
            }
            // The page shows it, and the person can stop it.
            board.waits(call.turn, &call.app, HandWaits::Nothing, now_ms());
            let was_under_way = std::mem::replace(&mut board.reading.is_under_way, true);
            board.reading.tried_in = Some(call.turn.id);
            (board.reading.tried, !was_under_way)
        };
        if is_first {
            self.later(move |desk| {
                desk.opens_the_record();
                desk.reads_the_picks(tried);
            });
        }
        let late = Answer::saying(Code::WaitingForPerson, KEYCHAIN_ASKS);
        self.held(call, late, |board| {
            let is_tried = board.reading.is_done || board.reading.tried != tried;
            is_tried.then_some(Ok(()))
        })
    }

    /// Unless somebody has tried since `tried`.
    fn reads_the_picks(&self, tried: u64) {
        let mut kept = self.picking();
        let is_first = self.board().reading.tried == tried;
        if is_first {
            // The page is told why not.
            let _ = self.takes_over(&mut kept);
        }
    }

    /// The picks of the Keychain, once they are read.
    fn takes_over(&self, kept: &mut KeptPicks) -> Result<(), NotRead> {
        let picks = kept.picks(self.parts().item.as_ref()).cloned();
        let picks = picks.map(|picks| self.present(picks));
        let mut board = self.board();
        board.reading = Reading {
            tried: board.reading.tried + 1,
            tried_in: board.reading.tried_in,
            is_under_way: false,
            is_done: picks.is_ok(),
        };
        let read = picks.map(|picks| board.set_picks(picks));
        self.tell_trouble(&board, read.err().map(HandTrouble::from));
        self.has_changed();
        drop(board);
        self.keeps_that_an_app_was_picked();
        read
    }

    fn opens_the_record(&self) {
        self.0.record_is_opened.call_once(|| {
            if let Some((file, found)) = self.open_record() {
                *self.record() = Some(file);
                self.board().set_records(Records::of(found.runs));
            }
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
            let mut of_unknown_maker = Vec::new();
            picks.keep(|picked| {
                let is_there = apps.iter().any(|app| app.copy == picked.app);
                let now = is_there.then(|| self.parts().computer.signature(&picked.app.path));
                let now = now.flatten().filter(|now| {
                    !now.requirement.is_empty() && now.requirement == picked.requirement
                });
                if now.as_ref().is_some_and(|now| !now.has_known_signer) {
                    of_unknown_maker.push(picked.app.id.clone());
                }
                now.is_some()
            });
            picks.set_of_unknown_maker(of_unknown_maker);
        }
        picks
    }

    /// An app that was replaced since it was picked leaves the list, and is asked for like any other.
    /// While the list is read or changed it stays there, and fits the app no more than before.
    pub(crate) fn lets_replaced_picks_go(&self) {
        let _one = match self.0.picking.try_lock() {
            Ok(one) => one,
            Err(TryLockError::Poisoned(one)) => one.into_inner(),
            Err(TryLockError::WouldBlock) => return,
        };
        let picks = self.board().picks.clone();
        let picks = self.present(picks);
        self.board().set_picks(picks);
    }

    pub(crate) fn switching(&self) -> MutexGuard<'_, ()> {
        self.0
            .switching
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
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
        let id = picked.app.id.clone();
        self.change_picks(|picks| picks.add(picked))?;
        // A pick is the person's newer word on this app, in every conversation.
        self.board().talks().for_each(|talk| talk.has_new_yes(&id));
        Ok(())
    }

    /// Writes the change to the Keychain first: what it did not keep is not picked.
    pub(crate) fn change_picks(&self, edit: impl FnOnce(&mut Picks)) -> Result<(), NotChanged> {
        self.change_picks_unless_ended(None, edit)
    }

    /// The same for a press that every app be allowed or not, made when that had been turned off `ended`
    /// times: an Off that came since goes before it.
    pub(crate) fn change_picks_unless_ended(
        &self,
        ended: Option<u64>,
        edit: impl FnOnce(&mut Picks),
    ) -> Result<(), NotChanged> {
        self.opens_the_record();
        let mut kept = self.picking();
        let is_read = self.board().reading.is_done;
        if !is_read {
            self.takes_over(&mut kept).map_err(NotChanged::NotRead)?;
        }
        let mut ended_now = 0;
        let picks = kept.change(self.parts().item.as_ref(), |picks| {
            let board = self.board();
            // An Off that was not kept is kept with whatever is written next.
            board.every_app.holds_back(picks);
            ended_now = board.every_app.ended();
            drop(board);
            edit(picks);
        })?;
        self.keeps_on_with_the_picks();
        let picks = self.present(picks);
        let mut board = self.board();
        board.every_app_is_kept_as(&picks, ended.unwrap_or(ended_now));
        board.set_picks(picks);
        self.tell_trouble(&board, None);
        self.has_changed();
        drop(board);
        self.keeps_that_an_app_was_picked();
        Ok(())
    }
}

pub(crate) fn now_ms() -> i64 {
    epoch_milliseconds(SystemTime::now())
}
