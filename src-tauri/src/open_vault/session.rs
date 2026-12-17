//! The folder each window has open, held by `open-folder` and told to the window's page over one
//! channel. Everything asked of one open runs in turn on the read pool: a batch, a resync or a
//! question that comes while the folder is read waits for it, so no message overtakes another and
//! no question reads a folder half moved. [`HeldFolders::ask`] is the one way into a held folder.

use std::collections::{HashMap, VecDeque};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use confined_files::VaultRoot;
use name_match::wire::PreparedSnapshot;
use open_folder::{Cancellation, FolderMessage, OpenFolder, PathBatch, Receiver};
use tauri::Manager;
use tauri::ipc::Channel;
use tokio::sync::oneshot;

use super::changes::join;
use super::pool::{Pool, run_on};
use super::protocol::{OpenVaultError, OpenVaultIdentity};
use super::{OpenFolder as SearchedFolder, OpenVaults};
use crate::vault::scope::canonical_root;
use crate::vault::watch::{VaultWatcherState, watch_folder};

/// A question about the held folder, which answers its asker itself.
type Question = Box<dyn FnOnce(&mut OpenFolder) + Send>;

enum Job {
    Open,
    Apply(PathBatch),
    Resync,
    #[cfg_attr(
        not(test),
        expect(
            dead_code,
            reason = "round 2b's answers (graph, validation, library) ask through it"
        )
    )]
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
    fn run(&mut self, job: Job, cancellation: &Cancellation) {
        let Self { folder, receiver } = self;
        if let Job::Ask(question) = job {
            question(folder);
            return;
        }
        let ran = catch_unwind(AssertUnwindSafe(|| match job {
            Job::Open => folder.open(cancellation, &mut **receiver),
            Job::Apply(batch) => folder.apply(&batch, cancellation, &mut **receiver),
            Job::Resync => folder.resync(cancellation, &mut **receiver),
            Job::Ask(_) => {}
        }));
        if ran.is_err() {
            log::error!("an open folder stopped unexpectedly");
            folder.give_up(&mut **receiver);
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
    cancellation: Arc<Cancellation>,
    waiting: Mutex<Waiting>,
}

impl Session {
    /// Queues `job`, and runs the queue when nobody does.
    fn ask(self: &Arc<Self>, job: Job) {
        let told = {
            let mut waiting = locked(&self.waiting);
            match (waiting.jobs.back_mut(), job) {
                (Some(Job::Apply(batch)), Job::Apply(next)) => join(batch, next),
                (_, job) => waiting.jobs.push_back(job),
            }
            waiting.idle.take()
        };
        let Some(told) = told else { return };
        let session = Arc::clone(self);
        tauri::async_runtime::spawn(async move {
            let ran = run_on(Pool::Read, move || {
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
}

impl HeldFolders {
    /// Holds `root` for `window` in place of the folder it had, and starts to read it.
    pub(super) fn start(
        &self,
        window: &str,
        root: VaultRoot,
        open_id: u32,
        cancellation: Arc<Cancellation>,
        receiver: Box<dyn Receiver>,
    ) -> OpenVaultIdentity {
        let session = Arc::new(Session {
            open_id,
            root: root.path().to_path_buf(),
            cancellation,
            waiting: Mutex::new(Waiting {
                jobs: VecDeque::new(),
                idle: Some(Told {
                    folder: OpenFolder::new(root, open_id),
                    receiver,
                }),
            }),
        });
        let replaced = locked(&self.by_window).insert(window.to_string(), Arc::clone(&session));
        if let Some(replaced) = replaced {
            replaced.cancellation.cancel();
        }
        session.ask(Job::Open);
        OpenVaultIdentity {
            open_id,
            revision: 1,
        }
    }

    pub(super) fn resync(&self, window: &str, open_id: u32) -> Result<(), OpenVaultError> {
        self.session(window, open_id)?.ask(Job::Resync);
        Ok(())
    }

    /// Answers `question` from the folder `window` holds at `stamp`, in turn behind every batch
    /// that came before it, on the read pool. Refused as `stale-open` when the window holds
    /// another open or lets this one go before the turn comes, and as `stale-revision` when a batch
    /// moved the folder past `stamp.revision` first; a panic inside `question` is `read-failed`,
    /// and the folder stays held as it was.
    #[cfg_attr(
        not(test),
        expect(
            dead_code,
            reason = "round 2b's answers (graph, validation, library) ask through it"
        )
    )]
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
        let sessions: Vec<Arc<Session>> = locked(&self.by_window)
            .values()
            .filter(|session| session.root == root)
            .cloned()
            .collect();
        for session in sessions {
            session.ask(Job::Apply(changed.clone()));
        }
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
}

impl Receiver for Page {
    fn message(&mut self, message: FolderMessage) {
        if self.channel.send(message).is_err() {
            // Nobody hears this open any more.
            self.cancellation.cancel();
        }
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

fn granted_root(root_path: &str) -> Result<VaultRoot, OpenVaultError> {
    let root = canonical_root(root_path).map_err(|reason| {
        let not_granted = OpenVaultError::VaultRootNotGranted;
        if reason == not_granted.code() {
            not_granted
        } else {
            OpenVaultError::ReadFailed
        }
    })?;
    VaultRoot::open(&root).map_err(|_| OpenVaultError::ReadFailed)
}

/// Opens a granted folder in this window: answers with the open's identity at once and sends the
/// folder over `messages`, which may carry the first of them before the answer arrives. The
/// window's folder before it is let go. The folder is watched before it is read, so a file saved
/// during the read comes as the first batch after it.
#[tauri::command]
pub(crate) async fn open_vault_start(
    webview: tauri::Webview,
    folders: tauri::State<'_, HeldFolders>,
    opens: tauri::State<'_, OpenVaults>,
    watcher: tauri::State<'_, VaultWatcherState>,
    root_path: String,
    messages: Channel<FolderMessage>,
) -> Result<OpenVaultIdentity, String> {
    let root = run_on(Pool::Read, move || granted_root(&root_path)).await?;
    if watch_folder(webview.app_handle(), &watcher, root.path()).is_err() {
        // The folder still opens; it follows no saved file until the watcher starts.
        log::warn!("the open folder is not watched");
    }
    let open_id = opens.next_open_id();
    let cancellation = Arc::new(Cancellation::default());
    let page = Page {
        app: webview.app_handle().clone(),
        window: webview.label().to_string(),
        open_id,
        channel: messages,
        cancellation: Arc::clone(&cancellation),
    };
    Ok(folders.start(webview.label(), root, open_id, cancellation, Box::new(page)))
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
