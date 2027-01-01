//! The Mac does not sleep by itself while an agent works, where the person switched that on and the Mac is
//! on power. What Atlas cannot tell counts as rest: a mistake the other way keeps a Mac awake all night.
//! macOS drops each hold by itself after [`HOLDS_FOR`], so one that Atlas forgot is over soon.

use std::collections::BTreeMap;
use std::ffi::CStr;
use std::sync::Arc;
use std::time::{Duration, Instant};

use control_tower::{Doing, Kind, Standing as RowStanding};
use machine_calls::macos::awake::{Awake, is_on_power};
use tauri::{AppHandle, Manager, Runtime};
use tokio::sync::Notify;
use tokio::time::timeout;
use tower_watch::Standing;

use super::closed_window::keeps_awake;
use super::control_tower as tower;

/// One turn's end is often the next one's start, and macOS waits for a minute at least before it sleeps.
const LOOKS_EACH: Duration = Duration::from_secs(30);
const HOLDS_FOR: Duration = Duration::from_mins(10);
const RENEWED_AFTER: Duration = Duration::from_mins(5);
/// A turn that is said to run for longer is taken for one that hangs.
const LONGEST_TURN: Duration = Duration::from_hours(12);
const NAME: &CStr = c"Ontology Atlas: an agent is working";

/// The turns that the agents in Atlas's own terminals work on now, each by a name of its own.
pub(crate) type TurnsAtWork = fn(&AppHandle) -> Vec<String>;

struct LooksAgain(Arc<Notify>);

/// The person may have switched it.
pub(super) fn looks_again<R: Runtime>(app: &AppHandle<R>) {
    if let Some(looks) = app.try_state::<LooksAgain>() {
        looks.0.notify_one();
    }
}

pub(crate) fn watch_from_now_on(app: &AppHandle, turns_at_work: TurnsAtWork) {
    let looks = Arc::new(Notify::new());
    app.manage(LooksAgain(Arc::clone(&looks)));
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut at_work = AtWork::default();
        let mut hold = Hold::default();
        loop {
            let now = Instant::now();
            let is_held = keeps_awake(&app) && is_on_power() && {
                let sessions = tower::standings(&app);
                let sessions = sessions.map(|all| sessions_at_work(&all.borrow()));
                let turns = turns_at_work(&app).into_iter();
                at_work.follow(sessions.unwrap_or_default().into_iter().chain(turns), now)
            };
            hold.keep(is_held, now, || Awake::for_at_most(HOLDS_FOR, NAME));
            let _ = timeout(LOOKS_EACH, looks.notified()).await;
        }
    });
}

fn sessions_at_work(standing: &Standing) -> Vec<String> {
    let rows = standing.answer.projects.iter().flat_map(|one| &one.rows);
    let at_work = rows.filter(|row| {
        row.kind == Kind::Session && row.doing == Doing::Works && row.standing == RowStanding::Now
    });
    at_work
        .map(|row| format!("session {}", row.agent))
        .collect()
}

/// Since when each is seen to work.
#[derive(Debug, Default)]
struct AtWork(BTreeMap<String, Instant>);

impl AtWork {
    fn follow(&mut self, working: impl Iterator<Item = String>, now: Instant) -> bool {
        let before = std::mem::take(&mut self.0);
        let since = |one: String| {
            let since = before.get(&one).copied().unwrap_or(now);
            (one, since)
        };
        self.0 = working.map(since).collect();
        let mut all = self.0.values();
        all.any(|since| now.saturating_duration_since(*since) < LONGEST_TURN)
    }
}

/// What macOS gave, and when.
#[derive(Debug)]
struct Hold<T>(Option<(T, Instant)>);

impl<T> Default for Hold<T> {
    fn default() -> Self {
        Self(None)
    }
}

impl<T> Hold<T> {
    /// The one before is let go only once the new one stands.
    fn keep(&mut self, is_held: bool, now: Instant, take: impl FnOnce() -> Option<T>) {
        if !is_held {
            self.0 = None;
            return;
        }
        let is_fresh =
            |(_, taken): &(T, Instant)| now.saturating_duration_since(*taken) < RENEWED_AFTER;
        if self.0.as_ref().is_some_and(is_fresh) {
            return;
        }
        match take() {
            Some(new) => self.0 = Some((new, now)),
            None => log::warn!("keeps awake: macOS did not take the hold"),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;
    use std::rc::Rc;

    use super::*;

    /// Counts the holds that stand.
    struct Counted(Rc<Cell<u32>>);

    impl Drop for Counted {
        fn drop(&mut self) {
            self.0.set(self.0.get() - 1);
        }
    }

    #[test]
    fn a_hold_is_renewed_before_its_time_is_over_and_gone_once_nobody_works() {
        let (stand, taken) = (Rc::new(Cell::new(0)), Cell::new(0));
        let start = Instant::now();
        let mut hold = Hold::default();
        let mut look = |minute: u64, is_held: bool| {
            hold.keep(is_held, start + Duration::from_mins(minute), || {
                stand.set(stand.get() + 1);
                taken.set(taken.get() + 1);
                Some(Counted(Rc::clone(&stand)))
            });
            (stand.get(), taken.get())
        };
        assert_eq!(look(0, false), (0, 0));
        assert_eq!(look(1, true), (1, 1));
        assert_eq!(look(4, true), (1, 1));
        assert_eq!(look(6, true), (1, 2));
        assert_eq!(look(7, false), (0, 2));
        assert!(RENEWED_AFTER + LOOKS_EACH < HOLDS_FOR);
    }

    #[test]
    fn a_turn_that_hangs_keeps_no_mac_awake_and_a_new_one_does() {
        let start = Instant::now();
        let mut at_work = AtWork::default();
        let mut follow = |hour: u64, working: &[&str]| {
            let working = working.iter().map(|one| (*one).to_owned());
            at_work.follow(working, start + Duration::from_hours(hour))
        };
        assert!(!follow(0, &[]));
        assert!(follow(0, &["1"]));
        assert!(follow(11, &["1"]));
        assert!(!follow(12, &["1"]));
        assert!(follow(13, &["1", "2"]));
        assert!(!follow(14, &[]));
        assert!(follow(15, &["1"]), "it rested in between");
    }
}
