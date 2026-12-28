use std::convert::Infallible;
use std::path::Path;
use std::pin::pin;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime};

use atlas_contract::Moment;
use confined_files::{KeptChoice, ReadChoice};
use futures_util::future::select;
use tauri::{AppHandle, Manager};
use tokio::sync::oneshot;
use tokio::time::sleep;

const EACH: Duration = Duration::from_secs(10);
const DAY_MIN: i64 = 24 * 60;

/// What one account of an agent has used of its plan.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Plan {
    /// As a person calls it in a line.
    pub(crate) agent: &'static str,
    /// The name the person gave the account, where the agent has more than its own.
    pub(crate) account: Option<String>,
    /// `None` before the agent told any figure.
    pub(crate) used: Option<Used>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Used {
    pub(crate) windows: Vec<PlanWindow>,
    pub(crate) read_at: Moment,
}

/// One limit of a plan.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct PlanWindow {
    pub(crate) percent: u32,
    pub(crate) lasts: Lasts,
    pub(crate) resets_at: Option<Moment>,
}

/// By this a person tells the limits of a plan apart.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Lasts {
    Hours(i64),
    Week,
    Days(i64),
    /// The agent did not say.
    Untold,
}

impl Lasts {
    pub(crate) fn of_minutes(minutes: Option<i64>) -> Self {
        let Some(minutes) = minutes.filter(|minutes| *minutes > 0) else {
            return Self::Untold;
        };
        // A maker may tell a minute more or less than it means.
        let days = (minutes + DAY_MIN / 2) / DAY_MIN;
        let is_whole_days = (minutes - days * DAY_MIN).abs() < 30;
        match days {
            7 if is_whole_days => Self::Week,
            2.. if is_whole_days => Self::Days(days),
            _ => Self::Hours(((minutes + 30) / 60).max(1)),
        }
    }
}

type Knows = dyn Fn() -> Vec<Plan> + Send + Sync;
type Asks = dyn Fn() + Send + Sync;

/// Who knows what the agents told, which the app names.
#[derive(Clone)]
pub(crate) struct Plans {
    /// What is known by now. It waits for no agent, and looks at files.
    pub(crate) known: Arc<Knows>,
    /// Asks the agents that answer when they are asked, unless one did lately, and waits for them.
    pub(crate) asks: Arc<Asks>,
}

struct Choice(KeptChoice);

/// What was read last, for a panel that opens and may not wait for a disk.
#[derive(Default)]
struct Last(Mutex<Vec<Plan>>);

/// The reading ends when this is dropped.
pub(crate) struct Watching {
    _ends: oneshot::Sender<Infallible>,
}

pub(crate) fn stands_by(app: &AppHandle, app_data: &Path, plans: Plans) {
    app.manage(Choice(KeptChoice::inside(app_data, ReadChoice::PlanUse)));
    app.manage(Last::default());
    app.manage(plans.clone());
    if is_allowed(app) {
        let app = app.clone();
        tauri::async_runtime::spawn(async move { read(&app, move || (plans.known)()).await });
    }
}

pub(super) fn keeps(app: &AppHandle, is_on: bool) {
    if let Some(choice) = app.try_state::<Choice>() {
        choice.0.follow(|| is_on);
    }
}

/// Not where no page ever said it either: then nothing is asked before one does.
fn is_allowed(app: &AppHandle) -> bool {
    let choice = app.try_state::<Choice>();
    choice.is_some_and(|choice| choice.0.kept() == Some(true))
}

/// Gives what is known at once. `tells` hears it again as the agents answer, and `None` once the person
/// switched it off meanwhile. `None` where it is off already.
pub(crate) fn watches(
    app: &AppHandle,
    tells: impl Fn(Option<Vec<Plan>>) + Send + 'static,
) -> Option<(Vec<Plan>, Watching)> {
    let plans = app.try_state::<Plans>().filter(|_| is_allowed(app))?;
    let plans = plans.inner().clone();
    let now = still_running(last(app).clone(), now());
    let (ends, ended) = oneshot::channel::<Infallible>();
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        select(ended, pin!(reads(&app, plans, tells))).await;
    });
    Some((now, Watching { _ends: ends }))
}

async fn reads(app: &AppHandle, plans: Plans, tells: impl Fn(Option<Vec<Plan>>)) {
    loop {
        // Asked each time: a page may have said no since.
        if !is_allowed(app) {
            return tells(None);
        }
        let known = Arc::clone(&plans.known);
        let Some(now) = read(app, move || known()).await else {
            return;
        };
        tells(Some(now));
        let asked = plans.clone();
        let asks = move || {
            (asked.asks)();
            (asked.known)()
        };
        let Some(now) = read(app, asks).await else {
            return;
        };
        tells(Some(now));
        sleep(EACH).await;
    }
}

async fn read(
    app: &AppHandle,
    how: impl FnOnce() -> Vec<Plan> + Send + 'static,
) -> Option<Vec<Plan>> {
    match tauri::async_runtime::spawn_blocking(how).await {
        Ok(plans) => {
            let plans = still_running(plans, now());
            last(app).clone_from(&plans);
            Some(plans)
        }
        Err(error) => {
            log::error!("the use of the plans was not read: {error}");
            None
        }
    }
}

fn last(app: &AppHandle) -> MutexGuard<'_, Vec<Plan>> {
    let last = app.state::<Last>().inner();
    last.0.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Without the limits that began anew since: the figure is of the one before.
fn still_running(mut plans: Vec<Plan>, now: Moment) -> Vec<Plan> {
    let runs = |window: &PlanWindow| window.resets_at.is_none_or(|at| at > now);
    plans.retain_mut(|plan| {
        plan.used.as_mut().is_none_or(|used| {
            used.windows.retain(runs);
            !used.windows.is_empty()
        })
    });
    plans
}

fn now() -> Moment {
    let now = confined_files::epoch_milliseconds(SystemTime::now());
    Moment::at_epoch_ms(now).expect("the clock is between the years 0 and 9999")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_limit_is_called_by_how_long_it_lasts() {
        for (minutes, lasts) in [
            (Some(300), Lasts::Hours(5)),
            (Some(299), Lasts::Hours(5)),
            (Some(10_079), Lasts::Week),
            (Some(2_160), Lasts::Hours(36)),
            (Some(1_440), Lasts::Hours(24)),
            (Some(10_080), Lasts::Week),
            (Some(43_200), Lasts::Days(30)),
            (Some(0), Lasts::Untold),
            (None, Lasts::Untold),
        ] {
            assert_eq!(Lasts::of_minutes(minutes), lasts, "{minutes:?}");
        }
    }

    #[test]
    fn a_limit_that_began_anew_is_not_shown_as_it_was_before() {
        let at = |hours: i64| Moment::at_epoch_ms(hours * 3_600_000).expect("a moment");
        let window = |hours| PlanWindow {
            percent: 90,
            lasts: Lasts::Hours(5),
            resets_at: Some(at(hours)),
        };
        let plan = Plan {
            agent: "Codex",
            account: None,
            used: Some(Used {
                windows: vec![window(5), window(9)],
                read_at: at(1),
            }),
        };
        let left = |hours| {
            let plans = still_running(vec![plan.clone()], at(hours));
            plans
                .first()
                .map(|plan| plan.used.as_ref().map_or(0, |used| used.windows.len()))
        };
        assert_eq!([left(4), left(5), left(9)], [Some(2), Some(1), None]);
    }
}
