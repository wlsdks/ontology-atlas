#[cfg(target_os = "linux")]
mod read_folders;

use super::scope::canonical_root;
use super::walk::{file_id, vault_change_is_visible};
#[cfg(not(target_os = "linux"))]
use notify_debouncer_full::notify::RecursiveMode;
use notify_debouncer_full::notify::{self, RecommendedWatcher};
use notify_debouncer_full::{
    Config, DebounceEventHandler, DebounceEventResult, DebouncedEvent, Debouncer, NoCache,
    new_debouncer_opt,
};
#[cfg(target_os = "linux")]
use read_folders::{RunningWatcher, run_watcher};
use serde::Serialize;
use std::collections::BTreeSet;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State};

use vault_index::Volume;

/// Past this many paths in one debounced batch, re-reading the folder is the cheaper answer.
const VAULT_CHANGE_MAX_PATHS: usize = 10_000;

/// What is at a changed path now, judged the way the vault walk judges it: by `lstat`, never
/// through a link, so a link or anything under a linked folder is `Other` and is not walked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum VaultPathKind {
    File,
    Directory,
    Missing,
    Other,
}

/// One changed path. A stamp is read when the batch is built, so it may already be stale by
/// the time it is used; the next event or the focus check corrects that. Never a write target.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultPathChange {
    /// Relative to the canonical vault root, `/`-separated on every platform, valid UTF-8.
    pub path: String,
    pub kind: VaultPathKind,
    /// Files only: milliseconds since the Unix epoch, bytes and `file_id`, as a stamped folder listing reports.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_modified: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_id: Option<u64>,
}

/// The payload of `vault-changed` and the one shape a vault change takes in this app; a second
/// consumer (a search index) reads this type from the same watcher rather than starting another.
///
/// `changes` lists every path the walk or a sidecar reader would see differently, sorted and
/// deduplicated. `rescan` means the paths are not the whole story — the OS dropped events, a path
/// could not be expressed relative to the root, the batch passed `VAULT_CHANGE_MAX_PATHS`, or the
/// watcher itself failed —
/// and `changes` is then empty: re-read the folder. `root` is the watched folder as
/// `start_vault_watch` returned it, so a batch from a folder the app has since left is dropped.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultChangeBatch {
    pub root: String,
    pub changes: Vec<VaultPathChange>,
    pub rescan: bool,
}

/// `root`-relative and `/`-joined, or `None` for the root itself (`Some("")`) or a path outside
/// it or not valid UTF-8 (`None`). Windows `\\?\` roots strip like any other prefix.
fn relative_change_path(root: &Path, path: &Path) -> Option<String> {
    let relative = path.strip_prefix(root).ok()?;
    let mut parts = Vec::new();
    for component in relative.components() {
        match component {
            Component::Normal(part) => parts.push(part.to_str()?),
            Component::CurDir => {}
            _ => return None,
        }
    }
    Some(parts.join("/"))
}

fn millis(time: std::io::Result<std::time::SystemTime>) -> Option<u64> {
    let since = time.ok()?.duration_since(UNIX_EPOCH).ok()?;
    u64::try_from(since.as_millis()).ok()
}

/// One `lstat` per path segment: a linked folder on the way makes the path `Other`, as the walk
/// never enters one.
fn stamp_change(root: &Path, volume: &Volume, relative: &str) -> VaultPathChange {
    let change = |kind| VaultPathChange {
        path: relative.to_string(),
        kind,
        last_modified: None,
        size: None,
        file_id: None,
    };
    let mut current = root.to_path_buf();
    let mut parts = relative.split('/').peekable();
    while let Some(part) = parts.next() {
        current.push(part);
        let Ok(metadata) = fs::symlink_metadata(&current) else {
            return change(VaultPathKind::Missing);
        };
        let file_type = metadata.file_type();
        if file_type.is_symlink() {
            return change(VaultPathKind::Other);
        }
        if parts.peek().is_some() {
            if file_type.is_dir() {
                continue;
            }
            return change(VaultPathKind::Missing);
        }
        if file_type.is_dir() {
            return change(VaultPathKind::Directory);
        }
        if !file_type.is_file() {
            return change(VaultPathKind::Other);
        }
        return VaultPathChange {
            last_modified: millis(metadata.modified()),
            size: Some(metadata.len()),
            file_id: file_id(volume, &metadata),
            ..change(VaultPathKind::File)
        };
    }
    change(VaultPathKind::Missing)
}

impl VaultChangeBatch {
    /// The whole folder may differ and no path says where: the page reads it again.
    fn rescan_of(root: &Path) -> Self {
        Self {
            root: root.to_string_lossy().into_owned(),
            changes: Vec::new(),
            rescan: true,
        }
    }

    /// What the page is told of one answer of the watcher. A failed watcher names no path it
    /// missed, so it asks for a rescan rather than leaving the screen to the slow poll.
    fn from_result(root: &Path, result: &DebounceEventResult) -> Option<Self> {
        match result {
            Ok(events) => Self::from_events(root, events),
            Err(_) => Some(Self::rescan_of(root)),
        }
    }

    /// `None` when nothing in the batch changes what the app reads. O(paths · depth) `lstat`s.
    pub(crate) fn from_events(root: &Path, events: &[DebouncedEvent]) -> Option<Self> {
        let mut rescan = false;
        let mut paths = BTreeSet::new();
        for event in events {
            rescan |= event.need_rescan();
            for path in &event.paths {
                if !vault_change_is_visible(root, path) {
                    continue;
                }
                match relative_change_path(root, path) {
                    // The root's own entry says nothing about what is inside it.
                    Some(relative) if relative.is_empty() => {}
                    Some(relative) => {
                        paths.insert(relative);
                    }
                    None => rescan = true,
                }
            }
        }
        if rescan || paths.len() > VAULT_CHANGE_MAX_PATHS {
            return Some(Self::rescan_of(root));
        }
        if paths.is_empty() {
            return None;
        }
        let volume = Volume::of(root);
        Some(Self {
            root: root.to_string_lossy().into_owned(),
            changes: paths
                .iter()
                .map(|relative| stamp_change(root, &volume, relative))
                .collect(),
            rescan: false,
        })
    }
}

type VaultDebouncer = Debouncer<RecommendedWatcher, NoCache>;

fn new_debouncer(tell: impl DebounceEventHandler) -> notify::Result<VaultDebouncer> {
    new_debouncer_opt(
        Config::default().with_timeout(Duration::from_millis(500)),
        tell,
        NoCache,
    )
}

/// A running watcher; dropping it ends the watch.
#[cfg(not(target_os = "linux"))]
struct RunningWatcher {
    #[expect(
        dead_code,
        reason = "holding it is the behaviour: dropping the debouncer stops the watcher"
    )]
    debouncer: VaultDebouncer,
}

/// macOS and Windows watch a folder with everything below it by one request.
#[cfg(not(target_os = "linux"))]
fn run_watcher(root: &Path, tell: impl DebounceEventHandler) -> notify::Result<RunningWatcher> {
    let mut debouncer = new_debouncer(tell)?;
    debouncer.watch(root, RecursiveMode::Recursive)?;
    Ok(RunningWatcher { debouncer })
}

/// Keeping the root lets a repeat call for the same folder skip rebuilding the
/// FSEvents stream.
struct VaultWatch {
    root: PathBuf,
    /// Set by the watcher's first failure, after which it may never report again.
    failed: Arc<AtomicBool>,
    #[expect(
        dead_code,
        reason = "holding it is the behaviour: dropping it stops the watcher"
    )]
    running: RunningWatcher,
}

impl VaultWatch {
    /// A failed watcher serves no folder, so the next ask for the same one starts another.
    fn serves(&self, root: &Path) -> bool {
        self.root == root && !self.failed.load(Ordering::Acquire)
    }
}

/// [`VaultChangeBatch::from_result`], remembering a failure for [`VaultWatch::serves`].
fn batch_of(
    root: &Path,
    failed: &AtomicBool,
    result: &DebounceEventResult,
) -> Option<VaultChangeBatch> {
    if result.is_err() {
        failed.store(true, Ordering::Release);
    }
    VaultChangeBatch::from_result(root, result)
}

/// Who hears of the watched folder. The root names them: their modules stand above the vault.
#[derive(Clone, Copy)]
pub struct WatchListeners {
    /// The search index is told that the watcher started on the folder, or failed there (`true`), or
    /// left it (`false`): what happened before is its next pass's to find.
    pub note_watching: fn(&Path, bool),
    /// The search index takes what changed, before a window or the page hears of it and asks for a pass.
    pub note_changes: fn(&Path, &VaultChangeBatch),
    /// The windows that hold the folder.
    pub tell_held: fn(&AppHandle, &Path, &VaultChangeBatch),
}

/// Keeps the watcher alive for the app's lifetime.
pub struct VaultWatcherState {
    watch: Mutex<Option<VaultWatch>>,
    listeners: WatchListeners,
}

impl VaultWatcherState {
    pub const fn telling(listeners: WatchListeners) -> Self {
        Self {
            watch: Mutex::new(None),
            listeners,
        }
    }
}

/// Hands each `VaultChangeBatch`, debounced 500ms, to the windows that hold the folder, then emits
/// it as `vault-changed` for what a refresh reads. Idempotent per canonical
/// root while its watcher works, so the page may ask again and again; a replaced debouncer drops on a
/// background thread because FSEvents teardown joins its run loop.
/// Deliberately `async` with no await: Tauri then runs it off the macOS main thread.
/// Returns the canonical root every batch from this watcher names in `root`.
#[expect(
    clippy::unused_async,
    reason = "Tauri runs an async command off the main thread"
)]
#[tauri::command]
pub async fn start_vault_watch(
    app: AppHandle,
    root_path: String,
    state: State<'_, VaultWatcherState>,
) -> Result<String, String> {
    let canonical = canonical_root(&root_path)?;
    watch_folder(&app, &state, &canonical)
}

/// Watches the canonical folder `canonical`, as [`start_vault_watch`] does: each batch goes to every
/// window that holds the folder (`open_vault::session`), then to the page as `vault-changed`.
pub fn watch_folder(
    app: &AppHandle,
    state: &VaultWatcherState,
    canonical: &Path,
) -> Result<String, String> {
    let canonical = canonical.to_path_buf();
    let watched = canonical.to_string_lossy().into_owned();
    let mut watch = state
        .watch
        .lock()
        .map_err(|_| "vault watcher state poisoned".to_string())?;
    if watch
        .as_ref()
        .is_some_and(|existing| existing.serves(&canonical))
    {
        log::debug!("vault watcher reused at {}", canonical.display());
        return Ok(watched);
    }
    let app_handle = app.clone();
    let WatchListeners {
        note_watching,
        note_changes,
        tell_held,
    } = state.listeners;
    let watched_root = canonical.clone();
    let failed = Arc::new(AtomicBool::new(false));
    let has_failed = Arc::clone(&failed);
    let running = run_watcher(&canonical, move |result: DebounceEventResult| {
        if let Err(errors) = &result {
            // What the failure hid is the next index pass's to find.
            note_watching(&watched_root, true);
            for error in errors {
                // `error.kind` only: the full error embeds note file names, which are meaning.
                log::warn!("vault watcher error: {:?}", error.kind);
            }
        }
        if let Some(batch) = batch_of(&watched_root, &has_failed, &result) {
            // Before the event, so the pass the page asks for finds these paths.
            note_changes(&watched_root, &batch);
            tell_held(&app_handle, &watched_root, &batch);
            let _ = app_handle.emit("vault-changed", batch);
        }
    })
    .map_err(|err| err.to_string())?;
    log::info!("vault watcher started at {}", canonical.display());
    let swept_root = canonical.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let removed = super::temporary_files::sweep::sweep_stale_temporaries(
            &swept_root,
            std::time::SystemTime::now(),
            super::temporary_files::sweep::STALE_AFTER,
        );
        if removed > 0 {
            log::info!("removed {removed} stale temporary file(s) from the vault");
        }
    });
    note_watching(&canonical, true);
    let watched_now = canonical.clone();
    let previous = watch.replace(VaultWatch {
        root: canonical,
        failed,
        running,
    });
    drop(watch);
    if let Some(previous) = previous {
        // Restarting on the same folder keeps it watched; only a folder left behind is not.
        if previous.root != watched_now {
            note_watching(&previous.root, false);
        }
        // Dropping joins the watcher thread at an unbounded cost the UI thread cannot pay.
        std::thread::spawn(move || drop(previous));
    }
    Ok(watched)
}

#[cfg(test)]
mod tests {
    use super::*;
    use notify_debouncer_full::notify::{Event, EventKind, event::Flag};
    use std::time::Instant;

    fn vault(name: &str) -> crate::test_folder::TestFolder {
        crate::test_folder::TestFolder::canonical(&format!("watch-{name}"))
    }

    fn batch(root: &Path, relatives: &[&str]) -> Option<VaultChangeBatch> {
        let mut event = Event::new(EventKind::Any);
        for relative in relatives {
            event = event.add_path(root.join(relative));
        }
        VaultChangeBatch::from_events(root, &[DebouncedEvent::new(event, Instant::now())])
    }

    #[test]
    fn reports_each_visible_path_once_relative_sorted_and_stamped() {
        let root = vault("paths");
        fs::create_dir_all(root.join("notes/deep")).unwrap();
        fs::create_dir_all(root.join(".git")).unwrap();
        fs::write(root.join("notes/deep/b.md"), "# B").unwrap();
        fs::write(root.join("a.md"), "# A!").unwrap();
        let reported = batch(
            &root,
            &[
                "notes/deep/b.md",
                "a.md",
                "gone.md",
                "notes/deep",
                ".git/index",
                "a.md",
            ],
        )
        .unwrap();
        assert!(!reported.rescan);
        assert_eq!(
            reported.root,
            root.to_string_lossy(),
            "the batch names its watcher's folder"
        );
        let kinds: Vec<_> = reported
            .changes
            .iter()
            .map(|change| (change.path.as_str(), change.kind))
            .collect();
        assert_eq!(
            kinds,
            vec![
                ("a.md", VaultPathKind::File),
                ("gone.md", VaultPathKind::Missing),
                ("notes/deep", VaultPathKind::Directory),
                ("notes/deep/b.md", VaultPathKind::File),
            ]
        );
        let a = &reported.changes[0];
        assert_eq!(a.size, Some(4));
        assert_eq!(
            u128::from(a.last_modified.unwrap()),
            super::super::walk::metadata_mtime_ms(&root.join("a.md")).unwrap()
        );
        assert_eq!(batch(&root, &[".git/index", ".DS_Store"]), None);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn the_payload_is_the_shape_the_app_parses() {
        let payload = VaultChangeBatch {
            root: "/Users/dana/vault".into(),
            changes: vec![
                VaultPathChange {
                    path: "notes/a.md".into(),
                    kind: VaultPathKind::File,
                    last_modified: Some(1_700_000_000_000),
                    size: Some(12),
                    file_id: Some(7),
                },
                VaultPathChange {
                    path: "old".into(),
                    kind: VaultPathKind::Missing,
                    last_modified: None,
                    size: None,
                    file_id: None,
                },
            ],
            rescan: false,
        };
        assert_eq!(
            serde_json::to_value(payload).unwrap(),
            serde_json::json!({
                "root": "/Users/dana/vault",
                "changes": [
                    { "path": "notes/a.md", "kind": "file", "lastModified": 1_700_000_000_000u64, "size": 12, "fileId": 7 },
                    { "path": "old", "kind": "missing" }
                ],
                "rescan": false
            })
        );
    }

    #[test]
    fn dropped_events_or_an_unplaceable_path_ask_for_a_rescan_without_paths() {
        let root = vault("rescan");
        let dropped = Event::new(EventKind::Other)
            .set_flag(Flag::Rescan)
            .add_path(root.join(".git"));
        let reported =
            VaultChangeBatch::from_events(&root, &[DebouncedEvent::new(dropped, Instant::now())]);
        assert_eq!(
            reported,
            Some(VaultChangeBatch {
                root: root.to_string_lossy().into_owned(),
                changes: Vec::new(),
                rescan: true
            })
        );
        let outside = Event::new(EventKind::Any).add_path(PathBuf::from("/elsewhere/a.md"));
        assert!(
            VaultChangeBatch::from_events(&root, &[DebouncedEvent::new(outside, Instant::now())])
                .unwrap()
                .rescan
        );
        let many: Vec<String> = (0..=VAULT_CHANGE_MAX_PATHS)
            .map(|at| format!("n{at}.md"))
            .collect();
        let many: Vec<&str> = many.iter().map(String::as_str).collect();
        let reported = batch(&root, &many).unwrap();
        assert!(reported.rescan && reported.changes.is_empty());
        assert_eq!(
            batch(&root, &[""]),
            None,
            "the root's own entry is not a change"
        );
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn a_failed_watcher_asks_for_a_rescan_of_its_folder() {
        use notify_debouncer_full::notify::Error;
        let root = vault("failed");
        for failure in [vec![Error::generic("the stream ended")], Vec::new()] {
            assert_eq!(
                VaultChangeBatch::from_result(&root, &Err(failure)),
                Some(VaultChangeBatch {
                    root: root.to_string_lossy().into_owned(),
                    changes: Vec::new(),
                    rescan: true
                })
            );
        }
        assert_eq!(VaultChangeBatch::from_result(&root, &Ok(Vec::new())), None);
    }

    #[test]
    fn a_watcher_is_reused_for_its_folder_until_it_fails() {
        use notify_debouncer_full::notify::Error;
        let [root, other] = ["reused", "other"].map(vault);
        let watch = VaultWatch {
            root: root.to_path_buf(),
            failed: Arc::default(),
            running: run_watcher(&root, |_: DebounceEventResult| {}).unwrap(),
        };
        let told = |result: DebounceEventResult| batch_of(&root, &watch.failed, &result);
        assert_eq!(told(Ok(Vec::new())), None);
        assert!(watch.serves(&root) && !watch.serves(&other));
        assert!(told(Err(vec![Error::generic("the stream ended")])).is_some());
        assert!(!watch.serves(&root), "the next ask starts another watcher");
    }

    /// Two files unpacked from one archive share their time, and may share their length.
    #[cfg(unix)]
    #[test]
    fn two_files_that_swap_names_are_told_apart_by_every_stamp_the_page_compares() {
        let root = vault("swap");
        let packed = UNIX_EPOCH + Duration::from_secs(1_700_000_000);
        for (name, text) in [("a.md", "# A"), ("b.md", "# B")] {
            fs::write(root.join(name), text).unwrap();
            let file = fs::File::options().write(true).open(root.join(name));
            file.unwrap().set_modified(packed).unwrap();
        }
        let root_path = root.to_string_lossy().into_owned();
        // As the event and a folder listing each answer `a.md` and `b.md`.
        let stamps = || {
            let without_name = |mut entry: serde_json::Value| {
                for key in ["path", "relativePath", "name", "kind"] {
                    entry.as_object_mut().unwrap().remove(key);
                }
                entry
            };
            let event = serde_json::to_value(batch(&root, &["a.md", "b.md"])).unwrap();
            let listing = super::super::walk::list_vault_directory(
                root_path.clone(),
                String::new(),
                None,
                Some(true),
            );
            let listing = serde_json::to_value(listing.unwrap()).unwrap();
            [event["changes"].clone(), listing].map(|entries| {
                let entries = entries.as_array().unwrap().clone();
                entries.into_iter().map(without_name).collect::<Vec<_>>()
            })
        };
        let [event, listing] = stamps();
        assert_eq!(event, listing, "one file, one stamp");
        assert_ne!(event[0], event[1]);

        fs::rename(root.join("a.md"), root.join("held.md")).unwrap();
        fs::rename(root.join("b.md"), root.join("a.md")).unwrap();
        fs::rename(root.join("held.md"), root.join("b.md")).unwrap();

        let swapped = [event[1].clone(), event[0].clone()];
        assert_eq!(stamps(), [swapped.to_vec(), swapped.to_vec()]);
    }

    #[test]
    fn a_nested_path_is_slash_joined_whatever_the_platform_separator() {
        let root = PathBuf::from("vault-root");
        let nested = root.join("notes").join("deep").join("a.md");
        assert_eq!(
            relative_change_path(&root, &nested).as_deref(),
            Some("notes/deep/a.md")
        );
        assert_eq!(relative_change_path(&root, Path::new("other/a.md")), None);
    }

    /// The payload names paths in UTF-8 only; the walk lists such a note lossily, so a reread finds it.
    #[cfg(unix)]
    #[test]
    fn a_note_whose_name_is_not_utf8_asks_for_a_rescan() {
        use std::os::unix::ffi::OsStrExt;
        let root = vault("not-utf8");
        let note = root.join(std::ffi::OsStr::from_bytes(b"caf\xe9.md"));
        let event = Event::new(EventKind::Any).add_path(note);
        let reported =
            VaultChangeBatch::from_events(&root, &[DebouncedEvent::new(event, Instant::now())])
                .unwrap();
        assert!(reported.rescan && reported.changes.is_empty());
    }

    /// A panic escaping the FSEvents callback aborts the process or unwinds through macOS's run
    /// loop and ends the watch; it must end only that one notice, and later notices still arrive.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_panic_inside_the_fsevents_callback_leaves_the_app_and_the_watch_running() {
        use notify_debouncer_full::notify::{Watcher, recommended_watcher};
        use std::sync::atomic::{AtomicBool, Ordering};
        use std::sync::mpsc;
        let root = vault("callback-panic");
        let (notices, received) = mpsc::channel();
        let panicked = AtomicBool::new(false);
        let mut watcher =
            recommended_watcher(move |event: notify_debouncer_full::notify::Result<Event>| {
                let _ = notices.send(event.is_ok());
                assert!(
                    panicked.swap(true, Ordering::SeqCst),
                    "a handler panic inside the FSEvents callback"
                );
            })
            .unwrap();
        watcher.watch(&root, RecursiveMode::Recursive).unwrap();
        // macOS can deliver seconds late under load, so keep writing until two notices arrive.
        let deadline = Instant::now() + Duration::from_secs(30);
        let mut arrived = 0;
        let mut write = 0;
        while arrived < 2 && Instant::now() < deadline {
            fs::write(root.join(format!("note-{write}.md")), "x").unwrap();
            write += 1;
            if received.recv_timeout(Duration::from_millis(500)) == Ok(true) {
                arrived += 1;
            }
        }
        assert_eq!(arrived, 2, "a notice after the panic arrives");
        drop(watcher);
        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn a_link_or_a_path_through_a_linked_folder_is_not_a_walked_file() {
        use std::os::unix::fs::symlink;
        let root = vault("links");
        fs::create_dir_all(root.join("real")).unwrap();
        fs::write(root.join("real/a.md"), "# A").unwrap();
        symlink(root.join("real/a.md"), root.join("alias.md")).unwrap();
        symlink(root.join("real"), root.join("linked")).unwrap();
        let reported = batch(&root, &["alias.md", "linked/a.md", "real/a.md/below.md"]).unwrap();
        let kinds: Vec<_> = reported
            .changes
            .iter()
            .map(|change| (change.path.as_str(), change.kind))
            .collect();
        assert_eq!(
            kinds,
            vec![
                ("alias.md", VaultPathKind::Other),
                ("linked/a.md", VaultPathKind::Other),
                ("real/a.md/below.md", VaultPathKind::Missing),
            ]
        );
        let _ = fs::remove_dir_all(&root);
    }
}
