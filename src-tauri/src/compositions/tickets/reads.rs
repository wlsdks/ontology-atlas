use std::cell::OnceCell;
use std::cmp::Reverse;
use std::collections::{BTreeSet, HashMap};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use crate::agent_sessions::for_tickets::AgentSeen;
use atlas_contract::{Budget, Late};
use confined_files::{composed_name, segments_below};
use folder_answers::evidence::{Belonging, ConceptNames, NameNow};
use hardened_git::ending_by;
use task_changes::TaskId;
use work_tickets::{ConceptUid, NotWritten, OnMap, Scope, Ticket, TicketStore};

use super::about_a_part::{Part, Places};
use super::agents::TalkNow;
use super::git_reads;
use super::outside_scope::given_up::{self, GivenUp};
use super::repository::{Present, Repository, locked};
use super::row::TicketsUnread;
use crate::compositions::wiki::operations::PartNamed;
use crate::compositions::work_changes::operations::{AskedMap, MapRead};
use crate::open_vault::{FilesAndCode, Reach};

/// What each file belongs to on that map, by the absolute paths it has and had, and where the
/// code of the named concepts lies; `None` when the folder is not held at that revision any more.
pub(crate) type FindBelongings =
    dyn Fn(&AskedMap, &[Vec<String>], &[String]) -> Option<FilesAndCode> + Send + Sync;

/// The uids of the concepts of that map; `None` as for [`FindBelongings`].
type FindNames = dyn Fn(&AskedMap) -> Option<Arc<ConceptNames>> + Send + Sync;

/// The folder of the notes of that map; `None` as for [`FindBelongings`].
type FindMapFolder = dyn Fn(&AskedMap) -> Option<PathBuf> + Send + Sync;

/// Work for the background.
pub(crate) type Later = Box<dyn FnOnce() + Send>;

type FindSessions = dyn Fn(&Path) -> Option<Vec<AgentSeen>> + Send + Sync;
type FindTasks = dyn Fn(&Path) -> Vec<(TaskId, PathBuf)> + Send + Sync;

/// What the tickets ask of the rest of the app.
pub(crate) struct Needs {
    /// It stays true of a folder taken off the app's list until Atlas quits.
    pub(crate) is_granted: fn(&Path) -> bool,
    /// Whether the app's list still has a folder by which it may be read.
    pub(crate) is_listed: Box<dyn Fn(&Path) -> bool + Send + Sync>,
    pub(crate) belongings: Box<FindBelongings>,
    pub(crate) names: Box<FindNames>,
    pub(crate) folder_of_map: Box<FindMapFolder>,
    /// The agents in the worktrees of the repository. `None` where this computer does not tell. It may take
    /// seconds, so only the background asks.
    pub(crate) sessions: Box<FindSessions>,
    /// The started tasks of the repository whose worktrees are there. It runs Git.
    pub(crate) tasks: Box<FindTasks>,
    /// How the agent of each started task stands, from memory.
    pub(crate) talks: Box<dyn Fn() -> Vec<TalkNow> + Send + Sync>,
    pub(crate) holds_secret: &'static (dyn Fn(&str) -> bool + Sync),
    pub(crate) environment: fn() -> Vec<(OsString, OsString)>,
    /// The app's cache folder; `None` where this computer names none.
    pub(crate) cache: Box<dyn Fn() -> Option<PathBuf> + Send + Sync>,
    pub(crate) later: Box<dyn Fn(Later) + Send + Sync>,
}

/// How long a folder is taken to be in the repository it was in; asking Git costs a process.
const STORE_HOLDS: Duration = Duration::from_secs(30);
/// How long Git may read of a deadline; the map's answer comes after it.
pub(super) const GIT_READS: Duration = Duration::from_secs(15);

/// What this domain's operations read.
#[derive(Clone)]
pub(crate) struct Reads {
    pub(super) needs: Arc<Needs>,
    /// By the folder that was asked about.
    stores: Arc<Mutex<HashMap<PathBuf, (Instant, TicketStore)>>>,
    /// By the Git folder all worktrees share.
    repositories: Arc<Mutex<HashMap<PathBuf, Arc<Repository>>>>,
    given_up: Arc<Mutex<given_up::Held>>,
    /// By commit, the second it was made; `None` of one that Git cleared away.
    made_at: Arc<Mutex<HashMap<String, Option<i64>>>>,
}

/// The repository a call is about, asked from one of its worktrees.
pub(super) struct Asked {
    pub(super) store: TicketStore,
    pub(super) repository: Arc<Repository>,
}

pub(super) fn now_ms() -> i64 {
    confined_files::epoch_milliseconds(SystemTime::now())
}

/// `folder`, or the nearest one it lay in.
fn still_there(folder: &Path) -> Option<&Path> {
    folder.ancestors().find(|folder| folder.exists())
}

impl Reads {
    pub(crate) fn of(needs: Needs) -> Self {
        Self {
            needs: Arc::new(needs),
            stores: Arc::default(),
            repositories: Arc::default(),
            given_up: Arc::default(),
            made_at: Arc::default(),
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

    /// Deletes what was kept of the tickets of the repositories that `left`, taken off the app's list, lies in:
    /// of each in which nothing of `staying` lies, by another worktree of it either.
    pub(crate) fn forget<'a>(&self, left: impl Iterator<Item = &'a Path>, staying: &[PathBuf]) {
        self.forget_by(left, staying, |folder| TicketStore::of(folder).ok());
    }

    /// `store_of` starts Git, so it is asked of what stays only where something would go.
    pub(super) fn forget_by<'a>(
        &self,
        left: impl Iterator<Item = &'a Path>,
        staying: &[PathBuf],
        store_of: impl Fn(&Path) -> Option<TicketStore>,
    ) {
        let Some(cache) = (self.needs.cache)() else {
            return;
        };
        let mut left: Vec<&Path> = left.collect();
        left.dedup();
        let stays = OnceCell::new();
        for root in left {
            // A map folder that is gone lay in the repository above it.
            let there = still_there(root);
            let own = root.join(".git");
            // Of a repository that is gone, its own Git folder.
            let is_gone = there != Some(root) && ticket_ties::is_kept(&cache, &own);
            let store = there.filter(|_| !is_gone).and_then(&store_of);
            let shared = store
                .as_ref()
                .map_or(own, |store| store.shared().to_path_buf());
            let is_asked = locked(&self.repositories).contains_key(&shared);
            if !is_asked && !ticket_ties::is_kept(&cache, &shared) {
                continue;
            }
            let still = || {
                let stores = staying
                    .iter()
                    .filter_map(|folder| store_of(still_there(folder)?));
                stores.collect::<Vec<TicketStore>>()
            };
            if (stays.get_or_init(still).iter()).any(|other| other.shared() == shared) {
                continue;
            }
            if let Some(repository) = locked(&self.repositories).get(&shared) {
                repository.ties.leaves();
            }
            if let Err(error) = ticket_ties::forget(&cache, &shared) {
                log::warn!("what was read of a repository's tickets was not deleted: {error}");
            }
        }
    }

    /// [`Self::forget`] of every repository there is.
    pub(crate) fn forget_all(&self) {
        for repository in locked(&self.repositories).values() {
            repository.ties.leaves();
        }
        let deleted = (self.needs.cache)().map(|cache| ticket_ties::forget_all(&cache));
        if let Some(Err(error)) = deleted {
            log::warn!("what was read of the tickets was not deleted: {error}");
        }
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

    /// The names the concepts of `tickets` have on the map now. It is asked only where a ticket says which
    /// concept a slug of it meant.
    pub(super) fn names_for<'a>(
        &self,
        map: Option<&AskedMap>,
        mut tickets: impl Iterator<Item = &'a Arc<Ticket>>,
    ) -> NamesNow {
        self.names_on(map.filter(|_| tickets.any(|ticket| !ticket.concept_uids.is_empty())))
    }

    pub(super) fn names_on(&self, map: Option<&AskedMap>) -> NamesNow {
        NamesNow(map.and_then(|map| (self.needs.names)(map)))
    }

    /// The second each of `commits` was made that Git still has.
    pub(super) fn made_at<'a>(
        &self,
        tops: &Tops,
        commits: impl Iterator<Item = &'a str>,
    ) -> HashMap<&'a str, i64> {
        let is_name = |commit: &&str| commit.chars().all(|letter| letter.is_ascii_hexdigit());
        let commits: BTreeSet<&str> = commits.filter(is_name).collect();
        let mut held = locked(&self.made_at);
        let unread = commits.iter().filter(|commit| !held.contains_key(**commit));
        let unread: Vec<&str> = unread.copied().collect();
        if !unread.is_empty()
            && let Some(read) = git_reads::all_committed_at(&tops.own, &unread)
        {
            let read = unread.into_iter().map(|commit| {
                let at = read.get(commit).map(|at| at.epoch_ms().div_euclid(1000));
                (commit.to_string(), at)
            });
            held.extend(read);
        }
        let told = commits.into_iter();
        told.filter_map(|commit| Some((commit, (*held.get(commit)?)?)))
            .collect()
    }

    /// What the concepts of `map` gave up since the second `since`. `None` where that is not known.
    pub(super) fn given_up(
        &self,
        map: &AskedMap,
        names: &NamesNow,
        since: i64,
    ) -> Option<Arc<GivenUp>> {
        let folder = (self.needs.folder_of_map)(map)?;
        given_up::Held::told(&self.given_up, folder, map, names, since)
    }

    /// `None` when the folder is not held at that revision any more.
    pub(super) fn part_of(&self, asked: &PartNamed, tops: &Tops) -> Option<PartNow> {
        let (slug, map) = match asked {
            PartNamed::Folder { path } => {
                return Some(PartNow {
                    part: Part::folder(path.as_str()),
                    names: NamesNow(None),
                });
            }
            PartNamed::Concept { slug, map } => (slug.as_str().to_string(), map),
        };
        let mut told = (self.needs.belongings)(map, &[], std::slice::from_ref(&slug))?;
        let code = told.code_of.remove(&slug).unwrap_or_default();
        let names = NamesNow((self.needs.names)(map));
        let code = code.iter().filter_map(|whole| tops.below(whole));
        Some(PartNow {
            part: Part::concept(names.of(&slug, None).unwrap_or(&slug), code),
            names,
        })
    }

    /// Where `files` stand on the map, and where the code of the concepts of `scopes` lies.
    pub(super) fn on_the_map<'a>(
        &self,
        map: Option<&AskedMap>,
        tops: &Tops,
        files: &[&[String]],
        scopes: impl Iterator<Item = &'a Scope>,
    ) -> OnTheMap {
        let Some(map) = map else {
            return OnTheMap::default();
        };
        let whole = |name: &String| format!("{}/{name}", tops.own.display());
        let files: Vec<Vec<String>> = files
            .iter()
            .map(|names| names.iter().map(whole).collect())
            .collect();
        let concepts = scopes.filter(|scope| matches!(scope, Scope::Concept(_)));
        let concepts: BTreeSet<String> = concepts.map(|scope| scope.text().to_string()).collect();
        let concepts: Vec<String> = concepts.into_iter().collect();
        let Some(told) = (self.needs.belongings)(map, &files, &concepts) else {
            return OnTheMap {
                read: MapRead::Unread,
                ..OnTheMap::default()
            };
        };
        let mut code_of = HashMap::new();
        let mut missing = Vec::new();
        for concept in concepts {
            let paths = told.code_of.get(&concept);
            let paths = paths.into_iter().flatten();
            let places: Vec<Scope> = paths.filter_map(|path| tops.place_of(path)).collect();
            if places.is_empty() {
                missing.push(concept);
            } else {
                code_of.insert(concept, places);
            }
        }
        OnTheMap {
            files: told.files,
            code_of,
            reach_of: told.reach_of,
            missing,
            read: MapRead::Read,
        }
    }
}

/// What the concepts are called by now, where a map told.
pub(super) struct NamesNow(Option<Arc<ConceptNames>>);

/// A part of the code, and what the concepts are called while it is asked about.
pub(super) struct PartNow {
    part: Part,
    names: NamesNow,
}

impl PartNow {
    pub(super) fn has(&self, places: &Places) -> bool {
        places.is_about(&self.part, &self.names)
    }
}

impl NamesNow {
    #[cfg(test)]
    pub(super) const fn untold() -> Self {
        Self(None)
    }

    /// The slug of the document of the concept that a ticket calls `slug`, which had `uid` where it was
    /// written; `None` where the map does not have that one any more.
    pub(super) fn of<'a>(&'a self, slug: &'a str, uid: Option<&str>) -> Option<&'a str> {
        let Some(names) = &self.0 else {
            return Some(slug);
        };
        match uid.map_or(NameNow::AsWritten, |uid| names.now(slug, uid)) {
            NameNow::AsWritten => Some(names.note_of(slug).unwrap_or(slug)),
            NameNow::Under(now) => Some(now),
            NameNow::Lost => None,
        }
    }

    pub(super) fn uid_of(&self, slug: &str) -> Option<&str> {
        self.0.as_ref()?.uid_of(slug)
    }

    /// Only a ticket that names a concept by a name it had is made anew.
    pub(super) fn follow(&self, ticket: &mut Arc<Ticket>) {
        let Some(names) = &self.0 else {
            return;
        };
        let now = |one: &ConceptUid| match names.now(one.slug(), one.uid()) {
            NameNow::AsWritten => OnMap::AsWritten,
            NameNow::Under(slug) => OnMap::Under(slug.to_string()),
            NameNow::Lost => OnMap::Lost,
        };
        if let Some(followed) = ticket.followed(now) {
            *ticket = Arc::new(followed);
        }
    }
}

/// What the map says, or nothing.
pub(super) struct OnTheMap {
    /// In the order of the files that were asked for; none where the map did not tell.
    pub(super) files: Vec<Belonging>,
    code_of: HashMap<String, Vec<Scope>>,
    reach_of: HashMap<String, Reach>,
    /// The concepts that are not on the map, or have no code in this repository.
    pub(super) missing: Vec<String>,
    pub(super) read: MapRead,
}

impl Default for OnTheMap {
    fn default() -> Self {
        Self {
            files: Vec::new(),
            code_of: HashMap::new(),
            reach_of: HashMap::new(),
            missing: Vec::new(),
            read: MapRead::NotAsked,
        }
    }
}

impl OnTheMap {
    pub(super) fn paths_of(&self, concept: &str) -> Vec<Scope> {
        self.code_of.get(concept).cloned().unwrap_or_default()
    }

    /// What the concept cites itself in this repository.
    pub(super) fn cites_of(&self, concept: &str, tops: &Tops) -> Vec<String> {
        let cites = self.reach_of.get(concept).into_iter();
        let cites = cites.flat_map(|reach| &reach.cites);
        cites.filter_map(|whole| tops.below(whole)).collect()
    }

    pub(super) fn reach_of(&self, concept: &str) -> Option<&Reach> {
        self.reach_of.get(concept)
    }
}

/// The worktrees of one repository.
pub(super) struct Tops {
    /// The one that was asked from.
    own: PathBuf,
    all: Vec<PathBuf>,
}

impl Tops {
    pub(super) fn of(own: &Path, worktrees: impl Iterator<Item = PathBuf>) -> Self {
        let own = own.to_path_buf();
        let mut all: Vec<PathBuf> = std::iter::once(own.clone()).chain(worktrees).collect();
        // One may lie inside another.
        all.sort_by_key(|top| Reverse(top.as_os_str().len()));
        Self { own, all }
    }

    fn place_of(&self, whole: &Path) -> Option<Scope> {
        Scope::of(&self.below(whole)?)
    }

    /// `whole` from the top of its worktree, as a ticket spells it; empty for the top.
    pub(super) fn below(&self, whole: &Path) -> Option<String> {
        let mut tops = self.all.iter();
        let below = tops.find_map(|top| segments_below(top, whole))?;
        Some(composed_name(&below.join("/")).into_owned())
    }
}
