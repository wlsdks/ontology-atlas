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

use confined_files::{real_path, where_it_leads};
use hardened_git::KeptIndexes;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::git::Git;
use crate::looks::{Changed, Known, Look, Looker};
use crate::merge;
use crate::step::{FileCopy, OfRequest, Step, StepFile, StepId, Untold, What};
use crate::step_log::{MERGES, STEPS, StepLog, now_ms};

pub struct Settings {
    /// Atlas's own folder for these alone.
    pub folder: PathBuf,
    /// Where the indexes kept for the looks lie, which are Atlas's own as well.
    pub indexes: PathBuf,
    /// What Git starts from.
    pub environment: fn() -> Vec<(OsString, OsString)>,
    /// Whether the name of a file, from the top of its worktree, says that it may hold a secret.
    pub is_withheld: fn(&str) -> bool,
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
    known: Known,
    open: BTreeMap<CallKey, OpenCall>,
    /// Since the last look, while a call is open.
    since: Option<Since>,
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
}

struct Since {
    /// `None` where Git did not say.
    look: Option<Look>,
    at: i64,
    /// The call went before the look was taken.
    is_late: bool,
    /// What the calls that ended in the meantime were given to write.
    ended: Vec<OpenCall>,
}

impl Folder {
    pub(crate) fn is_worked_in(&self) -> bool {
        !self.open.is_empty()
    }

    fn requests(&self) -> BTreeSet<Uuid> {
        self.open.values().map(|call| call.of.request).collect()
    }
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
        let log = StepLog::open(&self.settings.folder.join(&name)).ok();
        let log = log.map(|log| Arc::new(Mutex::new(log)));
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
            let logs = locked(&self.logs);
            let is_open = entry
                .file_name()
                .to_str()
                .is_none_or(|name| logs.contains_key(name));
            if is_open || !entry.path().join(STEPS).is_file() {
                continue;
            }
            if let Ok(log) = StepLog::open(&entry.path())
                && log.is_empty()
            {
                drop(log);
                // It goes the next time where the disk did not let it.
                let _ = fs::remove_dir_all(entry.path());
            }
        }
    }

    /// Deletes all that is kept of the repository whose worktree `top` is, and nothing where `top` lies
    /// deeper in one.
    pub fn forget(&self, top: &Path) -> io::Result<()> {
        self.indexes.clear();
        let Ok(top) = real_path(top) else {
            return Ok(());
        };
        if !top.join(".git").exists() {
            return Ok(());
        }
        let name = self
            .git(&top)
            .folders()
            .ok()
            .and_then(|(shared, _)| name_of(&shared));
        name.map_or(Ok(()), |name| self.removes(&name))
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
        log.map_or_else(Vec::new, |log| locked(&log).steps.clone())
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
                        let _ = desk.look(&mut folder);
                    }
                }
            });
    }

    fn look(&self, folder: &mut Folder) -> Option<Look> {
        let log = Arc::clone(&folder.log);
        let log = locked(&log);
        let looker = Looker {
            git: self.git(&folder.top),
            copies: &log.copies,
            is_withheld: &self.settings.is_withheld,
        };
        looker.look(&folder.top, &mut folder.known).ok()
    }

    /// Settles what changed since the last look. The next span begins with this one.
    fn turn_over(&self, folder: &mut Folder) {
        let at = now_ms();
        let look = self.look(folder);
        let open: Vec<&OpenCall> = folder.open.values().collect();
        if let Some(since) = folder.since.take()
            && !(open.is_empty() && since.ended.is_empty())
        {
            let calls = open.into_iter().chain(&since.ended).collect::<Vec<_>>();
            let steps = self.steps_of(folder, &since, look.as_ref(), &calls, at);
            let mut log = locked(&folder.log);
            for step in steps {
                // A step that was not written has no way back, and the agent goes on.
                let _ = log.add(step);
            }
        }
        folder.since = Some(Since {
            look,
            at,
            is_late: false,
            ended: Vec::new(),
        });
    }

    fn steps_of(
        &self,
        folder: &Folder,
        since: &Since,
        look: Option<&Look>,
        calls: &[&OpenCall],
        at: i64,
    ) -> Vec<Step> {
        let (Some(before), Some(after)) = (&since.look, look) else {
            return Vec::new();
        };
        let changed = {
            let log = locked(&folder.log);
            let looker = Looker {
                git: self.git(&folder.top),
                copies: &log.copies,
                is_withheld: &self.settings.is_withheld,
            };
            looker.changed(before, after, since.at)
        };
        let Ok(changed) = changed else {
            return Vec::new();
        };
        let requests: BTreeMap<Uuid, &OfRequest> = calls
            .iter()
            .map(|call| (call.of.request, &call.of))
            .collect();
        let shares = requests
            .values()
            .map(|of| (*of, share_of(of, calls, &changed, since.is_late)));
        let steps = shares.map(|(of, (files, untold))| Step {
            id: StepId::new(),
            what: What::Work { of: of.clone() },
            folder: folder.top.clone(),
            branch: after.differs.branch.clone(),
            ended_at: at,
            files,
            untold,
        });
        steps
            .filter(|step| !step.files.is_empty() || !step.untold.is_nothing())
            .collect()
    }
}

/// Which of the changes are of this request.
fn share_of(
    of: &OfRequest,
    calls: &[&OpenCall],
    changed: &Changed,
    is_late: bool,
) -> (Vec<StepFile>, Untold) {
    let is_ours = |call: &&&OpenCall| call.of.request == of.request;
    let names = |path: &str, ours: bool| {
        let mut calls = calls.iter().filter(|call| is_ours(call) == ours);
        calls.any(|call| call.writes.contains(path))
    };
    let writes_anything = |ours: bool| {
        let mut calls = calls.iter().filter(|call| is_ours(call) == ours);
        calls.any(|call| call.may_write_anything)
    };
    let (ours_writes_anything, others_write_anything) =
        (writes_anything(true), writes_anything(false));
    let mut files = Vec::new();
    let mut untold = Untold::default();
    for file in &changed.files {
        let is_named = names(&file.path, true);
        let others_too = names(&file.path, false) || (others_write_anything && !is_named);
        if !is_named && !ours_writes_anything {
            // Neither this agent nor anybody else who is known: the person did it.
            continue;
        }
        if is_late || others_too {
            untold.of_others_too.push(file.path.clone());
        } else {
            files.push(file.clone());
        }
    }
    if ours_writes_anything {
        untold.secret_names = changed.secret_names;
        untold.from_git = changed.from_git;
    }
    (files, untold)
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
            writes: match writes {
                CallWrites::Anything => BTreeSet::new(),
                CallWrites::These(files) => files
                    .iter()
                    .filter_map(|file| below(&folder.top, &self.folder.join(file)))
                    .collect(),
            },
        };
        // A span has the calls of one request alone, or of all that ran at once.
        if folder.requests() != BTreeSet::from([self.of.request]) {
            self.desk.turn_over(&mut folder);
        }
        folder.open.insert(self.key(call), opens);
    }

    pub fn ended(&self, call: &str) {
        if let Some(folder) = self.watched() {
            self.closes(&mut locked(&folder), &[self.key(call)]);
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
        self.closes(&mut folder, &open);
    }

    fn closes(&self, folder: &mut Folder, calls: &[CallKey]) {
        let before = folder.requests();
        let ended: Vec<OpenCall> = calls
            .iter()
            .filter_map(|call| folder.open.remove(call))
            .collect();
        if ended.is_empty() {
            return;
        }
        if let Some(since) = &mut folder.since {
            since.ended.extend(ended);
        }
        if folder.requests() != before {
            self.desk.turn_over(folder);
            if folder.open.is_empty() {
                folder.since = None;
            }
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

/// The name of `path` from the top of the worktree. `None` for one that lies elsewhere.
fn below(top: &Path, path: &Path) -> Option<String> {
    let leads = where_it_leads(path.parent()?)?.join(path.file_name()?);
    let below = leads.strip_prefix(top).ok()?;
    let parts: Option<Vec<&str>> = below.iter().map(std::ffi::OsStr::to_str).collect();
    Some(parts?.join("/"))
}
