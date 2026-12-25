use std::collections::HashMap;
use std::future::ready;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use actor_kit::{Earlier, Known, Lane, Pace, Source};
use atlas_contract::{Moment, Why};
use control_tower::{Answer, Tower};
use session_signals::{Signal, Watch};
use tokio::runtime::Handle;
use tokio::sync::watch;
use tokio::task::JoinHandle;
use tokio::time::timeout_at;

use crate::post::{Look, NotAsked, Post, ToldHome};
use crate::projects::Projects;

/// A look that takes longer has failed, and so has each one due until it returns.
const LOOK_DEADLINE: Duration = Duration::from_secs(20);
/// How far past the deadline the reader itself is waited for.
const GRACE: Duration = Duration::from_secs(5);
/// A look is used as soon as it ended; past this it is given back.
const KEPT_FOR: Duration = Duration::from_mins(1);

/// What the watch is handed. All but the two clocks may take a moment: they are called on a thread
/// that may wait.
pub trait Surroundings: Send + Sync + 'static {
    /// The settings folders of Claude Code whose sessions count, whether or not one ever ran there.
    fn settings(&self) -> Vec<PathBuf>;
    /// Asks for the list of each of them, unless the person has that off.
    fn lists(&self) -> Result<Vec<ToldHome>, NotAsked>;
    /// The folders the person chose, for documents and for code.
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
}

impl Standing {
    pub fn before_any_look() -> Self {
        Self {
            not_asked: Some(NotAsked::NotToldYet),
            answer: Tower::default().answer(),
            projects: Projects::default(),
        }
    }
}

/// The watch, until it is dropped.
#[derive(Debug)]
pub struct TowerWatch {
    heard: Heard,
    standings: watch::Receiver<Standing>,
    runs: JoinHandle<()>,
}

impl TowerWatch {
    /// `settings` are what [`Surroundings::settings`] says now. The first look is due at once.
    pub fn start(on: &Handle, settings: &[PathBuf], around: impl Surroundings) -> Self {
        let around = Arc::new(around);
        let heard = Heard::default();
        let post = Post::new(settings, around.now());
        let (tells, standings) = watch::channel(Standing::before_any_look());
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
        let runs = on.spawn(run(post, lists, around, heard.clone(), tells));
        Self {
            heard,
            standings,
            runs,
        }
    }

    /// What is known now, and each time that differs.
    pub fn standings(&self) -> watch::Receiver<Standing> {
        self.standings.clone()
    }

    /// Something changed that no file tells of: the person's choice to have the lists read, a folder
    /// they opened, an account they added.
    pub fn look_again(&self, now: Instant) {
        self.heard.anything(now);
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
        let watch = Watch::on(&settings, move |signal| match signal {
            Signal::Changed { process, .. } => heard.session(process, around.now()),
            Signal::FolderReplaced { .. } => {
                outdated.store(true, Ordering::Relaxed);
                heard.anything(around.now());
            }
            Signal::SomeMissed => heard.anything(around.now()),
        });
        Self {
            settings,
            watch,
            is_outdated,
        }
    }

    fn holds_for(&self, settings: &[PathBuf]) -> bool {
        self.settings == settings
            && !self.is_outdated.load(Ordering::Relaxed)
            && !self.watch.could_watch_more()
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
            .filter(|watched| watched.holds_for(&settings))
            .unwrap_or_else(|| Watched::on(settings, self.heard.clone(), Arc::clone(&self.around)));
        self.watched = Some(watched);
        let chosen = self.around.chosen();
        let homes = if chosen.is_empty() {
            Err(NotAsked::NoFolder)
        } else {
            self.around.lists()
        };
        let projects = Projects::of(&chosen, |folder| self.around.worktrees_of(folder));
        Ok(Look { homes, projects })
    }
}

async fn run(
    mut post: Post,
    lists: Lane<Look>,
    around: Arc<impl Surroundings>,
    heard: Heard,
    tells: watch::Sender<Standing>,
) {
    let mut news = heard.0.subscribe();
    loop {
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
        // What was told while it was read is no change that nobody told of.
        heard.told_to(&mut post);
        match &look {
            Some(look) => post.looked(look, around.moment(), began, around.now()),
            None => post.failed(around.moment(), around.now()),
        }
        let answer = post.answer();
        tells.send_if_modified(|told| {
            let mut is_new = told.answer != answer;
            told.answer = answer;
            // A look that failed was asked for, and leaves the folders as the last one had them.
            let not_asked = look
                .as_ref()
                .and_then(|look| look.homes.as_ref().err().copied());
            is_new |= told.not_asked != not_asked;
            told.not_asked = not_asked;
            if let Some(look) = look.filter(|look| look.projects != told.projects) {
                told.projects = look.projects.clone();
                is_new = true;
            }
            is_new
        });
    }
}
