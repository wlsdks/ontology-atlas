//! Who writes in which worktree at the moment, and the look taken each time that changes.
#![expect(
    clippy::disallowed_methods,
    reason = "the folder of the copies is Atlas's own"
)]

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::ffi::OsString;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use confined_files::{real_path, where_it_leads};
use hardened_git::KeptIndexes;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::files::{changed_at_nanosecond, changed_since, folded, folds_names};
use crate::git::{Answer, Git, NoAnswer};
use crate::last_writer::{LastWriters, WriterMark};
use crate::looks::{Changed, DISK_LAGS_BY, Known, Look, Looker};
use crate::merge;
use crate::step::{FileCopy, OfRequest, Step, StepFile, StepId, Untold, What, WholeCopies};
use crate::step_log::{Awaited, Limits, MERGES, STEPS, StepLog, lay_at, now_ms};
use crate::waits::{Heard, MayBeOf, Waits};

mod hold;
mod left_first;
mod watched_talk;
mod written_down;

use hold::{Hold, LetGo};
pub(crate) use left_first::{LeftFirst, Seen};
pub use watched_talk::{AnswerKey, Parted, WatchedTalk};
use written_down::{StepSoFar, writes_down};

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
    last_writers: LastWriters,
    mark_on: fn(&Path) -> WriterMark,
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
    pub(crate) left_first: LeftFirst,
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

/// A call that waited longer went on without its look.
const WAITS_FOR: Duration = Duration::from_millis(1_800);

/// How long the last looks took. Where each takes too long nobody waits for the next for a while.
#[derive(Default)]
struct Pace {
    last_two: [Duration; 2],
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

    /// Whether a look that begins now may be over by then. One alone is slow after much has changed, as with a pull.
    fn may_be_over_by(&self, until: Instant) -> bool {
        let [last, before] = self.last_two;
        Instant::now() + last.min(before) < until
    }

    fn took(&mut self, took: Duration) {
        let [last, _] = self.last_two;
        self.last_two = [took, last];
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
    /// They pressed a key that may have been the answer, and the last look parts what stood before it from what
    /// came after. Where the call ran in the end, it ran from that key on at the latest.
    MayBe,
    /// Nobody looked before such a key. Or the call was never heard to end, as one that a rule or a hook stopped.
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
    /// Those of them that another program wrote last.
    by_another: BTreeSet<String>,
    /// What the calls that ended in the meantime were given to write.
    ended: Vec<(CallKey, OpenCall)>,
    /// The calls that waited for the look.
    let_go: BTreeMap<CallKey, LetGo>,
}

impl Folder {
    pub(crate) fn is_worked_in(&self) -> bool {
        !self.open.is_empty()
    }

    /// The copies of the changes that wait for the end of a call.
    fn awaited(&self) -> impl Iterator<Item = String> {
        self.waiting.iter().flat_map(Waits::hashes).cloned()
    }

    /// No call is open, so no step will name what the last looks copied.
    fn awaits_only_what_waits(&self) {
        let waits = self.awaited().collect();
        locked(&self.log).awaits(&self.top, waits);
    }

    /// Whose calls write at the moment.
    fn requests(&self) -> BTreeSet<Uuid> {
        let runs = self.open.values();
        let runs = runs.filter(|call| call.runs != Runs::IsAsked);
        runs.map(|call| call.of.request).collect()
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

    fn named_by<'a>(&'a self, calls: &'a [CallKey]) -> impl Iterator<Item = &'a String> {
        let calls = calls.iter().filter_map(|call| self.open.get(call));
        calls.flat_map(|call| &call.writes)
    }

    /// Each of them wrote nothing that is its own for sure until now, and may write from here on.
    fn may_run(&mut self, calls: &[CallKey]) {
        for key in calls {
            if let Some(call) = self.open.get_mut(key) {
                call.maybe.clear();
                call.runs = Runs::MayBe;
            }
            self.hears(key, Heard::Nothing);
        }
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

/// Why a span ends.
#[derive(Debug, Clone, Copy)]
enum TurnsOver {
    NowAndThen,
    /// The person may let a call go with it.
    BeforeAKey(AnswerKey),
    /// The same of a key that the program has since this, in milliseconds since 1970.
    AfterAKey(i64),
    /// A call waits, and goes at this time whether the look is done or not.
    BeforeACall(Instant),
}

impl TurnsOver {
    /// When a key was pressed that the program had before the look was done. What was written since may be the
    /// person's and just as well of the call that it let go.
    fn overtaken_by(self) -> Option<i64> {
        match self {
            Self::BeforeAKey(key) => (Instant::now() > key.goes_at).then_some(key.pressed_at),
            Self::AfterAKey(pressed_at) => Some(pressed_at),
            Self::NowAndThen | Self::BeforeACall(_) => None,
        }
    }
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
            last_writers: LastWriters::default(),
            mark_on: WriterMark::on,
            settings,
            folders: Mutex::default(),
            logs: Mutex::default(),
        }
    }

    /// For a test, which cannot play a program that was installed another way.
    #[must_use]
    pub fn with_marks_from(self, mark_on: fn(&Path) -> WriterMark) -> Self {
        Self { mark_on, ..self }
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
            left_first: LeftFirst::default(),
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
        let log = StepLog::open(
            &self.settings.folder.join(&name),
            self.settings.limits,
            Awaited::new(),
        )
        .ok();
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
            if let Ok(log) = StepLog::open(&entry.path(), self.settings.limits, Awaited::new())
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
                        folder.awaits_only_what_waits();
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
        let mut log = locked(&log);
        let looker = self.looker(&folder.top, &log);
        let look = looker.look(&mut folder.known, before).ok();
        // What stands in no step yet comes from these two looks, or waits.
        let looks = before.into_iter().chain(&look);
        let copies = looks.flat_map(Look::copied).map(|(_, hash)| hash.clone());
        log.awaits(&folder.top, copies.chain(folder.awaited()).collect());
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
            if let (Ok(changed), Some(at)) = (&changed, why.overtaken_by()) {
                let is_late = |name: &&str| changed_since(&folder.top, name, at - DISK_LAGS_BY);
                unsure.extend(changed.names().filter(is_late).map(str::to_owned));
            }
            if let Ok(changed) = &changed {
                since.by_another = self.written_by_another(&folder.top, changed).collect();
                since.unsure.extend(since.by_another.iter().cloned());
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
        folder.left_first.remembers(look.as_ref(), None, &[]);
        folder.since = Some(Since {
            look,
            is_late: false,
            is_unsure: false,
            unsure,
            by_another: BTreeSet::new(),
            ended: Vec::new(),
            let_go: BTreeMap::new(),
        });
    }

    /// Those that another program wrote after the agent had, or instead of it.
    fn written_by_another<'a>(
        &'a self,
        top: &'a Path,
        changed: &'a Changed,
    ) -> impl Iterator<Item = String> + 'a {
        let gone = changed.texts_gone();
        changed
            .files
            .iter()
            // A folder that moves leaves the files in it the marks they had.
            .filter(move |file| !(file.before.is_none() && file.became_one_of(&gone)))
            .filter(move |file| {
                let on_disk = top.join(&file.path);
                self.last_writers.is_another(self.mark_on, &on_disk)
            })
            .map(|file| file.path.clone())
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
        let mut log = locked(&log);
        let looker = self.looker(&folder.top, &log);
        let changed = looker.changed(before, after, &mut folder.known)?;
        // What the commit had of a file is in neither look.
        let sides = changed
            .files
            .iter()
            .flat_map(|file| [&file.before, &file.after]);
        let copies = sides.filter_map(|copy| hash_of(copy.as_ref()).cloned());
        log.awaits_also(&folder.top, copies);
        Ok(changed)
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
        gone: changed.map_or_else(HashSet::new, Changed::texts_gone),
    };
    let steps = requests.values().map(|of| {
        let Share {
            files,
            waiting,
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
            whole_copies: WholeCopies::ToldApart,
        };
        (step, waiting)
    });
    steps.filter(|(step, _)| !step.is_nothing()).collect()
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
    /// The texts of files that went.
    gone: HashSet<String>,
}

/// What of a span is of one request.
#[derive(Default)]
struct Share {
    files: Vec<StepFile>,
    /// Named as unsure until the calls that may have written them end.
    waiting: Vec<(StepFile, MayBeOf)>,
    untold: Untold,
}

impl Span<'_> {
    fn of<'a>(&'a self, of: &'a OfRequest, ours: bool) -> impl Iterator<Item = &'a OpenCall> {
        let calls = self.calls.iter().map(|(_, call)| *call);
        calls.filter(move |call| (call.of.request == of.request) == ours)
    }

    /// Whether the call ran when the file was written last. One that names it wrote it all the same where it was
    /// over by then.
    fn was_there(&self, key: &CallKey, call: &OpenCall, file: &StepFile) -> bool {
        let path = &*file.path;
        let let_go = self.since.let_go.get(key);
        if let_go.is_some_and(|let_go| let_go.changed.contains(path)) {
            return false;
        }
        let Some(at) = changed_at_nanosecond(self.top, path) else {
            return true;
        };
        // A folder that moves leaves the files in it the times they had.
        let has_moved = file.before.is_none() && file.became_one_of(&self.gone);
        let is_before = !has_moved && let_go.is_some_and(|let_go| at < let_go.at);
        let is_after = call
            .ended_at
            .is_some_and(|end| at.div_euclid(1_000_000) > end.into());
        !is_before && (self.names(call, path) || !is_after)
    }

    fn names(&self, call: &OpenCall, path: &str) -> bool {
        let as_git = |given: &String| self.spelled.get(given).is_some_and(|one| one == path);
        call.writes.contains(path) || call.writes.iter().any(as_git)
    }

    fn may_write(&self, call: &OpenCall, path: &str) -> bool {
        call.may_write_anything || self.names(call, path)
    }

    /// Which of the changes are of this request.
    fn share_of(&self, of: &OfRequest, changed: &Changed) -> Share {
        let Share {
            mut files,
            mut waiting,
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
            let others_too = self
                .of(of, false)
                .any(|call| self.names(call, path) || (call.may_write_anything && !is_named));
            let there = ours
                .iter()
                .copied()
                .filter(|(key, call)| self.was_there(key, call, file));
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
                untold.is_of_others_too(file);
            } else if since.is_late || since.is_unsure || since.unsure.contains(path) {
                untold.is_unsure_of(file);
                if since.by_another.contains(path) {
                    untold.keeps_what_stood_before(file);
                }
            } else if is_written {
                files.push(file.clone());
            } else {
                untold.is_unsure_of(file);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_look_that_outlasts_the_wait_of_a_key_is_as_one_after_it() {
        let now = Instant::now();
        let waits = Duration::from_mins(1);
        let before_a_key = |goes_at| {
            let key = AnswerKey {
                pressed_at: 7,
                goes_at,
            };
            TurnsOver::BeforeAKey(key).overtaken_by()
        };
        std::thread::sleep(Duration::from_millis(1));
        assert_eq!(before_a_key(now + waits), None);
        assert_eq!(before_a_key(now), Some(7));
        assert_eq!(TurnsOver::AfterAKey(7).overtaken_by(), Some(7));
    }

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

    #[test]
    fn a_key_waits_after_one_slow_look_and_not_after_two() {
        let mut pace = Pace::default();
        let is_awaited = |pace: &Pace| pace.may_be_over_by(Instant::now() + WAITS_FOR);
        for (took, expected) in [(WAITS_FOR * 2, true), (WAITS_FOR * 2, false)] {
            pace.took(took);
            assert_eq!(is_awaited(&pace), expected);
        }
        pace.took(WAITS_FOR / 10);
        assert!(is_awaited(&pace));
    }
}
