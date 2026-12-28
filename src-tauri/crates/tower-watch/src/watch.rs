use std::collections::HashMap;
use std::future::ready;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use actor_kit::{Earlier, Known, Lane, Pace, Source};
use atlas_contract::{Moment, Why};
use control_tower::{Answer, Doing, Kind, Row, Tower};
use session_signals::{Signal, Watch};
use tokio::runtime::Handle;
use tokio::sync::watch;
use tokio::task::JoinHandle;
use tokio::time::timeout_at;

use crate::post::{Look, NotAsked, Post, ToldHome, run_of};
use crate::projects::Projects;

/// A look that takes longer has failed, and so has each one due until it returns.
const LOOK_DEADLINE: Duration = Duration::from_secs(20);
/// How far past the deadline the reader itself is waited for.
const GRACE: Duration = Duration::from_secs(5);
/// A look is used as soon as it ended; past this it is given back.
const KEPT_FOR: Duration = Duration::from_mins(1);

/// What the watch is handed. All but the two clocks and `may_ask` may take a moment: they are called on a thread
/// that may wait.
pub trait Surroundings: Send + Sync + 'static {
    /// The settings folders of Claude Code whose sessions count, whether or not one ever ran there.
    fn settings(&self) -> Vec<PathBuf>;
    /// Why the lists may not be asked for, where the person has them off or did not say. Never waits.
    fn may_ask(&self) -> Result<(), NotAsked>;
    /// Asks for the list of each of them, unless the person has that off.
    fn lists(&self) -> Result<Vec<ToldHome>, NotAsked>;
    /// Where a folder really lies, behind every link, or nothing for one that is not there.
    fn lies_at(&self, folder: &Path) -> Option<PathBuf>;
    /// The folders the person chose: first those the window can open, an outer one before those in it,
    /// then those chosen for code alone.
    fn chosen(&self) -> Vec<PathBuf>;
    /// Every worktree of the repository `folder` is the top of, its main checkout first; empty for any
    /// other folder.
    fn worktrees_of(&self, folder: &Path) -> Vec<PathBuf>;
    fn now(&self) -> Instant;
    fn moment(&self) -> Moment;
}

/// What is known, and of what.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Standing {
    /// Why nothing is known, where no list was asked for.
    pub not_asked: Option<NotAsked>,
    pub answer: Answer,
    /// Which project of `answer` a folder belongs to.
    pub projects: Projects,
    /// What the last look saw each session do, by the folder it runs in. None unless it read every list.
    pub sessions: Option<Vec<(PathBuf, Doing)>>,
}

/// Where a session is found in Atlas.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Whereabouts {
    /// The top folder of its repository. The person may have chosen only a worktree of it.
    pub repository: PathBuf,
    /// The folders the person chose that belong to that repository, the one that opens it first.
    pub folders: Vec<PathBuf>,
    pub process: u32,
    pub started_at_ms: i64,
}

impl Standing {
    pub fn before_any_look() -> Self {
        Self::of_nothing(NotAsked::NotToldYet)
    }

    /// `None` for a chat, for a session that `answer` does not name, and for one of a project outside
    /// Git, whose sessions Atlas shows on no screen.
    pub fn whereabouts(&self, row: &Row) -> Option<Whereabouts> {
        if row.kind != Kind::Session {
            return None;
        }
        let is_it = |one: &Row| one.kind == row.kind && one.agent == row.agent;
        let mut projects = self.answer.projects.iter();
        let project = projects.find(|project| project.rows.iter().any(is_it))?;
        let (process, started_at_ms) = run_of(&row.agent)?;
        Some(Whereabouts {
            repository: PathBuf::from(&project.key),
            folders: self.projects.chosen_of_repository(&project.key)?.to_vec(),
            process,
            started_at_ms,
        })
    }

    /// The process of a session that `answer` names. `None` for a chat.
    pub fn process_of(row: &Row) -> Option<u32> {
        let is_session = row.kind == Kind::Session;
        run_of(&row.agent)
            .filter(|_| is_session)
            .map(|(process, _)| process)
    }

    fn of_nothing(why: NotAsked) -> Self {
        Self {
            not_asked: Some(why),
            answer: Tower::default().answer(),
            projects: Projects::default(),
            sessions: None,
        }
    }
}

/// The watch, until it is dropped.
pub struct TowerWatch {
    heard: Heard,
    tells: watch::Sender<Standing>,
    last_began: watch::Sender<Option<Instant>>,
    may_ask: Box<dyn Fn() -> Result<(), NotAsked> + Send + Sync>,
    runs: JoinHandle<()>,
}

impl TowerWatch {
    /// `settings` are what [`Surroundings::settings`] says now. The first look is due at once.
    pub fn start(on: &Handle, settings: &[PathBuf], around: impl Surroundings) -> Self {
        let around = Arc::new(around);
        let heard = Heard::default();
        let post = Post::new(settings, around.now());
        let (tells, _) = watch::channel(Standing::before_any_look());
        let pace = Pace {
            // Each look is asked for anew. The lane's bound is exclusive, so none at all would call
            // no reading fresh.
            shared_for: Duration::from_millis(1),
            deadline: LOOK_DEADLINE,
            // `Turns` says when to try again.
            first_rest: Duration::from_millis(1),
            longest_rest: Duration::from_millis(1),
            kept_for: KEPT_FOR,
        };
        let lists = {
            let (around, heard) = (Arc::clone(&around), heard.clone());
            let make = move || Lists {
                around: Arc::clone(&around),
                heard: heard.clone(),
                watched: None,
            };
            Lane::start(on, pace, make)
        };
        let gate = Arc::clone(&around);
        let (last_began, _) = watch::channel(None);
        let runs = on.spawn(run(
            post,
            lists,
            around,
            heard.clone(),
            tells.clone(),
            last_began.clone(),
        ));
        Self {
            heard,
            tells,
            last_began,
            may_ask: Box::new(move || gate.may_ask()),
            runs,
        }
    }

    /// What is known now, and each time that differs.
    pub fn standings(&self) -> watch::Receiver<Standing> {
        self.tells.subscribe()
    }

    /// When the look began that the present standing is from.
    pub fn last_look_began(&self) -> Option<Instant> {
        *self.last_began.borrow()
    }

    /// Something changed that no file tells of: the person's choice to have the lists read, a folder
    /// they opened, an account they added. With the lists off, what was known is told no more once
    /// this returns.
    pub fn look_again(&self, now: Instant) {
        if let Err(why) = (self.may_ask)() {
            tell(&self.tells, Standing::of_nothing(why));
        }
        self.heard.anything(now);
    }

    /// The person asked to have the lists read.
    pub fn look_now(&self, now: Instant) {
        self.heard.pressed(now);
    }
}

impl Drop for TowerWatch {
    fn drop(&mut self) {
        self.runs.abort();
    }
}

/// What was told since it was last taken. It is no longer than the sessions that ran meanwhile.
#[derive(Debug, Default)]
struct News {
    sessions: HashMap<u32, Instant>,
    anything: Option<Instant>,
    pressed: Option<Instant>,
}

#[derive(Debug, Clone, Default)]
struct Heard(Arc<watch::Sender<News>>);

impl Heard {
    fn session(&self, process: u32, at: Instant) {
        self.0.send_modify(|news| {
            news.sessions.insert(process, at);
        });
    }

    fn anything(&self, at: Instant) {
        self.0.send_modify(|news| news.anything = Some(at));
    }

    fn pressed(&self, at: Instant) {
        self.0.send_modify(|news| news.pressed = Some(at));
    }

    fn told_to(&self, post: &mut Post) {
        let mut news = News::default();
        self.0.send_if_modified(|held| {
            news = std::mem::take(held);
            false
        });
        for (process, at) in news.sessions {
            post.session_changed(process, at);
        }
        if let Some(at) = news.anything {
            post.anything_changed(at);
        }
        if let Some(at) = news.pressed {
            post.pressed(at);
        }
    }
}

/// Where a look is taken, with the watch on the files of the folders it names.
struct Lists<S> {
    around: Arc<S>,
    heard: Heard,
    watched: Option<Watched>,
}

struct Watched {
    settings: Vec<PathBuf>,
    watch: Watch,
    is_outdated: Arc<AtomicBool>,
}

impl Watched {
    fn on(settings: Vec<PathBuf>, heard: Heard, around: Arc<impl Surroundings>) -> Self {
        let is_outdated = Arc::new(AtomicBool::new(false));
        let outdated = Arc::clone(&is_outdated);
        let places = Arc::clone(&around);
        let watch =
            Watch::on(
                &settings,
                &|folder| places.lies_at(folder),
                move |signal| match signal {
                    Signal::Changed { process, .. } => heard.session(process, around.now()),
                    Signal::FolderReplaced { .. } => {
                        outdated.store(true, Ordering::Relaxed);
                        heard.anything(around.now());
                    }
                    Signal::SomeMissed => heard.anything(around.now()),
                },
            );
        Self {
            settings,
            watch,
            is_outdated,
        }
    }

    fn holds_for(&self, settings: &[PathBuf], around: &impl Surroundings) -> bool {
        self.settings == settings
            && !self.is_outdated.load(Ordering::Relaxed)
            && !self
                .watch
                .could_watch_more(&|folder| around.lies_at(folder))
    }
}

impl<S: Surroundings> Source for Lists<S> {
    type Reading = Look;
    type Needs = ();

    fn needs(&mut self) -> impl Future<Output = Result<(), Why>> + Send {
        ready(Ok(()))
    }

    fn read(&mut self, (): (), _: Option<Earlier<'_, Look>>) -> Result<Look, Why> {
        let settings = self.around.settings();
        let held = self.watched.take();
        // Before the lists are asked for, so that no change falls between the two.
        let watched = held
            .filter(|watched| watched.holds_for(&settings, &*self.around))
            .unwrap_or_else(|| Watched::on(settings, self.heard.clone(), Arc::clone(&self.around)));
        self.watched = Some(watched);
        if let Err(why) = self.around.may_ask() {
            return Ok(Look::of_nothing(why));
        }
        let chosen = self.around.chosen();
        if chosen.is_empty() {
            return Ok(Look::of_nothing(NotAsked::NoFolder));
        }
        let mut homes = match self.around.lists() {
            Ok(homes) => homes,
            Err(why) => return Ok(Look::of_nothing(why)),
        };
        let projects = Projects::of(&chosen, |folder| self.around.worktrees_of(folder));
        // A session elsewhere is none of ours, and is held no longer than this.
        for sessions in homes.iter_mut().filter_map(|home| home.sessions.as_mut()) {
            sessions.retain(|session| projects.holding(&session.folder).is_some());
        }
        Ok(Look {
            homes: Ok(homes),
            projects,
        })
    }
}

async fn run(
    mut post: Post,
    lists: Lane<Look>,
    around: Arc<impl Surroundings>,
    heard: Heard,
    tells: watch::Sender<Standing>,
    last_began: watch::Sender<Option<Instant>>,
) {
    let mut news = heard.0.subscribe();
    loop {
        if around.may_ask().is_err() {
            post.switched_off(around.now());
        }
        match post.due_at() {
            Some(due) if due <= around.now() => {}
            Some(due) => {
                // Either way what was told is taken, and the time due reckoned anew.
                let _ = timeout_at(due.into(), news.changed()).await;
                heard.told_to(&mut post);
                continue;
            }
            None => {
                let _ = news.changed().await;
                heard.told_to(&mut post);
                continue;
            }
        }
        let began = around.now();
        post.begins(began);
        let look = match lists.ask(LOOK_DEADLINE + GRACE).await {
            Known::Yes(look) => Some(look),
            Known::AsOf(..) | Known::Unknown(_) => None,
        };
        let shut = around.may_ask().err().map(Look::of_nothing);
        let look = shut.as_ref().or(look.as_deref());
        // What was told while it was read is no change that nobody told of.
        heard.told_to(&mut post);
        match look {
            Some(look) => post.looked(look, around.moment(), began, around.now()),
            None => post.failed(around.moment(), around.now()),
        }
        let mut standing = tells.borrow().clone();
        standing.answer = post.answer();
        // A look that failed was asked for, and leaves the folders as the last one had them.
        standing.not_asked = None;
        standing.sessions = look.and_then(Look::sessions);
        if let Some(look) = look {
            standing.not_asked = look.homes.as_ref().err().copied();
            standing.projects = look.projects.clone();
        }
        tell(&tells, standing);
        // Afterwards, so that whoever reads it finds what that look saw.
        last_began.send_replace(Some(began));
    }
}

/// Wakes nobody for what they know.
fn tell(tells: &watch::Sender<Standing>, standing: Standing) {
    tells.send_if_modified(|told| {
        let is_new = *told != standing;
        *told = standing;
        is_new
    });
}
