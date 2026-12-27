//! What the small window on the screen says of the hand, whatever Atlas itself shows: whether agents may use
//! this Mac's apps, and what they do in one now. The app shell draws it.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use act_door::Door;
use atlas_contract::Budget;
use hand_rules::ending as rules;
use tokio::sync::watch;

use crate::Desk;
use crate::at_work::Work;
use crate::board::Board;
use crate::marks::Mark;
use crate::operations::{HandPermissionAsk, HandPermissionAskInput, HandStateItem};
use crate::operations::{HandTurnOff, HandTurnOffInput, HandTurnOn, HandTurnOnInput};
use crate::run::Run;
use crate::state::{ActKind, HandControl, HandPermission, HandStep, HandWaits, StepBecame};

/// An app as the window names it, and where its icon is read.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct App {
    pub name: String,
    /// `None` once it is neither picked nor worked in any more.
    pub place: Option<PathBuf>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Act {
    Open,
    Press,
    Write,
    Set,
    Menu,
    Key,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Step {
    pub act: Act,
    /// What was written, else the part, the key or the app that was opened.
    pub on: String,
}

/// The last thing an agent did in an app, as far as it is known.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Did {
    /// It has only looked.
    Nothing,
    Step(Step),
    /// The helper has it, and has not answered.
    UnderWay(Step),
    /// It went out, and nobody can say what became of it.
    CannotTell,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Waits {
    Answer,
    Permission,
}

/// In the order in which one comes before another: off, what is stopping, what works, then what waits.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Shows {
    Off {
        /// As the switch says it: `None` until the disk has answered.
        is_kept: Option<bool>,
        /// What acted last as it was turned off.
        stopped: Option<(App, Did)>,
        /// The person turned it on, and it did not go on.
        did_not_turn_on: bool,
    },
    AtRest,
    /// An agent works in `app`, and in `others` beside it.
    Works {
        app: App,
        others: Vec<App>,
        did: Did,
        last_act_ms: i64,
        /// Beside it something else waits for the person.
        waits: Option<Waits>,
    },
    /// An act of an agent that may do no more is still with the helper in `app`.
    Stops {
        app: App,
    },
    /// Everything that is under way waits, since the person is in the app themselves.
    WaitsForFront {
        app: App,
    },
    /// An agent wants to use an app the person has not answered for.
    Asks {
        app: App,
        conversation: String,
    },
    /// An agent waits for it, or macOS took it away with none at work.
    NeedsPermission {
        is_waited_for: bool,
    },
}

impl Shows {
    #[must_use]
    pub const fn is_off(&self) -> bool {
        matches!(self, Self::Off { .. })
    }
}

/// As the board keeps it.
pub(crate) struct Control {
    /// `None` while it is not on the screen.
    told: watch::Sender<Option<Shows>>,
    is_set: HandControl,
    was_app_picked: bool,
    did_not_turn_on: bool,
}

impl Control {
    /// As it was left. Where nobody can tell, the person sees it: it is their way to turn the hand off.
    pub(crate) fn as_left(folder: Option<&Path>) -> Self {
        let stands = |mark: Mark| folder.and_then(|folder| mark.stands_in(folder).ok());
        Self {
            told: watch::Sender::new(None),
            is_set: HandControl {
                is_shown: !stands(Mark::ControlHidden).unwrap_or(false),
                has_keys: false,
            },
            was_app_picked: stands(Mark::AppPicked).unwrap_or(false),
            did_not_turn_on: false,
        }
    }

    pub(crate) const fn told(&self) -> HandControl {
        self.is_set
    }
}

impl From<ActKind> for Act {
    fn from(act: ActKind) -> Self {
        match act {
            ActKind::Open => Self::Open,
            ActKind::Press => Self::Press,
            ActKind::Write => Self::Write,
            ActKind::Set => Self::Set,
            ActKind::Menu => Self::Menu,
            ActKind::Key => Self::Key,
        }
    }
}

/// One that is on its way as the hand is turned off may have gone out or not.
fn did_last(mut steps: impl DoubleEndedIterator<Item = HandStep>, is_over: bool) -> Did {
    let Some(step) = steps.next_back() else {
        return Did::Nothing;
    };
    let is_out = step.became == StepBecame::Sent;
    if step.became == StepBecame::Unknown || is_out && is_over {
        return Did::CannotTell;
    }
    let act = match (step.act, &step.text) {
        // The text of a field that hides it is not told.
        (ActKind::Write, None) => Act::Set,
        (act, _) => act.into(),
    };
    let on = step.text.filter(|_| act == Act::Write).unwrap_or(step.part);
    let step = Step { act, on };
    if is_out {
        Did::UnderWay(step)
    } else {
        Did::Step(step)
    }
}

fn steps_of(work: &Work) -> impl DoubleEndedIterator<Item = HandStep> {
    let steps: &[rules::HandStep] = work.run.as_ref().map_or(&[], |run| &run.steps);
    steps.iter().cloned().map(HandStep::from)
}

fn app_of(work: &Work) -> App {
    App {
        name: work.app.name.clone(),
        place: Some(work.app.copy.path.clone()),
    }
}

fn works_of(going: &[&Work], waits: Option<Waits>) -> Option<Shows> {
    let at_work = |work: &&&Work| work.is_turn_open && work.waits == HandWaits::Nothing;
    let mut works: Vec<&Work> = going.iter().filter(at_work).copied().collect();
    works.sort_by_key(|work| std::cmp::Reverse(work.last_act_ms));
    let (first, rest) = works.split_first()?;
    let app = app_of(first);
    let mut others = Vec::new();
    for other in rest.iter().map(|work| app_of(work)) {
        if other != app && !others.contains(&other) {
            others.push(other);
        }
    }
    Some(Shows::Works {
        app,
        others,
        did: did_last(steps_of(first), false),
        last_act_ms: first.last_act_ms,
        waits,
    })
}

impl Board {
    /// Tells the control what it shows from now on, if that is something else.
    pub(crate) fn tell_control(&self) {
        let now = self.is_control_there().then(|| self.shows());
        self.control.told.send_if_modified(|before| {
            let is_new = *before != now;
            *before = now;
            is_new
        });
    }

    /// Since the first app was picked. An agent that is let into one for a single conversation is reason
    /// enough too.
    fn is_control_there(&self) -> bool {
        let control = &self.control;
        let has_use = control.was_app_picked
            || !self.picks.all().is_empty()
            || self.works.all().next().is_some()
            || self.asks.first().is_some();
        has_use && control.is_set.is_shown
    }

    fn shows(&self) -> Shows {
        if !self.switch.is_on() {
            return self.shows_off();
        }
        // A stop, or the end of a turn, does not call back what the helper has begun.
        let is_out = |work: &&Work| {
            let is_over = work.is_stopped || !work.is_turn_open;
            is_over && (work.sent.is_some() || work.run.as_ref().is_some_and(Run::is_out))
        };
        if let Some(work) = self.works.all().find(is_out) {
            return Shows::Stops { app: app_of(work) };
        }
        let going: Vec<&Work> = self.works.all().filter(|work| !work.is_stopped).collect();
        let ask = self.asks.first();
        let waits_for_macos =
            |work: &&Work| matches!(work.waits, HandWaits::Permission | HandWaits::AppPermission);
        let is_waited_for = going.iter().any(waits_for_macos);
        let needs_permission = is_waited_for || self.permission_at_all() == HandPermission::Off;
        let waits = if ask.is_some() {
            Some(Waits::Answer)
        } else {
            needs_permission.then_some(Waits::Permission)
        };
        if let Some(works) = works_of(&going, waits) {
            return works;
        }
        if let Some(ask) = ask {
            return Shows::Asks {
                app: App {
                    name: ask.name.clone(),
                    place: Some(ask.app.path.clone()),
                },
                conversation: ask.of.id.to_string(),
            };
        }
        if needs_permission {
            return Shows::NeedsPermission { is_waited_for };
        }
        let held = going.iter().find(|work| work.waits == HandWaits::Front);
        held.map_or(Shows::AtRest, |work| Shows::WaitsForFront {
            app: app_of(work),
        })
    }

    fn shows_off(&self) -> Shows {
        let switch = self.switch.told();
        let stopped = switch.stopped.map(|stopped| {
            let of_it = |work: &&Work| {
                let told = work.told();
                told.conversation == stopped.conversation && told.app.id == stopped.app.id
            };
            let work = self.works.all().find(of_it);
            let mut records = self.records.all().iter().rev();
            let record = records.find(|record| {
                record.conversation == stopped.conversation && record.app.id == stopped.app.id
            });
            let did = match (work, record) {
                (Some(work), _) => did_last(steps_of(work), true),
                (None, Some(record)) => did_last(record.steps.iter().cloned(), true),
                (None, None) => Did::CannotTell,
            };
            let picked = self.picks.find(stopped.app.id.as_str());
            let place = work
                .map(|work| &work.app.copy)
                .or_else(|| picked.map(|one| &one.app));
            let app = App {
                name: stopped.app.name,
                place: place.map(|copy| copy.path.clone()),
            };
            (app, did)
        });
        Shows::Off {
            is_kept: switch.is_kept,
            stopped,
            did_not_turn_on: self.control.did_not_turn_on,
        }
    }

    /// What was said of an earlier press holds no more.
    pub(crate) const fn is_turned(&mut self) {
        self.control.did_not_turn_on = false;
    }

    fn shows_the_control(&mut self, is_shown: bool) {
        self.control.is_set.is_shown = is_shown;
        self.tell_how_it_is_set();
    }

    fn tell_how_it_is_set(&self) {
        self.tell(HandStateItem::ControlSet {
            control: self.control.told(),
        });
    }
}

/// The act reads nothing that takes long.
const OFFERED_WITHIN: Duration = Duration::from_secs(5);

impl Desk {
    /// What the control on the screen shows from now on; `None` while it is not there.
    pub fn controls(&self) -> watch::Receiver<Option<Shows>> {
        let board = self.board();
        board.tell_control();
        board.control.told.subscribe()
    }

    /// Whether the keys work, so that the page promises none that do not.
    pub fn control_has_keys(&self, has_keys: bool) {
        let mut board = self.board();
        if board.control.is_set.has_keys != has_keys {
            board.control.is_set.has_keys = has_keys;
            board.tell_how_it_is_set();
        }
    }

    /// The person pressed Off beside the page. It comes back at once; what runs is stopped before the disk is
    /// asked for the line of the act (`STOPS_FIRST`).
    pub fn person_turns_off(&self, door: &Door) {
        let door = door.clone();
        self.later(move |desk| {
            let budget = Budget::of(OFFERED_WITHIN);
            let input = HandTurnOffInput {};
            let made = door.by_person::<HandTurnOff, Self>(&Arc::new(desk.clone()), input, &budget);
            if let Err(why) = made {
                log::warn!("the hand is turned off without its act: {why:?}");
                desk.turns_off();
            }
        });
    }

    pub fn person_turns_on(&self, door: &Door) {
        let door = door.clone();
        let before = self.board().switch.turned();
        self.later(move |desk| {
            let budget = Budget::of(OFFERED_WITHIN);
            let input = HandTurnOnInput {};
            let made = door.by_person::<HandTurnOn, Self>(&Arc::new(desk.clone()), input, &budget);
            if let Err(why) = made {
                log::warn!("the hand was not turned on: {why:?}");
            }
            let mut board = desk.board();
            // It was not turned at all since: neither on by this press nor off again by a later one.
            board.control.did_not_turn_on =
                !board.switch.is_on() && board.switch.turned() == before;
            board.tell_control();
        });
    }

    pub fn person_asks_for_permission(&self, door: &Door) {
        let door = door.clone();
        self.later(move |desk| {
            let budget = Budget::of(OFFERED_WITHIN);
            let input = HandPermissionAskInput {};
            let desk = Arc::new(desk.clone());
            let made = door.by_person::<HandPermissionAsk, Self>(&desk, input, &budget);
            if let Err(why) = made {
                log::warn!("macOS was not asked for its permission: {why:?}");
            }
        });
    }

    /// It never changes whether the hand is on.
    pub(crate) fn sets_the_control(&self, is_shown: bool) -> std::io::Result<()> {
        let folder = self.parts().records.as_deref();
        if is_shown {
            Mark::ControlHidden.is_taken(folder)?;
        } else {
            Mark::ControlHidden.is_put(folder)?;
        }
        self.board().shows_the_control(is_shown);
        Ok(())
    }

    /// So that the control is there from the start the next time, though no pick is read by then.
    pub(crate) fn keeps_that_an_app_was_picked(&self) {
        let is_first = {
            let mut board = self.board();
            let is_first = !board.control.was_app_picked && !board.picks.all().is_empty();
            board.control.was_app_picked |= is_first;
            is_first
        };
        if is_first && let Err(error) = Mark::AppPicked.is_put(self.parts().records.as_deref()) {
            log::warn!("that an app was picked is not kept: {error}");
        }
    }
}

#[cfg(test)]
#[path = "control_tests.rs"]
mod tests;
