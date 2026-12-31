//! Who writes in which worktree at the moment, and the look taken each time that changes.
#![expect(
    clippy::disallowed_methods,
    reason = "the folder of the copies is Atlas's own"
)]

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::ffi::OsString;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use confined_files::{Durable, real_path, where_it_leads};
use hardened_git::KeptIndexes;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::files::{changed_since, folded, folds_names, is_there};
use crate::git::{Answer, Git, NoAnswer};
use crate::looks::{Changed, DISK_LAGS_BY, Known, Look, Looker};
use crate::merge;
use crate::step::{FileCopy, OfRequest, Step, StepFile, StepId, Untold, What};
use crate::step_log::{Limits, MERGES, STEPS, StepLog, lay_at, now_ms};

pub struct Settings {
    /// Atlas's own folder for these alone.
    pub folder: PathBuf,
    /// Where the indexes kept for the looks lie, which are Atlas's own as well.
    pub indexes: PathBuf,
    /// What Git starts from.
    pub environment: fn() -> Vec<(OsString, OsString)>,
    /// Whether the name of a file, from the top of its worktree, says that it may hold a secret.
    pub is_withheld: fn(&str) -> bool,
    pub limits: Limits,
}

/// What a call may write.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CallWrites {
    /// Whatever it wants, as a command does.
    Anything,
    /// These, as the call names them.
    These(Vec<PathBuf>),
}

/// The one desk of the app.
pub struct StepDesk {
    pub(crate) settings: Settings,
    indexes: KeptIndexes,
    folders: Mutex<HashMap<PathBuf, Arc<Mutex<Folder>>>>,
    /// By [`name_of`]. `None` where it cannot be written.
    logs: Mutex<HashMap<String, Option<SharedLog>>>,
}

pub(crate) type SharedLog = Arc<Mutex<StepLog>>;

pub(crate) fn locked<T>(of: &Mutex<T>) -> MutexGuard<'_, T> {
    of.lock().unwrap_or_else(PoisonError::into_inner)
}

/// One worktree somebody works in.
pub(crate) struct Folder {
    pub(crate) top: PathBuf,
    pub(crate) own_git: PathBuf,
    pub(crate) log: SharedLog,
    pub(crate) known: Known,
    open: BTreeMap<CallKey, OpenCall>,
    /// Since the last look, while a call is open.
    since: Option<Since>,
    pace: Pace,
    /// By a file and the sum of its bytes: the agent that was the first to leave it so, as far as looks
    /// said. `None` for anybody else.
    first_left_by: HashMap<(String, String), Option<Whose>>,
}

/// The task and its agent.
type Whose = (Uuid, String);

fn whose(of: Option<&OfRequest>) -> Option<Whose> {
    of.map(|of| (of.task, of.agent.clone()))
}

fn hash_of(copy: Option<&FileCopy>) -> Option<&String> {
    copy?.hash.as_ref()
}

/// States of files that are remembered while the app is open.
const MOST_STATES: usize = 200_000;

/// How long the last looks took. Where each takes too long nobody waits for the next for a while.
#[derive(Default)]
struct Pace {
    slow: u32,
    rests_until: Option<Instant>,
}

/// So many slow looks one after another, as a folder that Git has not seen before has one or two.
const SLOW_LOOKS: u32 = 3;
const RESTS_FOR: Duration = Duration::from_mins(5);

impl Pace {
    fn rests(&self) -> bool {
        self.rests_until.is_some_and(|until| Instant::now() < until)
    }

    fn took(&mut self, took: Duration) {
        if took <= WAITS_FOR {
            self.slow = 0;
            return;
        }
        self.slow += 1;
        if self.slow >= SLOW_LOOKS {
            self.rests_until = Some(Instant::now() + RESTS_FOR);
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
struct CallKey {
    talk: Uuid,
    call: String,
}

struct OpenCall {
    of: OfRequest,
    writes: BTreeSet<String>,
    may_write_anything: bool,
    runs: Runs,
    /// The person was asked, whether an answer was seen or not.
    was_asked: bool,
    /// What changed meanwhile in the spans before: the call may have written it once somebody answered unseen.
    maybe: BTreeSet<String>,
}

/// Whether an open call writes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Runs {
    Surely,
    /// The person is asked whether it may, and nobody saw an answer. Until then it writes nothing.
    IsAsked,
    /// They pressed one key that may have been the answer. Where the call ran in the end, it was.
    MayBe,
    /// They pressed more than one, so nobody can say from which of them on it ran.
    SinceNobodyKnows,
}

struct Since {
    /// `None` where Git did not say.
    look: Option<Look>,
    /// The call went before the look was taken.
    is_late: bool,
    /// Whether the person's work cannot be told from that of a call in it.
    is_unsure: bool,
    /// The same of these files alone.
    unsure: BTreeSet<String>,
    /// What the calls that ended in the meantime were given to write.
    ended: Vec<OpenCall>,
}

impl Folder {
    pub(crate) fn is_worked_in(&self) -> bool {
        !self.open.is_empty()
    }

    /// Whose calls write at the moment.
    fn requests(&self) -> BTreeSet<Uuid> {
        let runs = self.open.values();
        let runs = runs.filter(|call| call.runs != Runs::IsAsked);
        runs.map(|call| call.of.request).collect()
    }

    /// Whether `file` stands again as it stood before this agent touched it, as somebody else wrote it.
    fn is_brought_back(&self, steps: &[Step], of: Option<&OfRequest>, file: &StepFile) -> bool {
        let Some(now) = hash_of(file.after.as_ref()) else {
            return false;
        };
        if let Some(first) = self.first_left_by.get(&(file.path.clone(), now.clone())) {
            return *first != whose(of);
        }
        // From before the app was opened.
        for step in steps {
            for one in step.files.iter().filter(|one| one.path == file.path) {
                if hash_of(one.before.as_ref()) == Some(now) {
                    return true;
                }
                if hash_of(one.after.as_ref()) == Some(now) {
                    return whose(step.of()) != whose(of);
                }
            }
        }
        false
    }

    /// `ours` are what calls left for sure, by whose they are. All else that a look found is of others.
    fn remembers_states(&mut self, look: Option<&Look>, changed: Option<&Changed>, ours: &[Step]) {
        if self.first_left_by.len() > MOST_STATES {
            self.first_left_by.clear();
        }
        let mut left = |path: &str, hash: Option<&String>, by: Option<Whose>| {
            if let Some(hash) = hash {
                let state = (path.to_owned(), hash.clone());
                self.first_left_by.entry(state).or_insert(by);
            }
        };
        for file in changed.iter().flat_map(|changed| &changed.files) {
            left(&file.path, hash_of(file.before.as_ref()), None);
        }
        for step in ours {
            for file in &step.files {
                left(&file.path, hash_of(file.after.as_ref()), whose(step.of()));
            }
        }
        for (path, hash) in look.iter().flat_map(|look| look.copied()) {
            left(path, Some(hash), None);
        }
    }

    /// Whether a call is open that may not run. What it may have written stands in spans of its own, apart from
    /// that of the calls that ran.
    fn has_an_unsure_call(&self) -> bool {
        self.open.values().any(|call| call.runs != Runs::Surely)
    }
}

/// Why a span ends.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum TurnsOver {
    NowAndThen,
    /// The person may have let a call go then, in milliseconds since 1970. What was written since may be of
    /// either.
    MayHaveBeenAnswered(i64),
    /// The last call was over then. What it did not name and was written later is not its own.
    Ended(i64),
}

/// What became of a call.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum CallOver {
    Ended,
    /// Nobody was heard to say how.
    LeftOpen,
    NeverRan,
}

impl StepDesk {
    pub fn new(settings: Settings) -> Self {
        Self {
            indexes: KeptIndexes::inside(settings.indexes.clone()),
            settings,
            folders: Mutex::default(),
            logs: Mutex::default(),
        }
    }

    pub(crate) fn git<'a>(&'a self, top: &'a Path) -> Git<'a> {
        Git {
            top,
            environment: (self.settings.environment)(),
            kept: Some(&self.indexes),
        }
    }

    /// `None` for a folder of no repository, and where nothing can be kept.
    pub(crate) fn folder(&self, top: &Path) -> Option<Arc<Mutex<Folder>>> {
        let top = real_path(top).ok()?;
        if let Some(known) = locked(&self.folders).get(&top) {
            return Some(Arc::clone(known));
        }
        let (shared, own_git) = self.git(&top).folders().ok()?;
        let log = self.log_of(&shared)?;
        let folder = Folder {
            top: top.clone(),
            own_git,
            log,
            known: Known::default(),
            open: BTreeMap::new(),
            since: None,
            pace: Pace::default(),
            first_left_by: HashMap::new(),
        };
        let mut folders = locked(&self.folders);
        let folder = folders
            .entry(top)
            .or_insert_with(|| Arc::new(Mutex::new(folder)));
        Some(Arc::clone(folder))
    }

    /// `shared` is the Git folder of the repository.
    pub(crate) fn log_of(&self, shared: &Path) -> Option<SharedLog> {
        let name = name_of(shared)?;
        let mut logs = locked(&self.logs);
        if let Some(known) = logs.get(&name) {
            return known.clone();
        }
        let log = StepLog::open(&self.settings.folder.join(&name), self.settings.limits).ok();
        let log = log.map(|log| {
            log.lies_at(shared);
            Arc::new(Mutex::new(log))
        });
        logs.insert(name, log.clone());
        log
    }

    /// Lets go what is past its days, also of repositories that nobody opens any more.
    pub fn tidy(&self) {
        self.indexes.sweep();
        merge::sweep(&self.settings.folder.join(MERGES));
        let Ok(kept) = fs::read_dir(&self.settings.folder) else {
            return;
        };
        for entry in kept.flatten() {
            let name = entry.file_name();
            let open = name
                .to_str()
                .and_then(|name| locked(&self.logs).get(name).cloned());
            if let Some(log) = open {
                if let Some(log) = log {
                    locked(&log).keep_within();
                }
                continue;
            }
            if !entry.path().join(STEPS).is_file() {
                continue;
            }
            // Nobody opens it meanwhile.
            let logs = locked(&self.logs);
            if name.to_str().is_none_or(|name| logs.contains_key(name)) {
                continue;
            }
            if let Ok(log) = StepLog::open(&entry.path(), self.settings.limits)
                && log.is_empty()
            {
                drop(log);
                // It goes the next time where the disk did not let it.
                let _ = fs::remove_dir_all(entry.path());
            }
        }
    }

    /// Deletes all that is kept of the repository that `folder` is a worktree of, lies in or has in it, also
    /// where it lies there no more. One that `is_wanted` still says yes to, by its own folder, stays, unless
    /// that is `folder`.
    pub fn forget(&self, folder: &Path, is_wanted: &dyn Fn(&Path) -> bool) -> io::Result<()> {
        self.indexes.clear();
        let mut names = BTreeSet::new();
        let ways = [
            Some(folder.to_path_buf()),
            real_path(folder).ok(),
            where_it_leads(folder),
        ];
        let ways: BTreeSet<PathBuf> = ways.into_iter().flatten().collect();
        let mut goes = |shared: &Path, name: Option<String>| {
            let home = home_of(shared);
            if ways.iter().any(|way| way == home) || !is_wanted(home) {
                names.extend(name);
            }
        };
        // A worktree beside the repository says itself where that lies.
        if ways.iter().any(|way| way.join(".git").exists())
            && let Ok((shared, _)) = self.git(folder).folders()
        {
            goes(&shared, name_of(&shared));
        }
        let kept = match fs::read_dir(&self.settings.folder) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
            kept => kept?,
        };
        for entry in kept {
            let entry = entry?;
            let Some(shared) = lay_at(&entry.path()) else {
                continue;
            };
            let is_near =
                |way: &PathBuf| shared.starts_with(way) || way.starts_with(home_of(&shared));
            if ways.iter().any(is_near) {
                goes(&shared, entry.file_name().to_str().map(str::to_owned));
            }
        }
        names.iter().try_for_each(|name| self.removes(name))
    }

    /// The same of every repository.
    pub fn forget_all(&self) -> io::Result<()> {
        self.indexes.clear();
        let kept = match fs::read_dir(&self.settings.folder) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
            kept => kept?,
        };
        for entry in kept {
            if let Some(name) = entry?.file_name().to_str() {
                self.removes(name)?;
            }
        }
        Ok(())
    }

    fn removes(&self, name: &str) -> io::Result<()> {
        let mut folders = locked(&self.folders);
        let mut logs = locked(&self.logs);
        if let Some(Some(log)) = logs.remove(name) {
            // An agent that works there begins anew with its next call.
            folders.retain(|_, folder| {
                let folder = folder.try_lock();
                folder.is_ok_and(|folder| !Arc::ptr_eq(&folder.log, &log))
            });
        }
        match fs::remove_dir_all(self.settings.folder.join(name)) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
            _ => Ok(()),
        }
    }

    /// Every step of the repository that is still kept, the oldest first.
    pub fn steps(&self, shared: &Path) -> Vec<Step> {
        let log = self.log_of(shared);
        log.map_or_else(Vec::new, |log| {
            let mut log = locked(&log);
            log.keep_within();
            log.steps.clone()
        })
    }

    /// What a copy of the repository holds: `None` where none was made or it cannot be read any more.
    pub fn copied(&self, shared: &Path, copy: &FileCopy) -> Option<Vec<u8>> {
        let log = self.log_of(shared)?;
        let hash = copy.hash.as_deref()?;
        locked(&log).copies.get(hash).ok()
    }

    /// For the agent of `task` that begins to work in the worktree `folder`.
    pub fn watches(self: &Arc<Self>, task: Uuid, agent: &str, folder: &Path) -> WatchedTalk {
        WatchedTalk {
            desk: Arc::clone(self),
            folder: folder.to_path_buf(),
            talk: Uuid::new_v4(),
            of: OfRequest {
                task,
                agent: agent.to_owned(),
                request: Uuid::new_v4(),
                asked_at: now_ms(),
            },
        }
    }

    /// Has Git remember the worktree on a thread of its own, so that the first call waits for no long look.
    pub fn looks_ahead(self: &Arc<Self>, folder: &Path) {
        let (desk, folder) = (Arc::clone(self), folder.to_path_buf());
        // Without it the first call waits longer.
        let _ = std::thread::Builder::new()
            .name("agent steps".into())
            .spawn(move || {
                if let Some(folder) = desk.folder(&folder) {
                    let mut folder = locked(&folder);
                    if !folder.is_worked_in() {
                        let _ = desk.look(&mut folder, None);
                    }
                }
            });
    }

    fn look(&self, folder: &mut Folder, before: Option<&Look>) -> Option<Look> {
        if folder.pace.rests() {
            return None;
        }
        let began = Instant::now();
        let log = Arc::clone(&folder.log);
        let log = locked(&log);
        let looker = self.looker(&folder.top, &log);
        let look = looker.look(&mut folder.known, before).ok();
        folder.pace.took(began.elapsed());
        look
    }

    fn looker<'a>(&'a self, top: &'a Path, log: &'a StepLog) -> Looker<'a> {
        Looker {
            git: self.git(top),
            copies: &log.copies,
            is_withheld: &self.settings.is_withheld,
        }
    }

    /// Settles what changed since the last look. The next span begins with this one.
    fn turn_over(&self, folder: &mut Folder, why: TurnsOver) {
        let at = now_ms();
        let mut since = folder.since.take();
        let before = since.as_ref().and_then(|since| since.look.as_ref());
        let mut look = self.look(folder, before);
        let mut unsure = BTreeSet::new();
        if let Some(since) = &mut since {
            let changed = self.changed(folder, since, look.as_mut());
            if let Ok(changed) = &changed {
                let top = &folder.top;
                let late = |at: i64| {
                    let names = changed.names();
                    let is_late = move |name: &&str| changed_since(top, name, at);
                    names.filter(is_late).map(str::to_owned)
                };
                match why {
                    TurnsOver::NowAndThen => {}
                    TurnsOver::MayHaveBeenAnswered(at) => {
                        unsure.extend(late(at - DISK_LAGS_BY));
                    }
                    TurnsOver::Ended(at) => {
                        let named = |name: &String| {
                            since.ended.iter().any(|call| call.writes.contains(name))
                        };
                        // One that is gone tells no time, and an undo only makes it again.
                        let is_there = |name: &String| is_there(&top.join(name));
                        let late = late(at + 1).filter(|name| is_there(name) && !named(name));
                        let late: Vec<String> = late.collect();
                        since.unsure.extend(late);
                    }
                }
            }
            if let Ok(changed) = &changed {
                let asked = folder.open.values_mut();
                for call in asked.filter(|call| call.runs == Runs::IsAsked) {
                    call.maybe.extend(changed.names().map(str::to_owned));
                }
            }
            let branch = look.as_ref().and_then(|look| look.differs.branch.clone());
            let steps = steps_of(folder, since, changed.as_ref().ok(), branch.as_ref(), at);
            let mut steps = steps;
            let log = Arc::clone(&folder.log);
            let mut log = locked(&log);
            for step in &mut steps {
                let files = std::mem::take(&mut step.files).into_iter();
                let (back, ours): (Vec<StepFile>, Vec<StepFile>) =
                    files.partition(|file| folder.is_brought_back(&log.steps, step.of(), file));
                step.files = ours;
                let back = back.into_iter().map(|file| file.path);
                step.untold.unsure.extend(back);
            }
            folder.remembers_states(look.as_ref(), changed.as_ref().ok(), &steps);
            for step in steps {
                if log.add(step.clone(), Durable::No).is_err() {
                    // The agent goes on, and until Atlas is closed the page names what it wrote.
                    log.steps.push(step.without_a_way_back());
                }
            }
        }
        folder.remembers_states(look.as_ref(), None, &[]);
        folder.since = Some(Since {
            is_unsure: matches!(why, TurnsOver::MayHaveBeenAnswered(_)) && look.is_none(),
            look,
            is_late: false,
            unsure,
            ended: Vec::new(),
        });
    }

    fn changed(
        &self,
        folder: &mut Folder,
        since: &Since,
        look: Option<&mut Look>,
    ) -> Answer<Changed> {
        let (Some(before), Some(after)) = (&since.look, look) else {
            return Err(NoAnswer);
        };
        let log = Arc::clone(&folder.log);
        let log = locked(&log);
        let looker = self.looker(&folder.top, &log);
        looker.changed(before, after, &mut folder.known)
    }
}

/// A step for each request whose calls ran in the span. `changed` is `None` where Git did not say.
fn steps_of(
    folder: &Folder,
    since: &Since,
    changed: Option<&Changed>,
    branch: Option<&String>,
    at: i64,
) -> Vec<Step> {
    let open = folder.open.values();
    let open = open.filter(|call| call.runs != Runs::IsAsked);
    let calls: Vec<&OpenCall> = open.chain(&since.ended).collect();
    let requests: BTreeMap<Uuid, &OfRequest> = calls
        .iter()
        .map(|call| (call.of.request, &call.of))
        .collect();
    let span = Span {
        calls: &calls,
        since,
        spelled: changed
            .filter(|_| folds_names(&folder.top))
            .map_or_else(HashMap::new, |changed| spelled(&calls, changed)),
    };
    let steps = requests.values().map(|of| {
        let (files, untold) = match changed {
            Some(changed) => span.share_of(of, changed),
            None => (Vec::new(), Untold::default()),
        };
        let mut untold = untold;
        if changed.is_none() || since.is_late {
            span.names_what_was_not_seen(of, &mut untold);
        }
        Step {
            id: StepId::new(),
            what: What::Work { of: (*of).clone() },
            folder: folder.top.clone(),
            branch: branch.cloned(),
            ended_at: at,
            files,
            untold,
        }
    });
    steps.filter(|step| !step.is_nothing()).collect()
}

/// The names that calls gave in letters of another case or in other pieces, by how Git spells them.
fn spelled(calls: &[&OpenCall], changed: &Changed) -> HashMap<String, String> {
    let names = changed.names().map(|name| (folded(name), name));
    let names: HashMap<String, &str> = names.collect();
    let given = calls.iter().flat_map(|call| &call.writes);
    given
        .filter_map(|given| {
            let as_git = names.get(&folded(given))?;
            Some((given.clone(), (*as_git).to_owned()))
        })
        .collect()
}

/// The calls that ran since the last look.
struct Span<'a> {
    calls: &'a [&'a OpenCall],
    since: &'a Since,
    spelled: HashMap<String, String>,
}

impl Span<'_> {
    fn of<'a>(&'a self, of: &'a OfRequest, ours: bool) -> impl Iterator<Item = &'a OpenCall> {
        let calls = self.calls.iter().copied();
        calls.filter(move |call| (call.of.request == of.request) == ours)
    }

    fn names(&self, call: &OpenCall, path: &str) -> bool {
        let as_git = |given: &String| self.spelled.get(given).is_some_and(|one| one == path);
        call.writes.contains(path) || call.writes.iter().any(as_git)
    }

    fn may_write(&self, call: &OpenCall, path: &str) -> bool {
        call.may_write_anything || self.names(call, path)
    }

    /// Which of the changes are of this request.
    fn share_of(&self, of: &OfRequest, changed: &Changed) -> (Vec<StepFile>, Untold) {
        let mut files = Vec::new();
        let mut untold = Untold::default();
        for file in &changed.files {
            let path = &*file.path;
            let mut ours = self.of(of, true).filter(|call| self.may_write(call, path));
            let Some(first) = ours.next() else {
                // Neither this agent nor anybody else who is known: the person did it.
                continue;
            };
            let runs = |call: &OpenCall| call.runs == Runs::Surely;
            let is_sure = runs(first) || ours.any(runs);
            let is_named = self.of(of, true).any(|call| self.names(call, path));
            let others_too = self
                .of(of, false)
                .any(|call| self.names(call, path) || (call.may_write_anything && !is_named));
            let since = self.since;
            if others_too {
                untold.of_others_too.push(path.to_owned());
            } else if !is_sure || since.is_late || since.is_unsure || since.unsure.contains(path) {
                untold.unsure.push(path.to_owned());
            } else {
                files.push(file.clone());
            }
        }
        let is_ours = |path: &&String| self.of(of, true).any(|call| self.may_write(call, path));
        // Those that changed as the person answered, and not again.
        let as_answered = self.since.unsure.iter();
        let is_told = |path: &&String| changed.files.iter().any(|file| file.path == **path);
        let as_answered = as_answered.filter(|path| !is_told(path));
        let unsure = changed.unsure.iter().chain(as_answered);
        untold.unsure.extend(unsure.filter(is_ours).cloned());
        untold
            .was_there
            .extend(changed.was_there.iter().filter(is_ours).cloned());
        if self.of(of, true).any(|call| call.may_write_anything) {
            untold.secret_names = changed.secret_names;
            untold.from_git = changed.from_git;
        }
        (files, untold)
    }

    /// Nobody looked in time. What the calls named is known all the same.
    fn names_what_was_not_seen(&self, of: &OfRequest, untold: &mut Untold) {
        for call in self.of(of, true) {
            untold.not_seen += u64::from(call.may_write_anything);
            for path in &call.writes {
                if !untold.unsure.contains(path) && !untold.of_others_too.contains(path) {
                    untold.unsure.push(path.clone());
                }
            }
        }
    }
}

/// The talk of one agent in one worktree. Dropped, it is as [`Self::ends`].
pub struct WatchedTalk {
    desk: Arc<StepDesk>,
    folder: PathBuf,
    talk: Uuid,
    of: OfRequest,
}

/// A call that waited longer went on without its look.
const WAITS_FOR: Duration = Duration::from_millis(1_800);

impl WatchedTalk {
    fn watched(&self) -> Option<Arc<Mutex<Folder>>> {
        self.desk.folder(&self.folder)
    }

    fn key(&self, call: &str) -> CallKey {
        CallKey {
            talk: self.talk,
            call: call.to_owned(),
        }
    }

    /// What the agent does from now on is of the request that is answered.
    pub fn asked(&mut self, at: i64) -> Uuid {
        self.of.request = Uuid::new_v4();
        self.of.asked_at = at;
        self.of.request
    }

    /// `call` waits until this returns.
    pub fn before(&self, call: &str, writes: &CallWrites) {
        let began = Instant::now();
        self.opens(call, writes);
        if began.elapsed() > WAITS_FOR {
            self.went_without(call);
        }
    }

    /// `call` went on before anybody looked.
    pub fn went_without(&self, call: &str) {
        let Some(folder) = self.watched() else {
            return;
        };
        let mut folder = locked(&folder);
        if folder.open.contains_key(&self.key(call))
            && let Some(since) = &mut folder.since
        {
            since.is_late = true;
        }
    }

    fn opens(&self, call: &str, writes: &CallWrites) {
        let Some(folder) = self.watched() else {
            return;
        };
        let mut folder = locked(&folder);
        let opens = OpenCall {
            of: self.of.clone(),
            may_write_anything: *writes == CallWrites::Anything,
            runs: Runs::Surely,
            was_asked: false,
            maybe: BTreeSet::new(),
            writes: match writes {
                CallWrites::Anything => BTreeSet::new(),
                CallWrites::These(files) => files
                    .iter()
                    .filter_map(|file| below(&folder.top, &self.folder.join(file)))
                    .collect(),
            },
        };
        // A span has the calls of one request alone, or of all that ran at once.
        if folder.has_an_unsure_call() || folder.requests() != BTreeSet::from([self.of.request]) {
            self.desk.turn_over(&mut folder, TurnsOver::NowAndThen);
        }
        folder.open.insert(self.key(call), opens);
    }

    /// The program asks the person whether `call` may run, or one of the open ones where that is not known.
    /// What is written until the answer is not the agent's.
    pub fn asks(&self, call: Option<&str>) {
        let Some(folder) = self.watched() else {
            return;
        };
        let mut folder = locked(&folder);
        if let Some(call) = call.and_then(|call| folder.open.get_mut(&self.key(call))) {
            (call.runs, call.was_asked) = (Runs::IsAsked, true);
            return;
        }
        let ours = folder.open.iter_mut();
        for (_, call) in ours.filter(|(key, _)| key.talk == self.talk) {
            (call.runs, call.was_asked) = (Runs::SinceNobodyKnows, true);
        }
        if let Some(since) = &mut folder.since {
            since.is_unsure = true;
        }
    }

    /// The person let `call` go, or whichever was asked about, and it waits until this returns.
    pub fn goes_on(&self, call: Option<&str>) {
        self.moves(call, None);
    }

    /// At `at`, in milliseconds since 1970, they pressed a key that may have let `call` go, or whichever was
    /// asked about. It may run already, and just as well wait for the answer still.
    pub fn may_go_on(&self, call: Option<&str>, at: i64) {
        self.moves(call, Some(at));
    }

    fn moves(&self, call: Option<&str>, answered: Option<i64>) {
        let Some(folder) = self.watched() else {
            return;
        };
        let mut folder = locked(&folder);
        let is_it = |(key, open): &(&CallKey, &OpenCall)| {
            key.talk == self.talk
                && open.runs != Runs::Surely
                && call.is_none_or(|call| call == key.call)
        };
        let asked = folder.open.iter().filter(is_it).map(|(key, _)| key.clone());
        let asked: Vec<CallKey> = asked.collect();
        let is_first = |key: &CallKey| {
            let call = folder.open.get(key);
            answered.is_none() || call.is_some_and(|call| call.runs == Runs::IsAsked)
        };
        if !asked.iter().any(is_first) {
            for key in asked {
                if let Some(call) = folder.open.get_mut(&key) {
                    call.runs = Runs::SinceNobodyKnows;
                }
            }
            return;
        }
        let began = Instant::now();
        let why = answered.map_or(TurnsOver::NowAndThen, TurnsOver::MayHaveBeenAnswered);
        self.desk.turn_over(&mut folder, why);
        for key in asked {
            if let Some(call) = folder.open.get_mut(&key) {
                call.runs = match (answered, call.runs) {
                    (None, _) => Runs::Surely,
                    (Some(_), Runs::IsAsked) => Runs::MayBe,
                    (Some(_), _) => Runs::SinceNobodyKnows,
                };
                call.maybe.clear();
            }
        }
        if answered.is_none()
            && began.elapsed() > WAITS_FOR
            && let Some(since) = &mut folder.since
        {
            since.is_late = true;
        }
    }

    pub fn ended(&self, call: &str) {
        self.closes_one(call, CallOver::Ended);
    }

    /// It was refused, so nothing that was written is its own.
    pub fn never_ran(&self, call: &str) {
        self.closes_one(call, CallOver::NeverRan);
    }

    fn closes_one(&self, call: &str, how: CallOver) {
        let at = now_ms();
        if let Some(folder) = self.watched() {
            self.closes(&mut locked(&folder), &[self.key(call)], how, at);
        }
    }

    /// The agent stopped or left, and with it every call that is open.
    pub fn ends(&self) {
        let Some(folder) = self.watched() else {
            return;
        };
        let mut folder = locked(&folder);
        let open = folder.open.keys().filter(|key| key.talk == self.talk);
        let open: Vec<CallKey> = open.cloned().collect();
        self.closes(&mut folder, &open, CallOver::LeftOpen, now_ms());
    }

    fn closes(&self, folder: &mut Folder, calls: &[CallKey], how: CallOver, at: i64) {
        let before = folder.requests();
        let over: Vec<OpenCall> = calls
            .iter()
            .filter_map(|call| folder.open.remove(call))
            .collect();
        if over.is_empty() {
            return;
        }
        let may_have_run = |call: &OpenCall| match how {
            CallOver::Ended => true,
            // One that was asked about last waits for no answer any more.
            CallOver::LeftOpen => call.runs != Runs::IsAsked,
            CallOver::NeverRan => false,
        };
        let mut ran: Vec<OpenCall> = over.into_iter().filter(may_have_run).collect();
        for call in &mut ran {
            if how == CallOver::LeftOpen && call.was_asked {
                // A no in the terminal is told of by nothing, so it may have been that.
                call.runs = Runs::SinceNobodyKnows;
            } else if call.runs == Runs::MayBe {
                call.runs = Runs::Surely;
            }
        }
        let is_unsure = ran.iter().any(|call| call.runs != Runs::Surely);
        let mut is_written_in = false;
        if let Some(since) = &mut folder.since {
            since
                .unsure
                .extend(ran.iter().flat_map(|call| call.maybe.clone()));
            since.ended.extend(ran);
            is_written_in = !since.ended.is_empty();
        }
        let is_over = folder.open.is_empty();
        let is_apart = folder.has_an_unsure_call() || folder.requests() != before;
        if (is_over && is_written_in) || is_unsure || (!is_over && is_apart) {
            // Where another call runs on, it may have written what is late.
            let why = if is_over {
                TurnsOver::Ended(at)
            } else {
                TurnsOver::NowAndThen
            };
            self.desk.turn_over(folder, why);
        }
        if folder.open.is_empty() {
            folder.since = None;
        }
    }
}

impl Drop for WatchedTalk {
    fn drop(&mut self) {
        self.ends();
    }
}

/// The folder in which the steps of a repository are kept, by the Git folder that its worktrees share.
fn name_of(shared: &Path) -> Option<String> {
    let shared = real_path(shared).ok()?;
    let hash = Sha256::digest(shared.as_os_str().as_encoded_bytes());
    Some(
        hash.iter()
            .take(8)
            .map(|byte| format!("{byte:02x}"))
            .collect(),
    )
}

/// The folder of the repository, by the Git folder that its worktrees share.
fn home_of(shared: &Path) -> &Path {
    let home = shared.parent().filter(|_| shared.ends_with(".git"));
    home.unwrap_or(shared)
}

/// The name of `path` from the top of the worktree. `None` for one that lies elsewhere.
fn below(top: &Path, path: &Path) -> Option<String> {
    let leads = where_it_leads(path.parent()?)?.join(path.file_name()?);
    let below = leads.strip_prefix(top).ok()?;
    let parts: Option<Vec<&str>> = below.iter().map(std::ffi::OsStr::to_str).collect();
    Some(parts?.join("/"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nobody_waits_for_a_look_where_each_one_took_too_long() {
        let (slow, quick) = (WAITS_FOR * 2, WAITS_FOR / 2);
        let mut pace = Pace::default();
        for took in [slow, slow, quick, slow, slow] {
            pace.took(took);
            assert!(
                !pace.rests(),
                "a folder that Git has not seen is slow once or twice"
            );
        }
        pace.took(slow);
        assert!(pace.rests());
    }
}
