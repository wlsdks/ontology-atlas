//! The folder each window has open, held by `open-folder` and told to the window's page over one
//! channel. Everything asked of one open runs in turn on the folder pool: a batch, a resync or a
//! question that comes while the folder is read waits for it, so no message overtakes another and
//! no question reads a folder half moved. [`HeldFolders::ask`] is the one way into a held folder.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::collections::{HashMap, VecDeque};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};

use confined_files::VaultRoot;
use name_match::wire::PreparedSnapshot;
use open_folder::{
    Cancellation, FolderEvent, FolderMessage, Kept, KeptValue, Looked, OpenFolder, PathBatch,
    ROWS_NAMESPACE, Receiver, RowStore, SentFile, SentFolder,
};
use tauri::Manager;
use tauri::ipc::Channel;
use tokio::sync::oneshot;
use vault_index::rows::{Found, NewRow};

use super::changes::join;
use super::parts_in_flight::{PagesTaking, PartsInFlight};
use super::pool::{Pool, run_on};
use super::protocol::{OpenVaultError, OpenVaultIdentity};
use super::{OpenFolder as SearchedFolder, OpenVaults};
use crate::vault::{GrantedVault, VaultWatcherState, watch_folder};

/// A question about the held folder, which answers its asker itself.
type Question = Box<dyn FnOnce(&mut OpenFolder) + Send>;

enum Job {
    Open,
    /// The paths to read again, and who waits until they are applied (a write of the app's own).
    Apply(PathBatch, Vec<oneshot::Sender<()>>),
    /// Every file is compared with the version held, and the asker told the revision after it.
    Check(oneshot::Sender<u32>),
    Resync,
    Ask(Question),
}

/// The folder and the page it tells. Whoever runs the jobs has it.
struct Told {
    folder: OpenFolder,
    receiver: Box<dyn Receiver>,
}

impl Told {
    /// A panic leaves rows half moved, so it ends the open the way an unreadable folder does. A
    /// question guards itself: it moves no row.
    fn run(&mut self, mut job: Job, cancellation: &Cancellation) {
        let Self { folder, receiver } = self;
        if let Job::Ask(question) = job {
            question(folder);
            return;
        }
        if let Job::Check(done) = job {
            let checked = catch_unwind(AssertUnwindSafe(|| {
                folder.check(cancellation, &mut **receiver);
            }));
            if checked.is_err() {
                log::error!("an open folder stopped unexpectedly");
                folder.give_up(&mut **receiver);
                return;
            }
            let _ = done.send(folder.revision());
            return;
        }
        let waiting = match &mut job {
            Job::Apply(_, waiting) => std::mem::take(waiting),
            _ => Vec::new(),
        };
        let ran = catch_unwind(AssertUnwindSafe(|| match job {
            Job::Open => folder.open(cancellation, &mut **receiver),
            Job::Apply(batch, _) => folder.apply(&batch, cancellation, &mut **receiver),
            Job::Resync => folder.resync(cancellation, &mut **receiver),
            Job::Check(_) | Job::Ask(_) => {}
        }));
        if ran.is_err() {
            log::error!("an open folder stopped unexpectedly");
            folder.give_up(&mut **receiver);
        }
        for done in waiting {
            let _ = done.send(());
        }
    }
}

struct Waiting {
    jobs: VecDeque<Job>,
    /// `None` while the jobs run.
    idle: Option<Told>,
}

/// One open of one folder in one window.
struct Session {
    open_id: u32,
    root: PathBuf,
    /// The files of a folder sent as bytes, held in memory until the open ends.
    _sent: Option<SentFolder>,
    cancellation: Arc<Cancellation>,
    waiting: Mutex<Waiting>,
}

impl Session {
    /// Queues `job`, and runs the queue when nobody does.
    fn ask(self: &Arc<Self>, job: Job) {
        let told = {
            let mut waiting = locked(&self.waiting);
            match (waiting.jobs.back_mut(), job) {
                (Some(Job::Apply(batch, waiting)), Job::Apply(next, more)) => {
                    join(batch, next);
                    waiting.extend(more);
                }
                (_, job) => waiting.jobs.push_back(job),
            }
            waiting.idle.take()
        };
        let Some(told) = told else { return };
        let session = Arc::clone(self);
        tauri::async_runtime::spawn(async move {
            let ran = run_on(Pool::Folder, move || {
                session.run_all(told);
                Ok(())
            })
            .await;
            if let Err(error) = ran {
                log::error!("an open folder's work did not run: {}", error.code());
            }
        });
    }

    fn run_all(&self, mut told: Told) {
        loop {
            let job = {
                let mut waiting = locked(&self.waiting);
                let job = waiting.jobs.pop_front();
                if job.is_none() || self.cancellation.is_cancelled() {
                    waiting.jobs.clear();
                    waiting.idle = Some(told);
                    return;
                }
                job
            };
            if let Some(job) = job {
                told.run(job, &self.cancellation);
            }
        }
    }
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Every window's open folder.
#[derive(Default)]
pub(crate) struct HeldFolders {
    by_window: Mutex<HashMap<String, Arc<Session>>>,
    /// The newest open each window asked for, held or still on its way.
    newest: Mutex<HashMap<String, u32>>,
    /// Who else has to know when a window holds another folder, or none.
    on_change: OnceLock<Box<dyn Fn() + Send + Sync>>,
}

impl HeldFolders {
    /// Has `tell` called after a window came to hold another folder, or none. The first to ask is the
    /// only one.
    #[cfg(target_os = "macos")]
    pub(crate) fn when_changed(&self, tell: Box<dyn Fn() + Send + Sync>) {
        self.on_change.set(tell).ok();
    }

    /// The folder the window holds.
    #[cfg(target_os = "macos")]
    pub(crate) fn folder_of(&self, window: &str) -> Option<PathBuf> {
        let by_window = locked(&self.by_window);
        by_window.get(window).map(|session| session.root.clone())
    }

    fn has_changed(&self) {
        if let Some(tell) = self.on_change.get() {
            tell();
        }
    }

    /// `window` asked for `open_id`: every older open of it is refused from now on.
    fn ask_for(&self, window: &str, open_id: u32) {
        let mut newest = locked(&self.newest);
        let held = newest.entry(window.to_string()).or_insert(open_id);
        *held = open_id.max(*held);
    }

    fn is_newest(&self, window: &str, open_id: u32) -> bool {
        locked(&self.newest)
            .get(window)
            .is_none_or(|newest| *newest <= open_id)
    }

    /// Numbers an open of `window` before `opening` is first waited on, so opens keep the order
    /// they were asked in however long each takes, and answers with the number and what `opening`
    /// found. Refused as `stale-open` when the window asked for another folder meanwhile.
    pub(super) async fn in_turn<T>(
        &self,
        opens: &OpenVaults,
        window: &str,
        opening: impl Future<Output = Result<T, OpenVaultError>>,
    ) -> Result<(u32, T), OpenVaultError> {
        let open_id = opens.next_open_id();
        self.ask_for(window, open_id);
        let opened = opening.await?;
        if self.is_newest(window, open_id) {
            Ok((open_id, opened))
        } else {
            Err(OpenVaultError::StaleOpen)
        }
    }

    /// Holds `root` for `window` in place of the folder it had, and starts to read it. Refused as
    /// `stale-open` when the window asked for a newer open.
    pub(crate) fn start(
        &self,
        window: &str,
        root: VaultRoot,
        open_id: u32,
        cancellation: Arc<Cancellation>,
        receiver: Box<dyn Receiver>,
    ) -> Result<OpenVaultIdentity, OpenVaultError> {
        let folder = OpenFolder::new(root, open_id);
        self.hold(window, folder, None, cancellation, receiver)
    }

    /// As [`Self::start`], keeping the folder's rows in the app's derived index (`rows.sqlite`)
    /// so the next open reads only the notes that changed.
    pub(super) fn start_keeping_rows(
        &self,
        window: &str,
        root: VaultRoot,
        open_id: u32,
        cancellation: Arc<Cancellation>,
        receiver: Box<dyn Receiver>,
    ) -> Result<OpenVaultIdentity, OpenVaultError> {
        let store = Arc::new(IndexRows {
            root: root.path().to_path_buf(),
        });
        let folder = OpenFolder::new(root, open_id).with_row_store(store);
        self.hold(window, folder, None, cancellation, receiver)
    }

    /// Holds a folder sent as bytes, as [`Self::start`] holds one on disk. No watcher follows it:
    /// nobody else writes the files it holds in memory.
    pub(super) fn start_sent(
        &self,
        window: &str,
        sent: SentFolder,
        open_id: u32,
        cancellation: Arc<Cancellation>,
        receiver: Box<dyn Receiver>,
    ) -> Result<OpenVaultIdentity, OpenVaultError> {
        let folder = OpenFolder::new(sent.root().clone(), open_id);
        self.hold(window, folder, Some(sent), cancellation, receiver)
    }

    fn hold(
        &self,
        window: &str,
        folder: OpenFolder,
        sent: Option<SentFolder>,
        cancellation: Arc<Cancellation>,
        receiver: Box<dyn Receiver>,
    ) -> Result<OpenVaultIdentity, OpenVaultError> {
        let open_id = folder.open_id();
        let session = Arc::new(Session {
            open_id,
            root: folder.root_path().to_path_buf(),
            _sent: sent,
            cancellation,
            waiting: Mutex::new(Waiting {
                jobs: VecDeque::new(),
                idle: Some(Told { folder, receiver }),
            }),
        });
        self.ask_for(window, open_id);
        let replaced = {
            let mut by_window = locked(&self.by_window);
            // Looked at under the lock that holds the folder, so no newer open slips between.
            if !self.is_newest(window, open_id) {
                return Err(OpenVaultError::StaleOpen);
            }
            by_window.insert(window.to_string(), Arc::clone(&session))
        };
        if let Some(replaced) = replaced {
            replaced.cancellation.cancel();
        }
        self.has_changed();
        session.ask(Job::Open);
        Ok(OpenVaultIdentity {
            open_id,
            revision: 1,
        })
    }

    pub(super) fn resync(&self, window: &str, open_id: u32) -> Result<(), OpenVaultError> {
        self.session(window, open_id)?.ask(Job::Resync);
        Ok(())
    }

    /// Compares the window's open folder with the disk, for a change its watcher never told, and
    /// answers with the revision held after it; what it finds is sent before the answer.
    pub(super) async fn check(&self, window: &str, open_id: u32) -> Result<u32, OpenVaultError> {
        let (done, checked) = oneshot::channel();
        self.session(window, open_id)?.ask(Job::Check(done));
        // A check dropped unasked belongs to an open that was let go.
        checked.await.map_err(|_| OpenVaultError::StaleOpen)
    }

    /// Answers `question` from the folder `window` holds at `stamp`, in turn behind every batch
    /// that came before it, on the folder pool. Refused as `stale-open` when the window holds
    /// another open or lets this one go before the turn comes, and as `stale-revision` when a batch
    /// moved the folder past `stamp.revision` first; a panic inside `question` is `read-failed`,
    /// and the folder stays held as it was.
    pub(crate) async fn ask<T: Send + 'static>(
        &self,
        window: &str,
        stamp: OpenVaultIdentity,
        question: impl FnOnce(&mut OpenFolder) -> Result<T, OpenVaultError> + Send + 'static,
    ) -> Result<T, OpenVaultError> {
        let session = self.session(window, stamp.open_id)?;
        let (sender, answer) = oneshot::channel();
        session.ask(Job::Ask(Box::new(move |folder: &mut OpenFolder| {
            let answered = if folder.revision() == stamp.revision {
                catch_unwind(AssertUnwindSafe(|| question(folder))).unwrap_or_else(|_| {
                    log::error!("a question about an open folder stopped unexpectedly");
                    Err(OpenVaultError::ReadFailed)
                })
            } else {
                Err(OpenVaultError::StaleRevision)
            };
            let _ = sender.send(answered);
        })));
        // A question dropped unasked belongs to an open that was let go.
        answer.await.unwrap_or(Err(OpenVaultError::StaleOpen))
    }

    fn session(&self, window: &str, open_id: u32) -> Result<Arc<Session>, OpenVaultError> {
        locked(&self.by_window)
            .get(window)
            .filter(|session| session.open_id == open_id)
            .cloned()
            .ok_or(OpenVaultError::StaleOpen)
    }

    /// Hands `changed` to every window that holds `root`.
    pub(super) fn tell(&self, root: &Path, changed: &PathBatch) {
        for session in self.holding(root) {
            session.ask(Job::Apply(changed.clone(), Vec::new()));
        }
    }

    /// Reads again the files the app itself just wrote under the canonical folder `root`
    /// (vault-relative, `/`-separated), in every window that holds it, and returns once each has
    /// sent the revision they make, which names them as the app's own; a save then waits on no
    /// watcher. The watcher's later batch for the same bytes finds every row as held and sends
    /// nothing. A window whose open ends first stops the wait for it.
    pub(crate) async fn note_written(&self, root: &Path, paths: &[String]) {
        let mut answers = Vec::new();
        for session in self.holding(root) {
            let (done, answer) = oneshot::channel();
            let batch = PathBatch {
                paths: paths.to_vec(),
                own_writes: paths.to_vec(),
                rescan: false,
            };
            session.ask(Job::Apply(batch, vec![done]));
            answers.push(answer);
        }
        for answer in answers {
            // A dropped sender is an open let go: nothing is left to wait for.
            let _ = answer.await;
        }
    }

    fn holding(&self, root: &Path) -> Vec<Arc<Session>> {
        locked(&self.by_window)
            .values()
            .filter(|session| session.root == root)
            .cloned()
            .collect()
    }

    /// Runs `then` only while `open_id` is what `window` has open, which it stays until `then`
    /// ends.
    fn while_open(&self, window: &str, open_id: u32, then: impl FnOnce()) {
        let by_window = locked(&self.by_window);
        if by_window
            .get(window)
            .is_some_and(|session| session.open_id == open_id)
        {
            then();
        }
    }

    /// Lets the window's folder go: the page that asked for it is gone. Called before
    /// [`OpenVaults::forget_window`], so no name set follows the window's last.
    pub(crate) fn forget_window(&self, window: &str) {
        if let Some(session) = locked(&self.by_window).remove(window) {
            session.cancellation.cancel();
        }
        locked(&self.newest).remove(window);
        self.has_changed();
    }
}

impl OpenVaults {
    /// Makes `names` what the window's searches read at `identity`. The first names of an open
    /// end every request of the one before it.
    pub(super) fn accept_held(
        &self,
        window: &str,
        identity: OpenVaultIdentity,
        names: Arc<PreparedSnapshot>,
    ) {
        let mut by_window = locked(&self.by_window);
        if let Some(open) = by_window
            .get_mut(window)
            .filter(|open| open.identity.open_id == identity.open_id)
        {
            open.identity = identity;
            open.names = names;
            return;
        }
        let replaced = by_window.insert(
            window.to_string(),
            SearchedFolder {
                identity,
                names,
                requests: Arc::default(),
            },
        );
        if let Some(replaced) = replaced {
            replaced.requests.close();
        }
    }
}

/// The page of one window: its channel, and the searches it makes.
struct Page {
    app: tauri::AppHandle,
    window: String,
    open_id: u32,
    channel: Channel<FolderMessage>,
    cancellation: Arc<Cancellation>,
    flight: Arc<PartsInFlight>,
}

/// Sends `message` once its page has room for it, and nothing of an open let go, also when that
/// happened while a part waited for room.
pub(super) fn send_paced(
    channel: &Channel<FolderMessage>,
    flight: &PartsInFlight,
    cancellation: &Cancellation,
    message: FolderMessage,
) {
    if cancellation.is_cancelled() {
        return;
    }
    if matches!(
        message.event,
        FolderEvent::Rows(_) | FolderEvent::Changed(_)
    ) {
        flight.before_send(&|| cancellation.is_cancelled());
        if cancellation.is_cancelled() {
            return;
        }
    }
    if channel.send(message).is_err() {
        // Nobody hears this open any more.
        cancellation.cancel();
    }
}

impl Receiver for Page {
    fn message(&mut self, message: FolderMessage) {
        send_paced(&self.channel, &self.flight, &self.cancellation, message);
    }

    fn names(&mut self, revision: u32, names: &Arc<PreparedSnapshot>) {
        let identity = OpenVaultIdentity {
            open_id: self.open_id,
            revision,
        };
        self.app
            .state::<HeldFolders>()
            .while_open(&self.window, self.open_id, || {
                self.app.state::<OpenVaults>().accept_held(
                    &self.window,
                    identity,
                    Arc::clone(names),
                );
            });
    }
}

/// The folder on disk the page named, refused as `vault-root-not-granted` when the person gave it
/// no access and as `read-failed` otherwise. Every read of the open folder from a path the page
/// sends comes here, so each says the same of the same folder.
pub(super) fn granted_root(root_path: &str) -> Result<VaultRoot, OpenVaultError> {
    // `GrantedVault::named` answers its refusals as text; this is the one place that text is read.
    let root = GrantedVault::named(root_path).map_err(|reason| {
        let not_granted = OpenVaultError::VaultRootNotGranted;
        if reason == not_granted.code() {
            not_granted
        } else {
            OpenVaultError::ReadFailed
        }
    })?;
    root.open().map_err(|_| OpenVaultError::ReadFailed)
}

/// Opens a folder in this window: a granted folder on disk named by `root_path`, or one sent as
/// `files` (the bundled example), held in memory and read the same way. Answers with the open's
/// identity at once and sends the folder over `messages`, which may carry the first of them before
/// the answer arrives. The window's folder before it is let go; opens count in the order they were
/// asked for, so one that took longer than a later one is refused as `stale-open`. A folder on disk
/// is watched before it is read, so a file saved during the read comes as the first batch after it.
/// Exactly one of `root_path` and `files` is given; otherwise, or for a sent path that leaves the
/// folder, the open is refused as `read-failed`. With `keep_rows` (the page's switch for the
/// derived index) a folder on disk keeps its rows in `rows.sqlite`, so a reopen reads only the
/// notes that changed. `picked` is the folder the person chose in the picker to come here: `root_path`,
/// or one around it.
#[expect(
    clippy::too_many_arguments,
    reason = "a command's arguments are the fields the page names"
)]
#[tauri::command]
pub(crate) async fn open_vault_start(
    webview: tauri::Webview,
    folders: tauri::State<'_, HeldFolders>,
    opens: tauri::State<'_, OpenVaults>,
    pages: tauri::State<'_, PagesTaking>,
    watcher: tauri::State<'_, VaultWatcherState>,
    root_path: Option<String>,
    files: Option<Vec<SentFile>>,
    keep_rows: Option<bool>,
    picked: Option<PathBuf>,
    messages: Channel<FolderMessage>,
) -> Result<OpenVaultIdentity, String> {
    let opening = async {
        match (root_path, files) {
            (Some(root_path), None) => {
                let root = run_on(Pool::Folder, move || {
                    let root = granted_root(&root_path)?;
                    crate::vault::opened(root.path(), picked.as_deref());
                    Ok(root)
                });
                let root = root.await?;
                Ok(Opened::Disk(root))
            }
            (None, Some(files)) => {
                let sent = run_on(Pool::Folder, move || {
                    SentFolder::new(&files).map_err(|_| OpenVaultError::ReadFailed)
                });
                Ok(Opened::Sent(sent.await?))
            }
            _ => Err(OpenVaultError::ReadFailed),
        }
    };
    let (open_id, opened) = folders.in_turn(&opens, webview.label(), opening).await?;
    if let Opened::Disk(root) = &opened
        && watch_folder(webview.app_handle(), &watcher, root.path()).is_err()
    {
        // The folder still opens; it follows no saved file until the watcher starts.
        log::warn!("the open folder is not watched");
    }
    let cancellation = Arc::new(Cancellation::default());
    let page = Box::new(Page {
        app: webview.app_handle().clone(),
        window: webview.label().to_string(),
        open_id,
        channel: messages,
        cancellation: Arc::clone(&cancellation),
        flight: pages.start(webview.label(), open_id),
    });
    let window = webview.label();
    let held = match opened {
        Opened::Disk(root) if keep_rows == Some(true) => {
            folders.start_keeping_rows(window, root, open_id, cancellation, page)
        }
        Opened::Disk(root) => folders.start(window, root, open_id, cancellation, page),
        Opened::Sent(sent) => folders.start_sent(window, sent, open_id, cancellation, page),
    };
    Ok(held?)
}

enum Opened {
    Disk(VaultRoot),
    Sent(SentFolder),
}

fn looked(found: Found) -> Looked {
    match found {
        Found::Hit(value) => Looked::Hit(value),
        Found::Miss(token) => Looked::Miss(token),
    }
}

/// The folder's rows in the app's derived index, under the open-folder producer's namespace. The
/// store hands a row back only while its file is the version the row was made from, and keeps
/// nothing after a Delete or a switch-off it learns of.
struct IndexRows {
    root: PathBuf,
}

impl RowStore for IndexRows {
    fn kept(&self) -> Kept {
        match vault_index::rows::lookup_namespace(&self.root, ROWS_NAMESPACE) {
            Ok(kept) => Kept {
                rows: kept
                    .rows
                    .into_iter()
                    .map(|(path, found)| (path, looked(found)))
                    .collect(),
                deletions: Some(kept.deletions),
            },
            Err(_) => Kept::default(),
        }
    }

    fn look_up(&self, paths: &[String]) -> Vec<Looked> {
        match vault_index::rows::lookup(&self.root, ROWS_NAMESPACE, paths) {
            Ok(found) => found.into_iter().map(looked).collect(),
            Err(_) => Vec::new(),
        }
    }

    fn keep(&self, values: Vec<KeptValue>, retain: Option<Vec<String>>, deletions: i64) {
        let rows: Vec<NewRow> = values
            .into_iter()
            .map(|value| NewRow {
                path: value.path,
                token: value.token,
                last_modified_ms: value.last_modified_ms,
                value: value.value,
            })
            .collect();
        let put = vault_index::rows::put_since(
            &self.root,
            ROWS_NAMESPACE,
            &rows,
            retain.as_deref(),
            deletions,
        );
        if put.is_err() {
            log::warn!("the open folder's rows were not kept; the next open reads every note");
        }
    }
}

/// Sends the open folder again under a new revision: the page saw a gap in the revisions, or the
/// folder failed and may be back.
#[tauri::command]
pub(crate) fn open_vault_resync(
    webview: tauri::Webview,
    folders: tauri::State<'_, HeldFolders>,
    open_id: u32,
) -> Result<(), String> {
    Ok(folders.resync(webview.label(), open_id)?)
}

/// Compares the open folder with the disk and sends what its watcher never told; answers with the
/// revision held after it. The page asks once a minute and when its window comes back.
#[tauri::command]
pub(crate) async fn open_vault_check(
    webview: tauri::Webview,
    folders: tauri::State<'_, HeldFolders>,
    open_id: u32,
) -> Result<u32, String> {
    Ok(folders.check(webview.label(), open_id).await?)
}
