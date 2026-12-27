//! The parts a desk stands on, planted: no app is read, no program is started and no Keychain is asked.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{SyncSender, sync_channel};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use hand_rules::names::{AppCopy, AppPicked, BundleId};
use hand_rules::seen::{ActSeen, AsAsked, LookSeen, Outcome, PartSeen};
use hand_rules::shut::Declares;
use hand_rules::wire::{AskOf, Permission, ToldOf};
use serde_json::Value;
use tokio::runtime::Handle;
use turn_door::{
    AnswersTurn as _, AskedBy, Cancelled, ConversationKey, Reach, Road, ToolCall, Turn,
};
use uuid::Uuid;

use crate::Desk;
use crate::atlas_hand::{Asked, HEARD_OF_ONE, Hand, Heard, Life};
use crate::desk::Parts;
use crate::guide::Looks;
use crate::kept_item::{KeptItem, NotWritten};
use crate::picks::{NotRead, Picks};
use crate::system_calls::Computer;
use crate::system_calls::installed_apps::{InstalledApp, Signature};

mod to_crash;
#[cfg(test)]
#[path = "planted/tried_tests.rs"]
mod tried;

pub use to_crash::{ToCrash, to_crash};
#[cfg(test)]
pub(crate) use tried::{PlantedDesk, acts};

pub(crate) const NOTES: &str = "com.apple.notes";

pub(crate) fn installed(id: &str, name: &str) -> InstalledApp {
    InstalledApp {
        copy: AppCopy {
            id: BundleId::parse(id).expect("an identifier"),
            path: format!("/Applications/{name}.app").into(),
        },
        name: name.into(),
        also_named: Vec::new(),
        declares: Declares::default(),
        is_running: false,
    }
}

/// A new turn of the conversation `number`.
pub(crate) fn turn(number: u128, by: AskedBy) -> Turn {
    Turn {
        of: ConversationKey {
            road: Road::Chat,
            id: Uuid::from_u128(number),
        },
        id: Uuid::new_v4(),
        by,
        may: Reach::Act,
    }
}

pub(crate) fn picked(app: &InstalledApp) -> AppPicked {
    AppPicked {
        app: app.copy.clone(),
        name: app.name.clone(),
        requirement: signed(&app.copy.path).requirement,
        at_ms: 0,
    }
}

/// As a developer Apple knows signs an app.
pub(crate) fn signed(app: &Path) -> Signature {
    Signature {
        requirement: format!("signed as {}", app.display()),
        has_known_signer: true,
    }
}

/// A computer with these apps and no other.
#[derive(Clone, Default)]
pub(crate) struct PlantedMac {
    pub(crate) apps: Arc<Mutex<Vec<InstalledApp>>>,
    pub(crate) opened: Arc<Mutex<Vec<PathBuf>>>,
    /// By place, where it is not signed as `signed` says.
    pub(crate) signatures: Arc<Mutex<HashMap<PathBuf, Option<Signature>>>>,
    /// What happens as an app is opened; it did not start when this says `false`.
    #[cfg(test)]
    pub(crate) opens: Arc<std::sync::OnceLock<Opens>>,
    pub(crate) pages_opened: Arc<AtomicU32>,
    pub(crate) opens_no_page: Arc<AtomicBool>,
}

#[cfg(test)]
type Opens = Box<dyn Fn() -> bool + Send + Sync>;

impl PlantedMac {
    pub(crate) fn with(apps: &[InstalledApp]) -> Self {
        let mac = Self::default();
        *locked(&mac.apps) = apps.to_vec();
        mac
    }
}

impl Computer for PlantedMac {
    fn apps(&self) -> Vec<InstalledApp> {
        locked(&self.apps).clone()
    }

    fn icon(&self, _: &Path) -> Option<Vec<u8>> {
        Some(b"png".to_vec())
    }

    fn signature(&self, app: &Path) -> Option<Signature> {
        let other = locked(&self.signatures).get(app).cloned();
        other.unwrap_or_else(|| Some(signed(app)))
    }

    fn open_behind(&self, app: &Path) -> bool {
        locked(&self.opened).push(app.to_path_buf());
        #[cfg(test)]
        if let Some(opens) = self.opens.get() {
            return opens();
        }
        true
    }

    fn open_permission_page(&self) -> bool {
        self.pages_opened.fetch_add(1, Ordering::SeqCst);
        !self.opens_no_page.load(Ordering::SeqCst)
    }

    fn is_list_added_to(&self) -> bool {
        true
    }
}

/// The item in memory. `place` is a file that is there while something is picked.
#[derive(Clone, Default)]
pub(crate) struct PlantedItem {
    pub(crate) text: Arc<Mutex<Option<String>>>,
    pub(crate) takes_nothing: Arc<AtomicBool>,
    /// How often it does not let itself be read.
    pub(crate) fails: Arc<AtomicU32>,
    /// Held while macOS asks the person whether it may be read.
    pub(crate) asks: Arc<Mutex<()>>,
    /// How often it was read, counted before it answers.
    pub(crate) reads: Arc<AtomicU32>,
    place: Option<PathBuf>,
}

impl PlantedItem {
    pub(crate) fn with(picked: impl IntoIterator<Item = AppPicked>) -> Self {
        let mut picks = Picks::default();
        picked.into_iter().for_each(|one| picks.add(one));
        let item = Self::default();
        *locked(&item.text) = picks.text();
        item
    }
}

impl KeptItem for PlantedItem {
    fn text(&self) -> Result<Option<String>, NotRead> {
        self.reads.fetch_add(1, Ordering::SeqCst);
        let _answered = locked(&self.asks);
        let one_less = |left: u32| left.checked_sub(1);
        let fails = self
            .fails
            .try_update(Ordering::SeqCst, Ordering::SeqCst, one_less);
        if fails.is_ok() {
            return Err(NotRead::Unreadable);
        }
        Ok(locked(&self.text).clone())
    }

    fn write(&self, text: &str) -> Result<(), NotWritten> {
        let _answered = locked(&self.asks);
        if self.takes_nothing.load(Ordering::SeqCst) {
            return Err(NotWritten);
        }
        if let Some(place) = &self.place {
            let is_empty = Picks::read(Some(text)).is_ok_and(|picks| picks.all().is_empty());
            flip(place, !is_empty);
        }
        *locked(&self.text) = Some(text.to_owned());
        Ok(())
    }
}

fn flip(place: &Path, is_there: bool) {
    if is_there {
        std::fs::write(place, "").expect("the place takes a file");
    } else {
        let _ = std::fs::remove_file(place);
    }
}

/// What a planted helper does with an ask.
pub(crate) enum Does {
    Tells(ToldOf),
    /// It ends, and has sent nothing back.
    #[cfg(test)]
    Dies,
    /// Its answer comes with [`PlantedHand::tells`].
    #[cfg(test)]
    Waits,
}

type Script = dyn Fn(&AskOf) -> Does + Send + Sync;

/// A helper that keeps every line it was sent.
#[derive(Clone)]
pub(crate) struct PlantedHand {
    script: Arc<Script>,
    state: Arc<Mutex<Planted>>,
    pub(crate) within: Duration,
    /// What happens while one starts.
    #[cfg(test)]
    pub(crate) starting: Arc<std::sync::OnceLock<Box<dyn Fn() + Send + Sync>>>,
}

#[derive(Default)]
struct Planted {
    lives: u64,
    is_alive: bool,
    next: u64,
    lines: Vec<AskOf>,
    waiting: HashMap<u64, SyncSender<Heard>>,
    in_front: HashMap<BundleId, bool>,
}

impl PlantedHand {
    pub(crate) fn that(script: impl Fn(&AskOf) -> Does + Send + Sync + 'static) -> Self {
        Self {
            script: Arc::new(script),
            state: Arc::default(),
            within: Duration::from_secs(20),
            #[cfg(test)]
            starting: Arc::default(),
        }
    }

    /// As another planted helper would, whose answers it takes for its own.
    #[cfg(test)]
    pub(crate) fn answers(&self, what: &AskOf) -> Does {
        (self.script)(what)
    }

    pub(crate) fn dies(&self) {
        let mut state = locked(&self.state);
        state.is_alive = false;
        state.waiting.clear();
    }
}

impl Hand for PlantedHand {
    fn wake(&self) -> Option<Life> {
        #[cfg(test)]
        if self.living().is_none()
            && let Some(starting) = self.starting.get()
        {
            starting();
        }
        let mut state = locked(&self.state);
        if !state.is_alive {
            state.lives += 1;
            state.is_alive = true;
        }
        Some(Life(state.lives))
    }

    fn living(&self) -> Option<Life> {
        let state = locked(&self.state);
        state.is_alive.then_some(Life(state.lives))
    }

    fn send(&self, to: Life, what: AskOf) -> Option<Asked> {
        if self.living() != Some(to) {
            return None;
        }
        let (tells, told) = sync_channel(HEARD_OF_ONE);
        tells.send(Heard::IsTakenUp).expect("it is heard");
        let id = {
            let mut state = locked(&self.state);
            state.lines.push(what.clone());
            state.next += 1;
            state.next
        };
        match (self.script)(&what) {
            Does::Tells(answer) => tells.send(Heard::Told(answer)).expect("it is heard"),
            #[cfg(test)]
            Does::Dies => self.dies(),
            #[cfg(test)]
            Does::Waits => {
                locked(&self.state).waiting.insert(id, tells);
            }
        }
        Some(Asked::of(id, told))
    }

    fn end(&self, _: Life) {
        self.dies();
    }

    fn is_in_front(&self, app: &BundleId) -> Option<bool> {
        locked(&self.state).in_front.get(app).copied()
    }

    fn answers_within(&self) -> Duration {
        self.within
    }
}

pub(crate) fn part(id: u32, name: &str) -> PartSeen {
    PartSeen {
        id,
        depth: 1,
        role: "Button".into(),
        name: name.into(),
        value: None,
        whole: true,
    }
}

pub(crate) fn look(names: &[&str]) -> LookSeen {
    LookSeen {
        parts: (1..).zip(names).map(|(id, name)| part(id, name)).collect(),
        cut_short: false,
        covered: false,
    }
}

pub(crate) fn changed(outcome: Outcome) -> ToldOf {
    let after = look(&["Send", "Sent"]);
    ToldOf::Act {
        text: "changed: 2 Button \"Sent\"".into(),
        seen: ActSeen {
            outcome,
            as_asked: AsAsked::NoEnd,
            part: Some(1),
            new: vec![part(2, "Sent")],
            after: Some(after),
            still_changing: false,
            came_forward: false,
            took_ms: 1,
        },
    }
}

/// A helper macOS allows everything, in an app where each press changes something.
pub(crate) fn as_asked(what: &AskOf) -> Does {
    Does::Tells(match what {
        AskOf::Permission { .. } => ToldOf::Permission {
            is: Permission::Allowed,
        },
        AskOf::Look { .. } => ToldOf::Look {
            text: "1 Button \"Send\"".into(),
            look: look(&["Send"]),
        },
        AskOf::Act { .. } => changed(Outcome::Changed),
        AskOf::Stop {} | AskOf::CallBack { .. } => ToldOf::Stopped { sent: None },
    })
}

/// Its record is in the folder `records`. Without `later` what a turn leaves to do is done in place.
pub(crate) fn desk_over(
    mac: PlantedMac,
    item: PlantedItem,
    hand: PlantedHand,
    records: &Path,
    hold: Duration,
    later: Option<Handle>,
) -> Desk {
    desk_with(mac, item, None, hand, records, hold, later)
}

/// The same with an item that says Off, as in an Atlas that is signed for it.
pub(crate) fn desk_with(
    mac: PlantedMac,
    item: PlantedItem,
    off: Option<PlantedItem>,
    hand: PlantedHand,
    records: &Path,
    hold: Duration,
    later: Option<Handle>,
) -> Desk {
    Desk::over(Parts {
        off: off.map(|off| Box::new(off) as Box<dyn KeptItem>),
        is_offered: true,
        computer: Box::new(mac),
        item: Box::new(item),
        hand: Box::new(hand),
        is_answered: true,
        records: Some(records.to_path_buf()),
        later,
        hold,
        looks: Looks::PLANTED,
    })
}

/// What the agent is told for a call.
pub(crate) fn told(desk: &Desk, turn: &Turn, name: &str, arguments: Value) -> String {
    let call = ToolCall {
        name: name.into(),
        arguments,
    };
    desk.call(turn, call, &Cancelled::default()).text
}

pub(crate) fn locked<T>(held: &Mutex<T>) -> MutexGuard<'_, T> {
    held.lock().unwrap_or_else(PoisonError::into_inner)
}
