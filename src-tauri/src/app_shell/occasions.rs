//! What Moru comes out with beside the sessions: this Mac runs short of something, a merge stands still, a
//! plan nears its end, or something Atlas did by itself is over. Looked for once a minute, on this Mac alone,
//! and not at all while his news is switched off.

mod judge;
mod merge_at_rest;

use std::path::PathBuf;
use std::time::{Duration, Instant, SystemTime};

use agent_programs::plan_use::Plan;
use atlas_contract::Moment;
use control_tower::Doing;
use machine_calls::home::home_folder;
use machine_calls::macos::sensors::{Fan, Sensors};
use machine_calls::processes::KernelProcesses;
use machine_calls::resources::{CpuTicks, Pressure, Resources as _};
use objc2_foundation::{NSProcessInfo, NSProcessInfoThermalState};
use tauri::{AppHandle, Manager};
use tokio::sync::oneshot;
use tokio::time::sleep;
use tower_watch::{Standing, Whereabouts};

use self::judge::{Judge, Merge, Readings};
use super::closed_window::{LastRun, comes_out, told_by_page};
use super::tray::{self, Cleared};
use super::{control_tower as tower, plan_use};
use crate::work_status::LoadChoice;
use crate::work_status::build_output::BuildOutput;

const EACH: Duration = Duration::from_mins(1);
const FULL_PERCENT: u64 = 90;
/// Of its top speed: from there on a fan is heard across a room.
const RACES_PERCENT: u32 = 85;

/// The most pressing first: of two he brings that one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum News {
    MemoryRunsOut,
    Overheats,
    FansRace,
    DiskRunsOut { free_gigabytes: u64 },
    MergeStopped { project: String, lives: Whereabouts },
    PlanRunsOut { whose: String, percent: u32 },
    RunFailed { name: String },
    ProcessorFull,
    ToCheck { name: String, count: u32 },
    ToRead { name: String, count: u32 },
    PlanStartsAnew { whose: String },
    UpdateInstalled { version: String },
    Cleared { gigabytes: u64 },
}

/// `is_in_front`: the person looks at Atlas, which shows these itself.
pub(crate) fn watch_from_now_on(app: &AppHandle, is_in_front: fn(&AppHandle) -> bool) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut judge = Judge::default();
        let mut ticks = None;
        loop {
            sleep(EACH).await;
            if !comes_out(&app).for_news {
                (judge, ticks) = (Judge::default(), None);
                continue;
            }
            let there = app.clone();
            let read = tauri::async_runtime::spawn_blocking(move || reads(&there, ticks));
            let Ok((readings, now)) = read.await else {
                log::error!("what Moru may come out with was not read");
                continue;
            };
            ticks = now;
            judge.follow(readings, Instant::now());
            if is_in_front(&app) {
                judge.is_seen_in_atlas();
            } else if let Some(news) = judge.next(Instant::now())
                && moru_told(&app, news.clone()).await
            {
                judge.was_told(&news, Instant::now());
            }
        }
    });
}

async fn moru_told(app: &AppHandle, news: News) -> bool {
    let (tells, told) = oneshot::channel();
    let asked = app.run_on_main_thread(move || {
        let _ = tells.send(tray::moru_brings(news));
    });
    asked.is_ok() && told.await.unwrap_or(false)
}

/// `before`: what the cores had done at the last reading.
fn reads(app: &AppHandle, before: Option<CpuTicks>) -> (Readings, Option<CpuTicks>) {
    let page = told_by_page(app);
    let standing = tower::standings(app).map(|standings| standings.borrow().clone());
    let mut readings = Readings {
        moment: now(),
        merges: standing.as_ref().map_or_default(merges),
        plans: plan_use::known(app),
        run: page.last_run,
        update: page.installed_update,
        cleared: tray::last_cleared(app),
        ..Readings::default()
    };
    let choice = app.try_state::<LoadChoice>();
    if !choice.is_some_and(|choice| choice.is_yes()) {
        return (readings, None);
    }
    readings.overheats = matches!(
        NSProcessInfo::processInfo().thermalState(),
        NSProcessInfoThermalState::Serious | NSProcessInfoThermalState::Critical
    );
    let fans = Sensors::open().map_or_default(|sensors| sensors.fans());
    let races = |fan: &Fan| fan.speed * 100 >= fan.top_speed * RACES_PERCENT;
    readings.fans_race = fans.iter().any(races);
    let room = home_folder().and_then(|home| BuildOutput::of(app).room_around(&home));
    readings.disk_runs_out = room
        .filter(|room| room.is_low)
        .map(|room| room.free.get() / 1_000_000_000);
    let Ok(computer) = KernelProcesses.computer() else {
        return (readings, None);
    };
    readings.memory_runs_out = matches!(
        computer.memory.pressure,
        Some(Pressure::Warning | Pressure::Critical)
    );
    let is_full = before.is_some_and(|before| busy_percent(before, computer.cpu) >= FULL_PERCENT);
    readings.processor_is_full = is_full && standing.is_some_and(|it| no_session_works(&it));
    (readings, Some(computer.cpu))
}

/// Each counter wraps.
fn busy_percent(before: CpuTicks, now: CpuTicks) -> u64 {
    let since = |before: u32, now: u32| u64::from(now.wrapping_sub(before));
    let busy = before.busy.into_iter().zip(now.busy);
    let busy: u64 = busy.map(|(before, now)| since(before, now)).sum();
    let all = busy + since(before.idle, now.idle);
    (busy * 100).checked_div(all).unwrap_or(0)
}

/// Not where nobody knows what they do.
fn no_session_works(standing: &Standing) -> bool {
    let mut rows = standing.answer.projects.iter().flat_map(|it| &it.rows);
    standing.sessions.is_some() && !rows.any(|row| row.doing == Doing::Works)
}

/// The merges that stand still where a session is that does not work.
fn merges(standing: &Standing) -> Vec<Merge> {
    let sessions = standing.sessions.iter().flatten();
    let mut folders: Vec<&PathBuf> = sessions.clone().map(|(folder, _)| folder).collect();
    folders.sort();
    folders.dedup();
    let works = |of: &PathBuf| {
        let mut there = sessions.clone().filter(|(folder, _)| folder == of);
        there.any(|(_, doing)| *doing == Doing::Works)
    };
    let still = folders.into_iter().filter(|folder| !works(folder));
    let stopped = still.filter(|folder| merge_at_rest::is_in(folder));
    let named = stopped.filter_map(|folder| {
        let project = standing.projects.repository_holding(folder)?;
        let mut projects = standing.answer.projects.iter();
        let rows = &projects.find(|one| one.key == project.key)?.rows;
        let place = folder.file_name().map(|name| name.to_string_lossy());
        let there = rows
            .iter()
            .filter(|row| Some(row.place.as_str()) == place.as_deref());
        let lives = there
            .chain(rows)
            .find_map(|row| standing.whereabouts(row))?;
        Some(Merge {
            folder: folder.clone(),
            project: project.name.clone(),
            lives,
        })
    });
    named.collect()
}

fn now() -> Option<Moment> {
    Moment::at_epoch_ms(confined_files::epoch_milliseconds(SystemTime::now()))
}
