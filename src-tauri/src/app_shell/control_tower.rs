//! Keeps the control tower's answer true while Atlas runs, and hands each new one to the menu bar.
//! `tower-watch` decides when to look; here it gets what it reads.

mod long_waits;
mod long_work;
mod task_ends;
mod waits_here;
mod who_asks;

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::pin::pin;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use atlas_contract::Moment;
use futures_util::StreamExt as _;
use futures_util::future::{Either, select};
use futures_util::stream;
use tauri::{AppHandle, Manager, Runtime, State, Wry};
use tauri_plugin_notification::Notification;
use tokio::sync::{Notify, oneshot, watch};
use tokio::time::timeout_at;
use tower_watch::{NotAsked, Standing, Surroundings, ToldHome, TowerWatch};

use self::long_waits::{LongWaits, TerminalWait};
pub(super) use self::long_work::Ended;
use self::long_work::LongWork;
use self::task_ends::{TaskEnd, TaskEnds};
use self::waits_here::PageHears;
pub(crate) use self::waits_here::WaitsHere;
pub(super) use self::who_asks::Asking;
use self::who_asks::WhoAsks;
use super::asks_of_tasks::{AsksOfTasks, TasksNow};
use super::closed_window::{
    comes_out, leaves, notices_sound, tells_of_tasks_over, tells_of_waits, tells_of_work_over,
};
use super::notice_sound::NOTICE_SOUND;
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

pub(super) fn draws_again<R: Runtime>(app: &AppHandle<R>) {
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
    Tasks(TasksNow),
    NoTasksAnyMore,
    Over,
}

/// Watches until Atlas ends. The menu bar shows what is known now, and each change of it.
pub(crate) fn watch_from_now_on(app: &AppHandle, sources: Sources, asks_of_tasks: AsksOfTasks) {
    let (when_switched, when_opened) = (sources.when_switched, sources.when_opened);
    let is_in_front = sources.is_in_front;
    let mut page = PageHears::by(sources.tells_page);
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
        let mut long_waits = LongWaits::default();
        let (mut agents, mut waits_in_terminals) = (Vec::new(), LongWaits::default());
        let mut long_work = LongWork::default();
        let mut who_asks = WhoAsks::default();
        let mut task_ends = TaskEnds::default();
        loop {
            let standing = standings.borrow_and_update().clone();
            // Counted whether or not one is wanted, so that a switch turned on tells nothing of old.
            let long = long_waits.follow(&standing.answer, Instant::now(), || is_in_front(&app));
            tells_of_long_waits(&app, &standing, &long);
            let now = Instant::now();
            // Moru knows none of these, so the notice is theirs alone.
            let long = waits_in_terminals.follow_agents(&agents, now, || is_in_front(&app));
            tells_of_waiting_tasks(&app, long);
            let mut over = long_work.follow(&standing.answer, now);
            over.retain(|one| !is_in_any_of(&app, &standing, &one.agent, task_ends.terminals()));
            let tasks = task_ends.settled(now);
            if !is_in_front(&app) {
                tells_of_ends(&app, &standing, &over, &tasks).await;
            }
            for terminal in app.state::<Answered>().held().drain(..) {
                who_asks.was_answered(terminal, Instant::now());
            }
            let asking = who_asks.known(&standing, last_look_began(&app), |terminal| {
                (asks(&app).programs_in)(&app, terminal)
            });
            page.hears(&app, &standing, &asking);
            let now = tray::appearance(&app, &standing, &asking, leaves(&app).is_some());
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
                    Either::Right((Some(now), _)) => News::Tasks(now),
                    Either::Right((None, _)) => News::NoTasksAnyMore,
                }
            };
            let now = Instant::now();
            let due = [
                long_waits.due_at(now),
                waits_in_terminals.due_at(now),
                who_asks.due_at(now),
                task_ends.due_at(),
            ];
            let news = match due.into_iter().flatten().min() {
                Some(due) => match timeout_at(due.into(), news).await {
                    Ok(news) => news,
                    Err(_) => continue,
                },
                None => news.await,
            };
            match news {
                News::Drawn => {}
                News::Tasks(now) => {
                    who_asks.hears(now.requests);
                    agents.clone_from(&now.agents);
                    task_ends.hears(now.agents, Instant::now());
                }
                News::NoTasksAnyMore => {
                    who_asks.hears(vec![]);
                    agents.clear();
                    task_ends.hears(vec![], Instant::now());
                    requests = stream::pending().boxed();
                }
                News::Over => return,
            }
        }
    });
}

/// The sessions of the lists that run in this terminal.
fn sessions_in<'a>(app: &AppHandle, standing: &'a Standing, terminal: &str) -> Vec<&'a str> {
    let programs = (asks(app).programs_in)(app, terminal);
    let rows = standing.answer.projects.iter().flat_map(|one| &one.rows);
    let there = rows
        .filter(|row| Standing::process_of(row).is_some_and(|process| programs.contains(&process)));
    there.map(|row| row.agent.as_str()).collect()
}

/// Whether it is the session of an agent that tells of its ends itself.
fn is_in_any_of<'a>(
    app: &AppHandle,
    standing: &Standing,
    agent: &str,
    mut terminals: impl Iterator<Item = &'a str>,
) -> bool {
    terminals.any(|terminal| sessions_in(app, standing, terminal).contains(&agent))
}

fn tells_of_long_waits(app: &AppHandle, standing: &Standing, projects: &BTreeSet<String>) {
    if projects.is_empty() || !tells_of_waits(app) || tray::moru_calls() {
        return;
    }
    for project in projects {
        if let Some(notice) = tray::notice(app, standing, project) {
            send(app, notice);
        }
    }
}

/// A task that is on the list no more has no notice.
fn tells_of_waiting_tasks(app: &AppHandle, long: Vec<TerminalWait>) {
    if long.is_empty() || !tells_of_waits(app) {
        return;
    }
    for wait in long {
        if let Some(task) = (asks(app).task)(app, &wait.task) {
            send(app, tray::notice_of_waiting_task(app, &task, wait.wish));
        }
    }
}

/// Work that is over, and the notice of it where one is wanted.
struct Over {
    /// Its session, where the lists name one.
    agent: Option<String>,
    took: Duration,
    notice: Option<Notice>,
}

/// Moru comes out with the longest, where the person sees him, and the others get their notices.
async fn tells_of_ends(app: &AppHandle, standing: &Standing, works: &[Ended], tasks: &[TaskEnd]) {
    let (of_sessions, of_tasks) = (tells_of_work_over(app), tells_of_tasks_over(app));
    let is_wanted = |from: Option<Duration>, took| from.is_some_and(|from| took >= from);
    let works = works.iter().map(|one| Over {
        agent: Some(one.agent.clone()),
        took: one.took,
        notice: is_wanted(of_sessions, one.took)
            .then(|| tray::notice_of_end(app, standing, one))
            .flatten(),
    });
    let tasks = tasks.iter().map(|one| {
        let agents = sessions_in(app, standing, &one.terminal);
        let task = is_wanted(of_tasks, one.took).then(|| (asks(app).task)(app, &one.task));
        Over {
            agent: <[&str; 1]>::try_from(agents)
                .ok()
                .map(|[agent]| agent.to_owned()),
            took: one.took,
            notice: task
                .flatten()
                .map(|task| tray::notice_of_task(app, &task, one.took)),
        }
    });
    let mut over: Vec<Over> = works.chain(tasks).collect();
    over.sort_by_key(|one| one.took);
    if let Some(after) = comes_out(app).after_work()
        && let Some(longest) = over.last()
        && longest.took >= after
        && let Some(agent) = longest.agent.clone()
        && moru_told(app, agent, longest.took).await
    {
        over.pop();
    }
    let notices = over.into_iter().filter_map(|one| one.notice).collect();
    for notice in tray::told_together(app, notices) {
        send(app, notice);
    }
}

/// Whether Moru came out with it, where the person sees him.
async fn moru_told(app: &AppHandle, agent: String, took: Duration) -> bool {
    let (tells, told) = oneshot::channel();
    let there = app.clone();
    let asked = app.run_on_main_thread(move || {
        let _ = tells.send(tray::moru_tells(&there, &agent, took));
    });
    asked.is_ok() && told.await.unwrap_or(false)
}

/// Hands the system a notice, which it may still not show. The feature that brings the plugin may be gone.
fn send(app: &AppHandle, notice: Notice) {
    let Some(plugin) = app.try_state::<Notification<Wry>>() else {
        return;
    };
    let mut notice = plugin.builder().title(notice.title).body(notice.body);
    if notices_sound(app) {
        notice = notice.sound(NOTICE_SOUND);
    }
    if let Err(error) = notice.show() {
        log::warn!("menu bar: a notice could not be given: {error}");
    }
}
