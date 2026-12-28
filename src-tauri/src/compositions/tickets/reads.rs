use std::collections::HashMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use crate::agent_sessions::for_tickets::AgentStands;
use atlas_contract::{Budget, Late};
use folder_answers::evidence::Belongings;
use hardened_git::ending_by;
use task_changes::TaskId;
use work_tickets::{NotWritten, Scope, TicketStore};

use super::act_failure::TicketActFailure;
use super::agents::TalkNow;
use super::repository::{Present, Repository, locked};
use super::row::TicketsUnread;
use crate::compositions::work_changes::operations::{AskedMap, MapRead};

/// What each file belongs to on that map, by the absolute paths it has and had, and which of the named
/// concepts it does not have; `None` when the folder is not held at that revision any more.
pub(crate) type FindBelongings =
    dyn Fn(&AskedMap, &[Vec<String>], &[String]) -> Option<Belongings> + Send + Sync;

/// Work for the background.
pub(crate) type Later = Box<dyn FnOnce() + Send>;

/// Each worktree an agent stands in.
pub(crate) type Sessions = Vec<(PathBuf, AgentStands)>;

type FindSessions = dyn Fn(&Path) -> Option<Sessions> + Send + Sync;
type FindTasks = dyn Fn(&Path) -> Vec<(TaskId, PathBuf)> + Send + Sync;

/// What the tickets ask of the rest of the app.
pub(crate) struct Needs {
    pub(crate) is_granted: fn(&Path) -> bool,
    pub(crate) belongings: Box<FindBelongings>,
    /// The agents in the worktrees of the repository. `None` where this computer does not tell. It may take
    /// seconds, so only the background asks.
    pub(crate) sessions: Box<FindSessions>,
    /// The started tasks of the repository whose worktrees are there. It runs Git.
    pub(crate) tasks: Box<FindTasks>,
    /// How the agent of each started task stands, from memory.
    pub(crate) talks: Box<dyn Fn() -> Vec<TalkNow> + Send + Sync>,
    pub(crate) holds_secret: &'static (dyn Fn(&str) -> bool + Sync),
    pub(crate) environment: fn() -> Vec<(OsString, OsString)>,
    pub(crate) later: Box<dyn Fn(Later) + Send + Sync>,
}

/// How long a folder is taken to be in the repository it was in; asking Git costs a process.
const STORE_HOLDS: Duration = Duration::from_secs(30);
/// How long Git may read of a deadline; the map's answer comes after it.
const GIT_READS: Duration = Duration::from_secs(15);

/// What this domain's operations read.
#[derive(Clone)]
pub(crate) struct Reads {
    pub(super) needs: Arc<Needs>,
    /// By the folder that was asked about.
    stores: Arc<Mutex<HashMap<PathBuf, (Instant, TicketStore)>>>,
    /// By the Git folder all worktrees share.
    repositories: Arc<Mutex<HashMap<PathBuf, Arc<Repository>>>>,
}

/// The repository a call is about, asked from one of its worktrees.
pub(super) struct Asked {
    pub(super) store: TicketStore,
    pub(super) repository: Arc<Repository>,
}

pub(super) fn now_ms() -> i64 {
    confined_files::epoch_milliseconds(SystemTime::now())
}

impl Reads {
    pub(crate) fn of(needs: Needs) -> Self {
        Self {
            needs: Arc::new(needs),
            stores: Arc::default(),
            repositories: Arc::default(),
        }
    }

    pub(super) fn asked(&self, folder: &str) -> Result<Asked, TicketsUnread> {
        let folder = Path::new(folder);
        if !(self.needs.is_granted)(folder) {
            return Err(TicketsUnread::NotGranted);
        }
        let held = locked(&self.stores).get(folder).cloned();
        let held = held.filter(|(at, _)| at.elapsed() < STORE_HOLDS);
        let store = if let Some((_, store)) = held {
            store
        } else {
            let store = TicketStore::of(folder).map_err(|error| match error {
                NotWritten::NoRepository => TicketsUnread::NoRepository,
                _ => TicketsUnread::Unreadable,
            })?;
            let mut stores = locked(&self.stores);
            stores.retain(|_, (at, _)| at.elapsed() < STORE_HOLDS);
            stores.insert(folder.to_path_buf(), (Instant::now(), store.clone()));
            store
        };
        // A folder inside a repository says nothing of the rest of it.
        if !(self.needs.is_granted)(store.top()) {
            return Err(TicketsUnread::NotGranted);
        }
        let repository = {
            let mut repositories = locked(&self.repositories);
            let one = repositories.entry(store.shared().to_path_buf());
            Arc::clone(one.or_default())
        };
        Ok(Asked { store, repository })
    }

    /// Has the background look where something moved; it answers at once.
    pub(super) fn look_later(&self, asked: &Asked, of_files: u64) {
        if !asked.repository.is_due(of_files) {
            return;
        }
        let Some(looking) = asked.repository.begins_to_look() else {
            return;
        };
        let (store, needs) = (asked.store.clone(), Arc::clone(&self.needs));
        (self.needs.later)(Box::new(move || looking.look(&store, &needs)));
    }

    /// The tickets and Git now, and what is asked for within the time Git may take.
    pub(super) fn with_present<T>(
        &self,
        folder: &str,
        budget: &Budget,
        ask: impl FnOnce(&Asked, &Present, &[TalkNow]) -> T,
    ) -> Result<Result<T, TicketsUnread>, Late> {
        let until = Instant::now() + budget.share(GIT_READS).left()?;
        Ok(ending_by(Some(until), || {
            let asked = self.asked(folder)?;
            let talks = (self.needs.talks)();
            let present = asked.repository.present(&asked.store, &talks);
            let present = present.map_err(|error| {
                log::warn!("the tickets were not listed: {error}");
                TicketsUnread::Unreadable
            })?;
            self.look_later(&asked, present.of_files);
            Ok(ask(&asked, &present, &talks))
        }))
    }

    /// What each file belongs to, and whether the map told.
    pub(super) fn belongings<'a>(
        &self,
        map: Option<&AskedMap>,
        top: &Path,
        files: &[&[String]],
        scopes: impl Iterator<Item = &'a Scope>,
    ) -> (Belongings, MapRead) {
        let Some(map) = map else {
            return (Belongings::default(), MapRead::NotAsked);
        };
        let whole = |name: &String| format!("{}/{name}", top.display());
        let files: Vec<Vec<String>> = files
            .iter()
            .map(|names| names.iter().map(whole).collect())
            .collect();
        let mut concepts: Vec<String> = scopes
            .filter(|scope| matches!(scope, Scope::Concept(_)))
            .map(|scope| scope.text().to_string())
            .collect();
        concepts.sort_unstable();
        concepts.dedup();
        match (self.needs.belongings)(map, &files, &concepts) {
            Some(told) => (told, MapRead::Read),
            None => (Belongings::default(), MapRead::Unread),
        }
    }
}

impl From<TicketsUnread> for TicketActFailure {
    fn from(why: TicketsUnread) -> Self {
        match why {
            TicketsUnread::NotGranted => Self::NotGranted,
            TicketsUnread::NoRepository => Self::NoRepository,
            TicketsUnread::Unreadable => Self::NotSaved,
        }
    }
}

impl From<NotWritten> for TicketActFailure {
    fn from(why: NotWritten) -> Self {
        match why {
            NotWritten::NoRepository | NotWritten::NotThisRepository => Self::NoRepository,
            NotWritten::NoSuchTicket | NotWritten::NoSuchLine | NotWritten::NotItsPoints(_) => {
                Self::NotThere
            }
            NotWritten::Newer => Self::Newer,
            NotWritten::Damaged => Self::Damaged,
            NotWritten::Busy => Self::Busy,
            other => {
                log::warn!("a ticket was not saved: {other}");
                Self::NotSaved
            }
        }
    }
}
