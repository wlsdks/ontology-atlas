use std::convert::Infallible;
use std::path::Path;
use std::pin::pin;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime};

use agent_programs::plan_use::{CODEX, Plan, PlanWindow, Plans, Used};
use atlas_contract::Moment;
use confined_files::{KeptChoice, ReadChoice};
use futures_util::future::select;
use tauri::{AppHandle, Manager, Runtime};
use tokio::sync::oneshot;
use tokio::time::sleep;

const EACH: Duration = Duration::from_secs(10);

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
fn is_allowed(app: &AppHandle<impl Runtime>) -> bool {
    let choice = app.try_state::<Choice>();
    choice.is_some_and(|choice| choice.0.kept() == Some(true))
}

/// What the agents told by now, asked of none of them. Nothing once the person switched it off.
pub(crate) fn known(app: &AppHandle) -> Vec<Plan> {
    let plans = app.try_state::<Plans>().filter(|_| is_allowed(app));
    plans.map_or_default(|plans| still_running((plans.known)(), now()))
}

pub(super) fn codex_told(app: &AppHandle<impl Runtime>, asks: bool) -> Option<Used> {
    let plans = app.try_state::<Plans>().filter(|_| is_allowed(app))?;
    if asks {
        (plans.asks)();
    }
    let plans = still_running((plans.known)(), now());
    let codex = plans.into_iter().find(|plan| plan.agent == CODEX)?;
    // It may have been switched off while it was asked.
    codex.used.filter(|_| is_allowed(app))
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
    use agent_programs::plan_use::Lasts;

    use super::*;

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
