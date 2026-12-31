//! Keeps the control tower's answer true while Atlas runs, and hands each new one to the menu bar.
//! `tower-watch` decides when to look; here it gets what it reads.

mod long_waits;
mod long_work;
mod waits_here;
mod who_asks;

use std::path::{Path, PathBuf};
use std::pin::pin;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Instant, SystemTime};

use atlas_contract::Moment;
use futures_util::StreamExt as _;
use futures_util::future::{Either, select};
use futures_util::stream;
use tauri::{AppHandle, Manager, State, Wry};
use tauri_plugin_notification::Notification;
use tokio::sync::{Notify, oneshot, watch};
use tokio::time::timeout_at;
use tower_watch::{NotAsked, Standing, Surroundings, ToldHome, TowerWatch};

use self::long_waits::LongWaits;
pub(super) use self::long_work::Ended;
use self::long_work::LongWork;
pub(crate) use self::waits_here::WaitsHere;
use self::waits_here::waits_here;
pub(super) use self::who_asks::Asking;
use self::who_asks::WhoAsks;
use super::asks_of_tasks::{AsksOfTasks, Request};
use super::closed_window::{comes_out, leaves, tells_of_waits, tells_of_work_over};
use super::tray::{self, Appearance, Notice};

/// Has the item and its panel drawn anew.
struct DrawsAgain(Arc<Notify>);

/// Terminals whose agent got its answer in the panel, for the watch to take.
#[derive(Default)]
struct Answered(Mutex<Vec<String>>);

impl Answered {
    fn held(&self) -> MutexGuard<'_, Vec<String>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// The agent of that terminal waits for the person no more, whatever an older list says of it.
pub(super) fn was_answered(app: &AppHandle, terminal: String) {
    app.state::<Answered>().held().push(terminal);
    draws_again(app);
}

pub(super) fn asks(app: &AppHandle) -> State<'_, AsksOfTasks> {
    app.state::<AsksOfTasks>()
}

pub(super) fn draws_again(app: &AppHandle) {
    if let Some(draws) = app.try_state::<DrawsAgain>() {
        draws.0.notify_one();
    }
}

/// `None` in a run that has no menu bar item.
pub(super) fn standings(app: &AppHandle) -> Option<watch::Receiver<Standing>> {
    let watch = app.try_state::<Arc<TowerWatch>>()?;
    Some(watch.standings())
}

pub(super) fn looks_again(app: &AppHandle) {
    if let Some(watch) = app.try_state::<Arc<TowerWatch>>() {
        watch.look_again(Instant::now());
    }
}

/// As the person pressed for it.
pub(super) fn looks_now(app: &AppHandle) {
    if let Some(watch) = app.try_state::<Arc<TowerWatch>>() {
        watch.look_now(Instant::now());
    }
}

/// Whether the last look read every list that says what each session does.
pub(super) fn knows_sessions(app: &AppHandle) -> bool {
    standings(app).is_some_and(|standings| standings.borrow().sessions.is_some())
}

pub(super) fn last_look_began(app: &AppHandle) -> Option<Instant> {
    app.try_state::<Arc<TowerWatch>>()?.last_look_began()
}

/// What the root hands over, so that this module names none of the others.
pub(crate) struct Sources {
    /// The settings folders of Claude Code whose sessions count.
    pub(crate) settings: fn() -> Vec<PathBuf>,
    /// Why their lists may not be asked for. Never waits.
    pub(crate) may_ask: fn() -> Result<(), NotAsked>,
    /// Asks for their lists, run in this working folder, unless the person has that off.
    pub(crate) lists: fn(&Path) -> Result<Vec<ToldHome>, NotAsked>,
    /// The folders the person chose.
    pub(crate) chosen: fn() -> Vec<PathBuf>,
    /// The worktrees of the repository a folder is the top of.
    pub(crate) worktrees_of: fn(&Path) -> Vec<PathBuf>,
    /// Has something called after the person switched the read of the lists on or off.
    pub(crate) when_switched: fn(Box<dyn Fn() + Send + Sync>),
    /// Has something called after another folder was opened there, or closed.
    pub(crate) when_opened: fn(&AppHandle, Box<dyn Fn() + Send + Sync>),
    /// Whether the person looks at Atlas, where a notice would tell them nothing.
    pub(crate) is_in_front: fn(&AppHandle) -> bool,
    /// Tells Atlas's own page who waits, after each change of it.
    pub(crate) tells_page: fn(&AppHandle, Vec<WaitsHere>),
    pub(crate) data_folder: PathBuf,
}

impl Surroundings for Sources {
    fn settings(&self) -> Vec<PathBuf> {
        (self.settings)()
    }

    fn may_ask(&self) -> Result<(), NotAsked> {
        (self.may_ask)()
    }

    fn lists(&self) -> Result<Vec<ToldHome>, NotAsked> {
        (self.lists)(&self.data_folder)
    }

    fn lies_at(&self, folder: &Path) -> Option<PathBuf> {
        ::confined_files::verbatim::canonicalize(folder).ok()
    }

    fn chosen(&self) -> Vec<PathBuf> {
        (self.chosen)()
    }

    fn worktrees_of(&self, folder: &Path) -> Vec<PathBuf> {
        (self.worktrees_of)(folder)
    }

    fn now(&self) -> Instant {
        Instant::now()
    }

    fn moment(&self) -> Moment {
        let now = ::confined_files::epoch_milliseconds(SystemTime::now());
        Moment::at_epoch_ms(now).expect("the clock is between the years 0 and 9999")
    }
}

/// What the watch hears of next.
enum News {
    /// The tower's answer, or what is to be drawn beside it.
    Drawn,
    Asks(Vec<Request>),
    NobodyAsksAnyMore,
    Over,
}

/// Watches until Atlas ends. The menu bar shows what is known now, and each change of it.
pub(crate) fn watch_from_now_on(app: &AppHandle, sources: Sources, asks_of_tasks: AsksOfTasks) {
    let (when_switched, when_opened) = (sources.when_switched, sources.when_opened);
    let (is_in_front, tells_page) = (sources.is_in_front, sources.tells_page);
    let runtime = tauri::async_runtime::handle();
    let settings = sources.settings();
    let mut requests = (asks_of_tasks.follow)(app);
    app.manage(asks_of_tasks);
    app.manage(Answered::default());
    let watch = Arc::new(TowerWatch::start(runtime.inner(), &settings, sources));
    let switched = Arc::clone(&watch);
    when_switched(Box::new(move || switched.look_again(Instant::now())));

    let opened = Arc::clone(&watch);
    // It may be a folder whose sessions did not count before.
    when_opened(app, Box::new(move || opened.look_again(Instant::now())));

    let draws_again = Arc::new(Notify::new());
    app.manage(DrawsAgain(Arc::clone(&draws_again)));

    let mut standings = watch.standings();
    app.manage(watch);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut shown: Option<Appearance> = None;
        let mut page_was_told = vec![];
        let mut long_waits = LongWaits::default();
        let mut long_work = LongWork::default();
        let mut who_asks = WhoAsks::default();
        loop {
            let standing = standings.borrow_and_update().clone();
            // Counted whether or not one is wanted, so that a switch turned on tells nothing of old.
            let long = long_waits.follow(&standing.answer, Instant::now(), || is_in_front(&app));
            if !long.is_empty() && tells_of_waits(&app) && !tray::moru_calls() {
                for project in &long {
                    if let Some(notice) = tray::notice(&standing, project) {
                        send(&app, notice);
                    }
                }
            }
            let mut ended = long_work.follow(&standing.answer, Instant::now());
            if is_in_front(&app) {
                ended.clear();
            } else if let Some(after) = comes_out(&app).after_work() {
                let longest = ended.iter().max_by_key(|one| one.took).cloned();
                if let Some(longest) = longest.filter(|one| one.took >= after)
                    && moru_told(&app, longest.clone()).await
                {
                    ended.retain(|one| *one != longest);
                }
            }
            ended.retain(|one| tells_of_work_over(&app).is_some_and(|over| one.took >= over));
            if !ended.is_empty() {
                for one in &ended {
                    if let Some(notice) = tray::notice_of_end(&standing, one) {
                        send(&app, notice);
                    }
                }
            }
            for terminal in app.state::<Answered>().held().drain(..) {
                who_asks.was_answered(terminal, Instant::now());
            }
            let asking = who_asks.known(&standing, last_look_began(&app), |terminal| {
                (asks(&app).programs_in)(&app, terminal)
            });
            let waits = waits_here(&standing, &asking);
            if waits != page_was_told {
                tells_page(&app, waits.clone());
                page_was_told = waits;
            }
            let now = tray::appearance(&standing, &asking, leaves(&app).is_some());
            if shown.as_ref() != Some(&now) {
                let (tells, told) = oneshot::channel();
                let (shown_in, next) = (app.clone(), now.clone());
                // It fails only once the event loop has ended, and the menu bar item with it.
                let asked = app.run_on_main_thread(move || {
                    tray::show(&shown_in, &next);
                    let _ = tells.send(());
                });
                if asked.is_err() || told.await.is_err() {
                    return;
                }
                shown = Some(now);
            }
            let news = async {
                let (standing, again) = (pin!(standings.changed()), pin!(draws_again.notified()));
                match select(select(standing, again), requests.next()).await {
                    Either::Left((Either::Left((Err(_), _)), _)) => News::Over,
                    Either::Left(_) => News::Drawn,
                    Either::Right((Some(now), _)) => News::Asks(now),
                    Either::Right((None, _)) => News::NobodyAsksAnyMore,
                }
            };
            let now = Instant::now();
            let due = [long_waits.due_at(now), who_asks.due_at(now)];
            let news = match due.into_iter().flatten().min() {
                Some(due) => match timeout_at(due.into(), news).await {
                    Ok(news) => news,
                    Err(_) => continue,
                },
                None => news.await,
            };
            match news {
                News::Drawn => {}
                News::Asks(now) => who_asks.hears(now),
                News::NobodyAsksAnyMore => {
                    who_asks.hears(vec![]);
                    requests = stream::pending().boxed();
                }
                News::Over => return,
            }
        }
    });
}

/// Whether Moru came out with it, where the person sees him.
async fn moru_told(app: &AppHandle, ended: Ended) -> bool {
    let (tells, told) = oneshot::channel();
    let there = app.clone();
    let asked = app.run_on_main_thread(move || {
        let _ = tells.send(tray::moru_tells(&there, &ended));
    });
    asked.is_ok() && told.await.unwrap_or(false)
}

/// Hands the system a notice, which it may still not show. The feature that brings the plugin may be gone.
fn send(app: &AppHandle, notice: Notice) {
    let Some(plugin) = app.try_state::<Notification<Wry>>() else {
        return;
    };
    let notice = plugin.builder().title(notice.title).body(notice.body);
    if let Err(error) = notice.show() {
        log::warn!("menu bar: a notice could not be given: {error}");
    }
}
