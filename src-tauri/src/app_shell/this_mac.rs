//! What this Mac spends, read for the panel under the menu-bar item for as long as it stands open and
//! not a moment longer. Nothing of it is kept, and nothing is read once the person switched load off.

use std::convert::Infallible;
use std::path::{Path, PathBuf};
use std::pin::pin;
use std::sync::Arc;
use std::time::Duration;

use crate::work_status::LoadChoice;
use crate::work_status::build_output::{BuildOutput, DiskRoom};
use crate::work_status::overview::{self, Overview, overview};
use crate::work_status::running::{HeldLoad, LoadReader, Running, switch_load};
use actor_kit::Known;
use futures_util::future::select;
use machine_calls::home::home_folder;
use machine_calls::macos::sensors::{Fan, Sensors};
use objc2_foundation::{NSProcessInfo, NSProcessInfoThermalState};
use tauri::{AppHandle, Manager};
use tokio::sync::{Mutex, oneshot};
use tokio::time::sleep;

const EACH: Duration = Duration::from_secs(5);
/// Two readings make a rate, and it says something from about a second on.
const FIRST_RATE_AFTER: Duration = Duration::from_secs(1);
const READING_AT_MOST: Duration = Duration::from_secs(4);

#[derive(Debug, Clone, Default, PartialEq)]
pub(super) struct ThisMac {
    pub(super) load: Load,
    pub(super) disk: Option<DiskRoom>,
    /// `None` where this Mac tells nothing of it.
    pub(super) heat: Option<Heat>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub(super) enum Load {
    #[default]
    NotYet,
    Read(Overview),
    /// macOS did not tell it, or not twice in a row.
    Unread,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Heat {
    pub(super) hottest: Celsius,
    /// The one that turns fastest.
    pub(super) fan: Option<Fan>,
    pub(super) judged: Judged,
}

/// What macOS itself makes of the heat; no number of degrees says it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Judged {
    Normal,
    SlightlyHigh,
    /// macOS makes the Mac slower, or is about to.
    SlowsTheMac,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Celsius {
    NotYet,
    Told(i32),
    /// No sensor of this Mac tells one.
    Untold,
}

/// The sessions the panel lists as it opens.
pub(super) struct Listed {
    pub(super) repositories: Vec<PathBuf>,
    pub(super) processes: Vec<u32>,
}

/// One panel reads at a time: one that opens as the last one closes waits until that one's reading is
/// switched off, which would else end its own.
#[derive(Default)]
struct Turns(Arc<Mutex<()>>);

/// The reading ends when this is dropped.
pub(super) struct Watching {
    _ends: oneshot::Sender<Infallible>,
}

pub(crate) fn stands_by<R: tauri::Runtime>(app: &AppHandle<R>) {
    app.manage(Turns::default());
}

/// Begins the reading, and gives what is known at once: the disk, and how the fans turn, so that the row of
/// the heat has its place from the first moment. `None` where the person switched load off. `tells` hears each reading, and
/// `None` once load is switched off meanwhile.
pub(super) fn watches(
    app: &AppHandle,
    listed: Listed,
    tells: impl Fn(Option<ThisMac>) + Send + 'static,
) -> Option<(ThisMac, Watching)> {
    if !is_allowed(app) {
        return None;
    }
    let (sensors, build_output) = (Sensors::open(), BuildOutput::of(app));
    let home = home_folder();
    let now = ThisMac {
        disk: disk(&build_output, home.as_deref()),
        heat: heat(sensors.as_ref(), Celsius::NotYet),
        ..ThisMac::default()
    };
    let reader = Reader {
        build_output,
        home,
        listed,
        sensors,
        now: now.clone(),
        misses_one: false,
    };
    let (ends, ended) = oneshot::channel::<Infallible>();
    let turn = Arc::clone(&app.state::<Turns>().0);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let _turn = turn.lock_owned().await;
        switch_load(&app, LoadReader::MenuBarPanel, true).await;
        // Asked first, so that a panel closed while this one waited its turn reads nothing.
        select(ended, pin!(reads(&app, reader, tells))).await;
        switch_load(&app, LoadReader::MenuBarPanel, false).await;
    });
    Some((now, Watching { _ends: ends }))
}

fn is_allowed(app: &AppHandle) -> bool {
    let choice = app.try_state::<LoadChoice>();
    choice.is_some_and(|choice| choice.is_yes())
}

async fn reads(app: &AppHandle, mut reader: Reader, tells: impl Fn(Option<ThisMac>)) {
    let running = Running::of(app);
    let mut is_second = false;
    loop {
        // Asked each time: a page may have said no since, which switched the reading off.
        let load = if is_allowed(app) {
            running.load_for_panel(is_second, READING_AT_MOST).await
        } else {
            None
        };
        let Some(load) = load else {
            return tells(None);
        };
        let read = tauri::async_runtime::spawn_blocking(move || {
            reader.takes(match &load {
                Known::Yes(load) => Some(load),
                Known::AsOf(..) | Known::Unknown(_) => None,
            });
            reader
        });
        let Ok(read) = read.await else {
            log::error!("a reading of this Mac for the menu bar's panel broke off");
            let load = Load::Unread;
            return tells(Some(ThisMac {
                load,
                ..ThisMac::default()
            }));
        };
        reader = read;
        tells(Some(reader.now.clone()));
        let has_no_rate =
            matches!(&reader.now.load, Load::Read(overview) if overview.busy_cores.is_none());
        is_second = has_no_rate && !is_second;
        sleep(if is_second { FIRST_RATE_AFTER } else { EACH }).await;
    }
}

struct Reader {
    build_output: BuildOutput,
    home: Option<PathBuf>,
    listed: Listed,
    sensors: Option<Sensors>,
    now: ThisMac,
    /// The last reading of load did not come, and the one before still shows.
    misses_one: bool,
}

impl Reader {
    /// About 100 ms, most of it the sensors.
    fn takes(&mut self, load: Option<&HeldLoad>) {
        if let Some(load) = load {
            let known = overview::Known {
                repositories: &self.listed.repositories,
                home: self.home.as_deref(),
                session_pids: &self.listed.processes,
            };
            self.now.load = Load::Read(overview(load, known));
        } else if self.misses_one || self.now.load == Load::NotYet {
            self.now.load = Load::Unread;
        }
        self.misses_one = load.is_none();
        self.now.disk = disk(&self.build_output, self.home.as_deref());
        let hottest = self.sensors.as_mut().and_then(Sensors::hottest_celsius);
        let hottest = hottest.map_or(Celsius::Untold, |celsius| Celsius::Told(whole(celsius)));
        self.now.heat = heat(self.sensors.as_ref(), hottest);
    }
}

#[expect(
    clippy::cast_possible_truncation,
    reason = "a sensor's answer lies between 10 and 125"
)]
fn whole(celsius: f32) -> i32 {
    celsius.round() as i32
}

/// That of the home folder.
fn disk(build_output: &BuildOutput, home: Option<&Path>) -> Option<DiskRoom> {
    build_output.room_around(home?)
}

fn heat(sensors: Option<&Sensors>, hottest: Celsius) -> Option<Heat> {
    let judged = match NSProcessInfo::processInfo().thermalState() {
        NSProcessInfoThermalState::Serious | NSProcessInfoThermalState::Critical => {
            Judged::SlowsTheMac
        }
        NSProcessInfoThermalState::Fair => Judged::SlightlyHigh,
        _ => Judged::Normal,
    };
    let fans = sensors.map_or_default(Sensors::fans);
    let fan = fans.into_iter().max_by_key(|fan| fan.speed);
    let may_tell = match hottest {
        Celsius::NotYet => sensors.is_some(),
        Celsius::Told(_) => true,
        Celsius::Untold => false,
    };
    let is_told = fan.is_some() || judged == Judged::SlowsTheMac || may_tell;
    is_told.then_some(Heat {
        hottest,
        fan,
        judged,
    })
}
