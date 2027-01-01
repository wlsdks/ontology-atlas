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

use crate::files::{changed_at, changed_since, folded, folds_names};
use crate::git::{Answer, Git, NoAnswer};
use crate::looks::{Changed, DISK_LAGS_BY, Known, Look, Looker};
use crate::merge;
use crate::step::{FileCopy, OfRequest, Step, StepFile, StepId, Untold, What};
use crate::step_log::{Limits, MERGES, STEPS, StepLog, lay_at, now_ms};
use crate::waits::{Heard, MayBeOf, Waits};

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
    pub(crate) first_left_by: HashMap<(String, String), Option<Whose>>,
    /// The changes of calls that were not heard to end yet.
    pub(crate) waiting: Vec<Waits>,
}

/// The task and its agent.
pub(crate) type Whose = (Uuid, String);

fn whose(of: Option<&OfRequest>) -> Option<Whose> {
    of.map(OfRequest::whose)
}

pub(crate) fn hash_of(copy: Option<&FileCopy>) -> Option<&String> {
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
pub(crate) struct CallKey {
    talk: Uuid,
    call: String,
}

struct OpenCall {
    of: OfRequest,
    writes: BTreeSet<String>,
    may_write_anything: bool,
    runs: Runs,
    /// In milliseconds since 1970. `None` while nobody was heard to say so.
    ended_at: Option<i64>,
    /// What changed meanwhile in the spans before: the call may have written it once somebody answered unseen.
    maybe: BTreeSet<String>,
}

/// Whether an open call writes, as far as was heard. That it did is known once it ends.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Runs {
    AsToldOf,
    /// The person is asked whether it may, and nobody saw an answer. Until then it writes nothing.
    IsAsked,
    /// They pressed one key that may have been the answer. Where the call ran in the end, it was.
    MayBe,
    /// They pressed more than one, so nobody can say from which of them on it ran. Or it was never heard to
    /// end, as one that a rule or a hook stopped.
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
    ended: Vec<(CallKey, OpenCall)>,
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
    fn stood_so(&self, steps: &[Step], of: Option<&OfRequest>, file: &StepFile) -> StoodSo {
        let Some(now) = hash_of(file.after.as_ref()) else {
            return StoodSo::Never;
        };
        if let Some(first) = self.first_left_by.get(&(file.path.clone(), now.clone())) {
            return if *first == whose(of) {
                StoodSo::Never
            } else {
                StoodSo::Here
            };
        }
        // From before the app was opened, and of the other worktrees.
        let mut stood = StoodSo::Never;
        for step in steps {
            for one in step.files.iter().filter(|one| one.path == file.path) {
                let is_of_before = hash_of(one.before.as_ref()) == Some(now);
                if !is_of_before && hash_of(one.after.as_ref()) != Some(now) {
                    continue;
                }
                if !is_of_before && whose(step.of()) == whose(of) {
                    return stood;
                }
                if step.folder == self.top {
                    return StoodSo::Here;
                }
                stood = StoodSo::Elsewhere;
            }
        }
        stood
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
        self.open.values().any(|call| call.runs != Runs::AsToldOf)
    }

    /// Whether the last look began after `at`, in milliseconds since 1970, and no call ended since.
    fn has_looked_since(&self, at: i64) -> bool {
        self.since.as_ref().is_some_and(|since| {
            let look = since.look.as_ref();
            since.ended.is_empty() && look.is_some_and(|look| look.at > at)
        })
    }

    /// One that nobody can say to have run until now has written nothing that is its own for sure.
    fn is_now(&mut self, key: &CallKey, runs: Runs) {
        if let Some(call) = self.open.get_mut(key) {
            call.runs = runs;
        }
        if matches!(runs, Runs::IsAsked | Runs::SinceNobodyKnows) {
            self.hears(key, Heard::Nothing);
        }
    }

    fn hears(&mut self, key: &CallKey, heard: Heard) {
        let log = Arc::clone(&self.log);
        self.hears_of(key, heard, &mut locked(&log));
    }
}

/// Where somebody else was seen to have a file as it stands now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum StoodSo {
    Never,
    Here,
    /// Only in other worktrees. They share the stashes and branches, so a command may have fetched it.
    Elsewhere,
}

/// Why a span ends.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum TurnsOver {
    NowAndThen,
    /// The person may have let a call go then, in milliseconds since 1970. What was written since may be of
    /// either.
    MayHaveBeenAnswered(i64),
    /// A call waits, and goes at this time whether the look is done or not.
    BeforeACall(Instant),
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
            waiting: Vec::new(),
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
        let log = log.map(|mut log| {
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
                    if !folder.is_worked_in()
                        && let Some(look) = desk.look(&mut folder, None)
                    {
                        let _ = desk.names_what_went(&mut folder, &look.homes);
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
            if matches!(why, TurnsOver::BeforeACall(until) if Instant::now() > until) {
                since.is_unsure = true;
            }
            let changed = self.changed(folder, since, look.as_mut());
            if let (Ok(changed), TurnsOver::MayHaveBeenAnswered(at)) = (&changed, why) {
                let is_late = |name: &&str| changed_since(&folder.top, name, at - DISK_LAGS_BY);
                unsure.extend(changed.names().filter(is_late).map(str::to_owned));
            }
            if let Ok(changed) = &changed {
                let asked = folder.open.values_mut();
                for call in asked.filter(|call| call.runs == Runs::IsAsked) {
                    call.maybe.extend(changed.names().map(str::to_owned));
                }
            }
            let branch = look.as_ref().and_then(|look| look.differs.branch.clone());
            let steps = steps_of(folder, since, changed.as_ref().ok(), branch.as_ref(), at);
            writes_down(folder, look.as_ref(), changed.as_ref().ok(), steps);
        }
        if let Some(look) = &look {
            // An undo asks once more.
            let _ = self.names_what_went(folder, &look.homes);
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

/// Whether an undo of the change takes no line out of the file.
pub(crate) fn only_takes_out(log: &StepLog, file: &StepFile) -> bool {
    let held = |copy: &Option<FileCopy>| log.held(copy.as_ref());
    let (Ok(before), Ok(after)) = (held(&file.before), held(&file.after)) else {
        return false;
    };
    let (Some(before), Some(after)) = (before.bytes(), after.bytes()) else {
        return false;
    };
    let mut lines: HashMap<&[u8], usize> = HashMap::new();
    for line in before.split(|byte| *byte == b'\n') {
        *lines.entry(line).or_default() += 1;
    }
    after.split(|byte| *byte == b'\n').all(|line| {
        let left = lines.get_mut(line).filter(|left| **left > 0);
        left.map(|left| *left -= 1).is_some()
    })
}

/// What is written down of a step now, what of it waits for the end of a call, and the files that no call but
/// one that named them may have written.
type StepSoFar = (Step, Vec<(StepFile, MayBeOf)>, BTreeSet<String>);

fn writes_down(
    folder: &mut Folder,
    look: Option<&Look>,
    changed: Option<&Changed>,
    mut steps: Vec<StepSoFar>,
) {
    let log = Arc::clone(&folder.log);
    let mut log = locked(&log);
    let mut wait = Vec::new();
    // A call that names a file is given its text by the agent, and fetches it from nowhere.
    let is_back =
        |log: &StepLog, of: Option<&OfRequest>, file: &mut StepFile, named: &BTreeSet<String>| {
            let stood = folder.stood_so(&log.steps, of, file);
            if stood == StoodSo::Never || only_takes_out(log, file) {
                return false;
            }
            file.is_elsewhere_too = stood == StoodSo::Elsewhere && named.contains(&file.path);
            !file.is_elsewhere_too
        };
    for (step, waiting, named) in &mut steps {
        let mut back = Vec::new();
        for mut file in std::mem::take(&mut step.files) {
            if is_back(&log, step.of(), &mut file, named) {
                back.push(file);
            } else {
                step.files.push(file);
            }
        }
        let back = back.into_iter().map(|file| file.path);
        step.untold.unsure.extend(back);
        for (mut file, by) in std::mem::take(waiting) {
            if is_back(&log, step.of(), &mut file, named) {
                continue;
            }
            let hash = hash_of(file.after.as_ref()).cloned();
            let state = hash.map(|hash| (file.path.clone(), hash));
            let is_first = state.is_some_and(|state| !folder.first_left_by.contains_key(&state));
            let changed_at = changed_at(&folder.top, &file.path);
            wait.push(Waits::new(step.id, file, by, changed_at, is_first));
        }
    }
    let steps: Vec<Step> = steps.into_iter().map(|(step, ..)| step).collect();
    folder.remembers_states(look, changed, &steps);
    folder.waiting.extend(wait);
    for step in steps {
        if log.add(step.clone(), Durable::No).is_err() {
            // The agent goes on, and until Atlas is closed the page names what it wrote.
            log.steps.push(step.without_a_way_back());
        }
    }
}

/// A step for each request whose calls ran in the span. `changed` is `None` where Git did not say.
fn steps_of(
    folder: &Folder,
    since: &Since,
    changed: Option<&Changed>,
    branch: Option<&String>,
    at: i64,
) -> Vec<StepSoFar> {
    let open = folder.open.iter();
    let open = open.filter(|(_, call)| call.runs != Runs::IsAsked);
    let ended = since.ended.iter().map(|(key, call)| (key, call));
    let all: Vec<(&CallKey, &OpenCall)> = open.chain(ended).collect();
    let calls: Vec<&OpenCall> = all.iter().map(|(_, call)| *call).collect();
    let requests: BTreeMap<Uuid, &OfRequest> = calls
        .iter()
        .map(|call| (call.of.request, &call.of))
        .collect();
    let span = Span {
        calls: &all,
        top: &folder.top,
        since,
        spelled: changed
            .filter(|_| folds_names(&folder.top))
            .map_or_else(HashMap::new, |changed| spelled(&calls, changed)),
    };
    let steps = requests.values().map(|of| {
        let Share {
            files,
            waiting,
            named_alone,
            mut untold,
        } = changed.map_or_else(Share::default, |changed| span.share_of(of, changed));
        if changed.is_none() || since.is_late {
            span.names_what_was_not_seen(of, &mut untold);
        }
        let step = Step {
            id: StepId::new(),
            what: What::Work { of: (*of).clone() },
            folder: folder.top.clone(),
            branch: branch.cloned(),
            ended_at: at,
            files,
            untold,
        };
        (step, waiting, named_alone)
    });
    steps.filter(|(step, ..)| !step.is_nothing()).collect()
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
    calls: &'a [(&'a CallKey, &'a OpenCall)],
    top: &'a Path,
    since: &'a Since,
    spelled: HashMap<String, String>,
}

/// What of a span is of one request.
#[derive(Default)]
struct Share {
    files: Vec<StepFile>,
    /// Named as unsure until the calls that may have written them end.
    waiting: Vec<(StepFile, MayBeOf)>,
    /// Those that no call but one that named them may have written.
    named_alone: BTreeSet<String>,
    untold: Untold,
}

impl Span<'_> {
    fn of<'a>(&'a self, of: &'a OfRequest, ours: bool) -> impl Iterator<Item = &'a OpenCall> {
        let calls = self.calls.iter().map(|(_, call)| *call);
        calls.filter(move |call| (call.of.request == of.request) == ours)
    }

    /// Whether the call was not over when the file was written last. One that names it wrote it all the same.
    fn was_there(&self, call: &OpenCall, path: &str) -> bool {
        let Some(at) = changed_at(self.top, path) else {
            return true;
        };
        self.names(call, path) || call.ended_at.is_none_or(|end| at <= end)
    }

    fn names(&self, call: &OpenCall, path: &str) -> bool {
        let as_git = |given: &String| self.spelled.get(given).is_some_and(|one| one == path);
        call.writes.contains(path) || call.writes.iter().any(as_git)
    }

    fn has_a_command(&self) -> bool {
        self.calls.iter().any(|(_, call)| call.may_write_anything)
    }

    fn may_write(&self, call: &OpenCall, path: &str) -> bool {
        call.may_write_anything || self.names(call, path)
    }

    /// Which of the changes are of this request.
    fn share_of(&self, of: &OfRequest, changed: &Changed) -> Share {
        let Share {
            mut files,
            mut waiting,
            mut named_alone,
            mut untold,
        } = Share::default();
        for file in &changed.files {
            let path = &*file.path;
            let ours = self
                .calls
                .iter()
                .filter(|(_, call)| call.of.request == of.request && self.may_write(call, path));
            let ours: Vec<&(&CallKey, &OpenCall)> = ours.collect();
            if ours.is_empty() {
                // Neither this agent nor anybody else who is known: the person did it.
                continue;
            }
            let is_named = self.of(of, true).any(|call| self.names(call, path));
            if is_named && !self.has_a_command() {
                named_alone.insert(path.to_owned());
            }
            let others_too = self
                .of(of, false)
                .any(|call| self.names(call, path) || (call.may_write_anything && !is_named));
            let there = ours
                .iter()
                .copied()
                .filter(|(_, call)| self.was_there(call, path));
            let (over, open): (Vec<_>, Vec<_>) =
                there.partition(|(_, call)| call.ended_at.is_some());
            let is_written = over.iter().any(|(_, call)| call.runs == Runs::AsToldOf);
            let may_be_of = open
                .into_iter()
                .filter(|(_, call)| matches!(call.runs, Runs::AsToldOf | Runs::MayBe))
                .map(|(key, call)| ((*key).clone(), self.names(call, path)));
            let may_be_of: MayBeOf = may_be_of.collect();
            let since = self.since;
            if others_too {
                untold.of_others_too.push(path.to_owned());
            } else if since.is_late || since.is_unsure || since.unsure.contains(path) {
                untold.unsure.push(path.to_owned());
            } else if is_written {
                files.push(file.clone());
            } else {
                untold.unsure.push(path.to_owned());
                if !may_be_of.is_empty() {
                    waiting.push((file.clone(), may_be_of));
                }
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
        Share {
            files,
            waiting,
            named_alone,
            untold,
        }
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
        self.before_one_heard(call, writes, now_ms());
    }

    /// The same of a call that was told of at `heard`, in milliseconds since 1970.
    pub fn before_one_heard(&self, call: &str, writes: &CallWrites, heard: i64) {
        let began = Instant::now();
        self.opens(call, writes, heard, began + WAITS_FOR);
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

    /// Calls that begin or end at once need one look between them, so none is taken where the last began after
    /// this one was `heard`.
    fn opens(&self, call: &str, writes: &CallWrites, heard: i64, until: Instant) {
        let Some(folder) = self.watched() else {
            return;
        };
        let mut folder = locked(&folder);
        // A span has the calls of one request alone, or of all that ran at once. And of one that is open
        // nobody knows whether it runs, so what changed until now is its own at most.
        let is_apart =
            folder.has_an_unsure_call() || folder.requests() != BTreeSet::from([self.of.request]);
        if is_apart || !folder.has_looked_since(heard) {
            self.desk
                .turn_over(&mut folder, TurnsOver::BeforeACall(until));
        }
        let opens = OpenCall {
            of: self.of.clone(),
            may_write_anything: *writes == CallWrites::Anything,
            runs: Runs::AsToldOf,
            ended_at: None,
            maybe: BTreeSet::new(),
            writes: match writes {
                CallWrites::Anything => BTreeSet::new(),
                CallWrites::These(files) => files
                    .iter()
                    .filter_map(|file| below(&folder.top, &self.folder.join(file)))
                    .collect(),
            },
        };
        folder.open.insert(self.key(call), opens);
    }

    /// The program asks the person whether `call` may run, or one of the open ones where that is not known.
    /// What is written until the answer is not the agent's.
    pub fn asks(&self, call: Option<&str>) {
        let Some(folder) = self.watched() else {
            return;
        };
        let mut folder = locked(&folder);
        if let Some(key) = call.map(|call| self.key(call))
            && folder.open.contains_key(&key)
        {
            folder.is_now(&key, Runs::IsAsked);
            return;
        }
        for key in self.open_in(&folder) {
            folder.is_now(&key, Runs::SinceNobodyKnows);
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
                && open.runs != Runs::AsToldOf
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
                folder.is_now(&key, Runs::SinceNobodyKnows);
            }
            return;
        }
        let began = Instant::now();
        let why = answered.map_or(TurnsOver::NowAndThen, TurnsOver::MayHaveBeenAnswered);
        self.desk.turn_over(&mut folder, why);
        for key in asked {
            let Some(call) = folder.open.get_mut(&key) else {
                continue;
            };
            call.maybe.clear();
            let had = call.runs;
            if answered.is_none() {
                // It waited until now, whatever a key before may have been.
                folder.hears(&key, Heard::Nothing);
            }
            let runs = match (answered, had) {
                (None, _) => Runs::AsToldOf,
                (Some(_), Runs::IsAsked) => Runs::MayBe,
                (Some(_), _) => Runs::SinceNobodyKnows,
            };
            folder.is_now(&key, runs);
        }
        if answered.is_none()
            && began.elapsed() > WAITS_FOR
            && let Some(since) = &mut folder.since
        {
            since.is_late = true;
        }
    }

    pub fn ended(&self, call: &str) {
        self.ended_at(call, now_ms());
    }

    /// `at` is when that was heard, in milliseconds since 1970.
    pub fn ended_at(&self, call: &str, at: i64) {
        self.closes_one(call, CallOver::Ended, at);
    }

    /// It was refused, so nothing that was written is its own.
    pub fn never_ran(&self, call: &str) {
        self.closes_one(call, CallOver::NeverRan, now_ms());
    }

    /// It is over, and nobody says whether it wrote anything.
    pub fn may_have_run(&self, call: &str) {
        self.closes_one(call, CallOver::LeftOpen, now_ms());
    }

    fn closes_one(&self, call: &str, how: CallOver, at: i64) {
        if let Some(folder) = self.watched() {
            self.closes(&mut locked(&folder), &[self.key(call)], how, at);
        }
    }

    fn open_in(&self, folder: &Folder) -> Vec<CallKey> {
        let ours = folder.open.keys().filter(|key| key.talk == self.talk);
        ours.cloned().collect()
    }

    /// The agent stopped or left, and with it every call that is open.
    pub fn ends(&self) {
        if let Some(folder) = self.watched() {
            let mut folder = locked(&folder);
            let open = self.open_in(&folder);
            self.closes(&mut folder, &open, CallOver::LeftOpen, now_ms());
        }
    }

    fn closes(&self, folder: &mut Folder, calls: &[CallKey], how: CallOver, at: i64) {
        let before = folder.requests();
        let over: Vec<(CallKey, OpenCall)> = calls
            .iter()
            .filter_map(|key| folder.open.remove_entry(key))
            .collect();
        if over.is_empty() {
            return;
        }
        let mut ran = Vec::new();
        for (key, mut call) in over {
            let is_as_told = matches!(call.runs, Runs::AsToldOf | Runs::MayBe);
            let heard = match how {
                CallOver::Ended if is_as_told => Heard::ItEndedAt(at),
                CallOver::Ended | CallOver::LeftOpen => Heard::Nothing,
                CallOver::NeverRan => Heard::ItNeverRan,
            };
            folder.hears(&key, heard);
            // One that was asked about last waits for no answer any more.
            let was_refused = how == CallOver::LeftOpen && call.runs == Runs::IsAsked;
            // It was over before the last look.
            let is_told = matches!(heard, Heard::ItEndedAt(_)) && folder.has_looked_since(at);
            if was_refused || how == CallOver::NeverRan || is_told {
                continue;
            }
            call.ended_at = Some(at);
            if is_as_told {
                call.runs = if how == CallOver::Ended {
                    Runs::AsToldOf
                } else {
                    Runs::SinceNobodyKnows
                };
            }
            ran.push((key, call));
        }
        let mut is_written_in = false;
        if let Some(since) = &mut folder.since {
            let maybe = ran.iter().flat_map(|(_, call)| &call.maybe);
            since.unsure.extend(maybe.cloned());
            since.ended.extend(ran);
            is_written_in = !since.ended.is_empty();
        }
        let is_over = folder.open.is_empty();
        let is_apart = folder.has_an_unsure_call() || folder.requests() != before;
        if is_written_in || (!is_over && is_apart) {
            self.desk.turn_over(folder, TurnsOver::NowAndThen);
        }
        if is_over {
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
