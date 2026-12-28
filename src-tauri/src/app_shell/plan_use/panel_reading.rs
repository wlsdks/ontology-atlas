use std::convert::Infallible;
use std::path::Path;
use std::pin::pin;
use std::sync::Arc;
use std::time::Duration;

use atlas_contract::Moment;
use confined_files::{KeptChoice, ReadChoice};
use futures_util::future::select;
use tauri::{AppHandle, Manager};
use tokio::sync::oneshot;
use tokio::time::sleep;

const EACH: Duration = Duration::from_secs(10);
const DAY_MIN: i64 = 24 * 60;
const WEEK_MIN: i64 = 7 * DAY_MIN;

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
        match minutes {
            Some(WEEK_MIN) => Self::Week,
            Some(minutes) if minutes > DAY_MIN && minutes % DAY_MIN == 0 => {
                Self::Days(minutes / DAY_MIN)
            }
            Some(minutes) if minutes >= 60 => Self::Hours(minutes / 60),
            Some(_) | None => Self::Untold,
        }
    }
}

type Knows = dyn Fn() -> Vec<Plan> + Send + Sync;
type Asks = dyn Fn() + Send + Sync;

/// Who knows what the agents told, which the app names.
#[derive(Clone)]
pub(crate) struct Plans {
    /// What is known by now. It waits for nobody.
    pub(crate) known: Arc<Knows>,
    /// Asks the agents that answer when they are asked, unless one did lately, and waits for them.
    pub(crate) asks: Arc<Asks>,
}

struct Choice(KeptChoice);

/// The reading ends when this is dropped.
pub(crate) struct Watching {
    _ends: oneshot::Sender<Infallible>,
}

pub(crate) fn stands_by(app: &AppHandle, app_data: &Path, plans: Plans) {
    app.manage(Choice(KeptChoice::inside(app_data, ReadChoice::PlanUse)));
    app.manage(plans);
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
    let now = (plans.known)();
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
        let asked = plans.clone();
        let read = tauri::async_runtime::spawn_blocking(move || {
            (asked.asks)();
            (asked.known)()
        });
        match read.await {
            Ok(plans) => tells(Some(plans)),
            Err(error) => return log::error!("the use of the plans was not read: {error}"),
        }
        sleep(EACH).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_limit_is_called_by_how_long_it_lasts() {
        for (minutes, lasts) in [
            (Some(300), Lasts::Hours(5)),
            (Some(1_440), Lasts::Hours(24)),
            (Some(10_080), Lasts::Week),
            (Some(43_200), Lasts::Days(30)),
            (Some(0), Lasts::Untold),
            (None, Lasts::Untold),
        ] {
            assert_eq!(Lasts::of_minutes(minutes), lasts, "{minutes:?}");
        }
    }
}
