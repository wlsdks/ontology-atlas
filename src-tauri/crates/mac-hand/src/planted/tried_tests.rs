use std::path::PathBuf;
use std::sync::LazyLock;
use std::time::Duration;

use act_door::{CatalogueBuilder, Door, PageMint, Turns};
use hand_rules::wire::{AskOf, ToldOf};
use serde_json::{Value, json};
use tempfile::TempDir;
use test_acts::Acts;
use tokio::runtime::{Builder, Handle};
use turn_door::{AnswersTurn as _, AskedBy, Turn};

use super::{PlantedHand, PlantedItem, PlantedMac, desk_with, locked, told, turn};
use crate::Desk;
use crate::atlas_hand::Heard;
use crate::system_calls::installed_apps::InstalledApp;

/// A desk with its planted parts at hand, and what a test asks of it.
pub(crate) struct PlantedDesk {
    pub(crate) desk: Desk,
    pub(crate) mac: PlantedMac,
    pub(crate) item: PlantedItem,
    pub(crate) hand: PlantedHand,
    folder: TempDir,
}

impl PlantedDesk {
    /// Its record is in a folder of its own.
    pub(crate) fn tried(
        apps: &[InstalledApp],
        item: PlantedItem,
        hand: PlantedHand,
        hold: Duration,
    ) -> Self {
        let folder = tempfile::tempdir().expect("a folder");
        Self::tried_in(folder, apps, item, hand, hold)
    }

    /// What nobody waits for goes to a thread of `later`, as in the app.
    pub(crate) fn tried_beside(
        later: &Handle,
        apps: &[InstalledApp],
        item: PlantedItem,
        hand: PlantedHand,
        hold: Duration,
    ) -> Self {
        let folder = tempfile::tempdir().expect("a folder");
        Self::over(folder, apps, item, None, hand, hold, Some(later.clone()))
    }

    pub(crate) fn tried_in(
        folder: TempDir,
        apps: &[InstalledApp],
        item: PlantedItem,
        hand: PlantedHand,
        hold: Duration,
    ) -> Self {
        Self::over(folder, apps, item, None, hand, hold, None)
    }

    /// Of an Atlas whose keychain says Off too, in `off`.
    pub(crate) fn signed_in(
        folder: TempDir,
        apps: &[InstalledApp],
        item: PlantedItem,
        off: &PlantedItem,
        hand: PlantedHand,
        hold: Duration,
    ) -> Self {
        Self::over(folder, apps, item, Some(off.clone()), hand, hold, None)
    }

    fn over(
        folder: TempDir,
        apps: &[InstalledApp],
        item: PlantedItem,
        off: Option<PlantedItem>,
        hand: PlantedHand,
        hold: Duration,
        later: Option<Handle>,
    ) -> Self {
        let mac = PlantedMac::with(apps);
        let records = folder.path().join("hand");
        let (its_mac, its_item, its_hand) = (mac.clone(), item.clone(), hand.clone());
        let desk = desk_with(its_mac, its_item, off, its_hand, &records, hold, later);
        Self {
            desk,
            mac,
            item,
            hand,
            folder,
        }
    }

    pub(crate) fn records(&self) -> PathBuf {
        self.folder.path().join("hand")
    }

    /// A turn the person wrote, open now.
    pub(crate) fn turn(&self, conversation: u128) -> Turn {
        self.turn_by(conversation, AskedBy::Person)
    }

    pub(crate) fn turn_by(&self, conversation: u128, by: AskedBy) -> Turn {
        let turn = turn(conversation, by);
        self.desk.turn_begins(&turn);
        turn
    }

    pub(crate) fn ends(&self, turn: &Turn) {
        self.desk.turn_over(turn);
    }

    pub(crate) fn looks(&self, turn: &Turn, app: &str) -> String {
        told(&self.desk, turn, "look", json!({ "app": app }))
    }

    pub(crate) fn presses(&self, turn: &Turn, app: &str, part: &str) -> String {
        told(
            &self.desk,
            turn,
            "press",
            json!({ "app": app, "part": part }),
        )
    }

    /// What the page has been told so far.
    pub(crate) fn present(&self) -> Value {
        let runtime = tokio::runtime::Builder::new_current_thread().build();
        let present = runtime
            .expect("a runtime")
            .block_on(self.desk.follow().next());
        serde_json::to_value(present.expect("it has not ended").as_ref()).expect("writes")
    }

    /// The page's press, from its offer on: what became of it, or the code it was refused with.
    pub(crate) fn does(&self, act: &str, input: &Value) -> Result<Value, String> {
        // Each press is one Atlas, whose log is its own.
        let log = tempfile::tempdir().expect("a folder");
        let door = Door::with_log_in(log.path().to_path_buf(), Turns::shared_with_nobody());
        let acts = acts(&self.desk, door);
        let offer = acts.offer(act, input)?;
        let mut told = acts.pressed(&offer)?;
        match told[0]["kind"].as_str() {
            Some("done") => Ok(told[0]["did"].take()),
            _ => Err(told[0].to_string()),
        }
    }

    /// Answers the question that came first.
    pub(crate) fn answers(&self, answer: &str) -> Result<Value, String> {
        let ask = self.present()["asks"][0]["id"].clone();
        self.does("hand_ask_answer", &json!({ "ask": ask, "answer": answer }))
    }

    pub(crate) fn stops(&self, turn: &Turn) -> Value {
        let stopped = self.does("hand_stop", &json!({ "conversation": turn.of.id }));
        stopped.expect("it stops")["sent"].take()
    }
}

static MINT: LazyLock<PageMint> = LazyLock::new(|| PageMint::take().expect("the one mint"));

pub(crate) fn acts(desk: &Desk, door: Door) -> Acts {
    let mut catalogue = CatalogueBuilder::with_door(door);
    crate::operations::register(&mut catalogue, desk);
    let threads = Builder::new_multi_thread();
    Acts::of(catalogue, threads, || MINT.caller())
}

impl PlantedHand {
    pub(crate) fn lines(&self) -> Vec<AskOf> {
        locked(&self.state).lines.clone()
    }

    pub(crate) fn acts(&self) -> usize {
        let is_act = |line: &&AskOf| matches!(line, AskOf::Act { .. });
        locked(&self.state).lines.iter().filter(is_act).count()
    }

    /// The answer to the last act that waits, by its number.
    pub(crate) fn tells(&self, told: ToldOf) {
        let mut state = locked(&self.state);
        let last = state.waiting.keys().max().copied().expect("an act waits");
        let waits = state.waiting.remove(&last).expect("it waits");
        waits.send(Heard::Told(told)).expect("somebody hears it");
    }

    /// The numbers of the first and the last act that wait.
    pub(crate) fn two_waiting(&self) -> (u64, u64) {
        let state = locked(&self.state);
        let all = state.waiting.keys().copied();
        let (first, last) = (all.clone().min(), all.max());
        first.zip(last).expect("two wait")
    }

    pub(crate) fn waits(&self) -> Option<u64> {
        locked(&self.state).waiting.keys().max().copied()
    }

    pub(crate) fn puts_in_front(&self, app: &InstalledApp, is: bool) {
        locked(&self.state).in_front.insert(app.copy.id.clone(), is);
    }
}
