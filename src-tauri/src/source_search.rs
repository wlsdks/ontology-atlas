//! The Library's source search: one query against the text of the folder's sources, answered by the
//! first passage of each file that holds it and how many do. A screen gets those and never the text.
//!
//! The text is read through the checks of `source_text` once, folded (`SearchableUnits`) and kept per
//! window until the search closes, another folder is searched or the window goes, so a keystroke
//! costs a look at each file's stamp and a pass over the kept text. Kept text is used only for the
//! version of the file it was read from, and never grows past [`KEPT_MAX_BYTES`]. Every request
//! carries a number: a newer one ends an older one at its next file, and the file being read then is
//! kept for the newer one.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, TryLockError};
use std::time::{Duration, Instant};

use confined_files::{FileStamp, now_nanoseconds};
use raw_source_text::{SearchableUnits, SourceFormat, Unit, UnitMatches, UnitNeedle};
use serde::Serialize;

use crate::blocking::run_blocking;
use crate::source_text::SourceFolder;

/// The most files one search reads. The screen plans within it and says when it left files out
/// (`use-source-search.ts`), so a request past it is a fault and is refused.
const MAX_FILES: usize = 200;
/// The most bytes of files one search reads, in the order asked. The screen plans by the sizes of
/// its listing; this counts the files as they are now.
const MAX_BYTES: u64 = 20 * 1024 * 1024;
/// The most memory the kept text of one window takes. Ordinary text within [`MAX_BYTES`] fits; a
/// DOCX or XLSX can unpack past it, and is then searched but read again at the next keystroke.
const KEPT_MAX_BYTES: usize = 64 * 1024 * 1024;
/// Files read at once.
const READERS: usize = 4;
/// Answers that land within this of each other travel as one progress message.
const PROGRESS_INTERVAL: Duration = Duration::from_millis(50);

/// The request was outdated by a newer one, the search closed or the window went.
const CANCELLED: &str = "cancelled";
const TOO_MANY_FILES: &str = "source-search-too-many-files";

struct SourceSearchRequest {
    root_path: String,
    /// What to look for, already in lower case; the text is folded, this is not.
    needle: String,
    /// The files to search, inside the folder, in the order that decides which of them fit.
    paths: Vec<String>,
}

/// One file that holds the needle.
#[derive(Debug, Clone, Serialize)]
pub(crate) struct SourceSearchHit {
    /// The file's place in the request's `paths`.
    file: usize,
    /// How many of its units hold the needle.
    matches: usize,
    /// The first of them, as `read_source_units` gives it but for a long text, of which only the part
    /// around the needle is sent (`raw_source_text::EXCERPT_MAX_BYTES`).
    unit: Unit,
}

/// Files answered while others are still being read.
#[derive(Debug, Clone, Default, Serialize)]
pub(crate) struct SourceSearchProgress {
    /// Their places in the request's `paths`.
    read: Vec<usize>,
    hits: Vec<SourceSearchHit>,
    /// Those of them that could not be read. The reply says so.
    #[serde(skip)]
    unread: Vec<usize>,
    /// One of them held more text than a search takes from a file. The reply says so.
    #[serde(skip)]
    past_limit: bool,
}

impl SourceSearchProgress {
    fn add(&mut self, file: usize, answer: FileAnswer) {
        self.read.push(file);
        match answer {
            FileAnswer::Found(found) => self.hits.push(SourceSearchHit {
                file,
                matches: found.count,
                unit: found.first,
            }),
            FileAnswer::Nothing => {}
            FileAnswer::Unread => self.unread.push(file),
            FileAnswer::PastLimit => self.past_limit = true,
        }
    }

    fn append(&mut self, mut other: Self) {
        self.read.append(&mut other.read);
        self.hits.append(&mut other.hits);
        self.unread.append(&mut other.unread);
        self.past_limit |= other.past_limit;
    }
}

/// What one file answered.
#[derive(Debug, PartialEq)]
enum FileAnswer {
    Found(UnitMatches),
    /// It does not hold the needle, or is of a kind no reader takes text from.
    Nothing,
    /// It may hold the needle: the file could not be read.
    Unread,
    /// It holds more text than a search takes from a file, and was not searched.
    PastLimit,
}

/// The whole answer, whatever progress said before it.
#[derive(Debug, Serialize)]
pub(crate) struct SourceSearchReply {
    /// In the order of the request's `paths`.
    hits: Vec<SourceSearchHit>,
    /// Files were left out: those past [`MAX_BYTES`], when they were larger than the screen's listing
    /// said, or one with more text than a search takes from a file.
    capped: bool,
    /// The files that could not be read, so a missing hit says nothing about them.
    unread: Vec<usize>,
}

/// Searches the sources a screen lists for one needle ([`SourceSearchRequest`]). `number` is higher
/// than every one this window sent before, for a search or a close.
#[tauri::command]
pub(crate) async fn search_source_units(
    webview: tauri::Webview,
    searches: tauri::State<'_, SourceSearches>,
    root_path: String,
    number: u64,
    needle: String,
    paths: Vec<String>,
    progress: tauri::ipc::Channel<SourceSearchProgress>,
) -> Result<SourceSearchReply, String> {
    let turn = searches.begin(webview.label(), number)?;
    let request = SourceSearchRequest {
        root_path,
        needle,
        paths,
    };
    run_blocking(move || {
        search(&turn, &request, now_nanoseconds(), &|landed| {
            // A page that has gone has no use for the answer.
            let _ = progress.send(landed);
        })
    })
    .await
}

/// Drops the window's kept text, unless a search numbered higher has started since.
#[tauri::command]
pub(crate) async fn close_source_search(
    webview: tauri::Webview,
    searches: tauri::State<'_, SourceSearches>,
    number: u64,
) -> Result<(), String> {
    searches.close(webview.label(), number);
    Ok(())
}

/// The open source search of each window.
#[derive(Default)]
pub(crate) struct SourceSearches {
    by_window: Mutex<HashMap<String, Arc<WindowSearch>>>,
}

impl SourceSearches {
    fn window(&self, label: &str) -> Arc<WindowSearch> {
        Arc::clone(lock(&self.by_window).entry(label.to_string()).or_default())
    }

    fn begin(&self, label: &str, number: u64) -> Result<SearchTurn, String> {
        let window = self.window(label);
        if window.latest.fetch_max(number, Ordering::SeqCst) >= number {
            return Err(CANCELLED.to_string());
        }
        Ok(SearchTurn { window, number })
    }

    fn close(&self, label: &str, number: u64) {
        self.window(label).close(number);
    }

    /// Ends the window's search and drops its text: the page reloaded or the window closed.
    pub(crate) fn forget_window(&self, label: &str) {
        let forgotten = lock(&self.by_window).remove(label);
        if let Some(window) = forgotten {
            window.close(u64::MAX);
        }
    }
}

#[derive(Default)]
struct WindowSearch {
    latest: AtomicU64,
    kept: Mutex<Arc<KeptSources>>,
}

impl WindowSearch {
    fn close(&self, number: u64) {
        let mut kept = lock(&self.kept);
        if self.latest.fetch_max(number, Ordering::SeqCst) < number {
            *kept = Arc::default();
        }
    }
}

/// One request's claim to be its window's newest.
struct SearchTurn {
    window: Arc<WindowSearch>,
    number: u64,
}

impl SearchTurn {
    fn check(&self) -> Result<(), String> {
        if self.window.latest.load(Ordering::SeqCst) == self.number {
            Ok(())
        } else {
            Err(CANCELLED.to_string())
        }
    }

    /// What the window keeps of the folder at `root`; another folder's text is dropped for it.
    fn kept_of(&self, root: &Path) -> Result<Arc<KeptSources>, String> {
        let mut kept = lock(&self.window.kept);
        // Under the lock `close` takes, so a search that closed cannot start keeping text again.
        self.check()?;
        if kept.root != root {
            *kept = Arc::new(KeptSources {
                root: root.to_path_buf(),
                ..KeptSources::default()
            });
        }
        Ok(Arc::clone(&kept))
    }
}

/// The folded text of one folder's sources, by path.
#[derive(Default)]
struct KeptSources {
    root: PathBuf,
    files: Mutex<HashMap<String, Arc<KeptPlace>>>,
    bytes: Arc<AtomicUsize>,
}

/// Where one file's text is kept. It is held locked while the file is read, so a newer search waits
/// for that read instead of starting another.
type KeptPlace = Mutex<Option<KeptSource>>;

struct KeptSource {
    stamp: FileStamp,
    text: SourceText,
    _room: KeptRoom,
}

enum SourceText {
    Units(SearchableUnits),
    /// No reader cuts the file.
    None,
    /// A reader took these bytes and found no text it can cut, as in a damaged file.
    Unreadable,
    /// More than a search takes from one file. Only that is kept, so the file is not unpacked again at
    /// the next keystroke.
    PastLimit,
}

impl SourceText {
    fn read(path: &str, bytes: &[u8]) -> Self {
        match SearchableUnits::read(path, bytes) {
            Ok(units) => Self::Units(units),
            Err(error) if error.is_too_much() => Self::PastLimit,
            Err(_) => Self::Unreadable,
        }
    }

    fn find(&self, needle: &UnitNeedle<'_>) -> FileAnswer {
        match self {
            Self::Units(units) => units
                .find(needle)
                .map_or(FileAnswer::Nothing, FileAnswer::Found),
            Self::None => FileAnswer::Nothing,
            Self::Unreadable => FileAnswer::Unread,
            Self::PastLimit => FileAnswer::PastLimit,
        }
    }

    fn kept_bytes(&self) -> usize {
        match self {
            Self::Units(units) => units.kept_bytes(),
            Self::None | Self::Unreadable | Self::PastLimit => 0,
        }
    }
}

/// Part of [`KEPT_MAX_BYTES`], given back when the text it was taken for is dropped.
struct KeptRoom {
    bytes: usize,
    taken: Arc<AtomicUsize>,
}

impl KeptRoom {
    fn take(taken: &Arc<AtomicUsize>, bytes: usize) -> Option<Self> {
        taken
            .try_update(Ordering::SeqCst, Ordering::SeqCst, |taken| {
                taken
                    .checked_add(bytes)
                    .filter(|total| *total <= KEPT_MAX_BYTES)
            })
            .ok()?;
        Some(Self {
            bytes,
            taken: Arc::clone(taken),
        })
    }
}

impl Drop for KeptRoom {
    fn drop(&mut self) {
        self.taken.fetch_sub(self.bytes, Ordering::SeqCst);
    }
}

/// A file this search looks in, and the version of it that is there now.
struct PlannedFile<'r> {
    file: usize,
    path: &'r str,
    stamp: FileStamp,
}

impl KeptSources {
    fn place(&self, path: &str) -> Arc<KeptPlace> {
        Arc::clone(lock(&self.files).entry(path.to_string()).or_default())
    }

    /// Drops the text of every file this search does not look in: no longer listed, gone, or past
    /// the limit.
    fn retain(&self, searched: &HashSet<&str>) {
        lock(&self.files).retain(|path, _| searched.contains(path.as_str()));
    }

    /// The answer from kept text, or `None` when this version of the file is not kept yet.
    fn find(&self, planned: &PlannedFile<'_>, needle: &UnitNeedle<'_>) -> Option<FileAnswer> {
        let place = self.place(planned.path);
        let kept = match place.try_lock() {
            Ok(kept) => kept,
            Err(TryLockError::Poisoned(kept)) => kept.into_inner(),
            // Being read for an older search; the readers wait for it.
            Err(TryLockError::WouldBlock) => return None,
        };
        let kept = kept.as_ref().filter(|kept| kept.stamp == planned.stamp)?;
        Some(kept.text.find(needle))
    }

    /// The answer from the file itself, whose text is then kept when it fits, or `None` once `turn` is
    /// outdated. A file changed in the last moments before `asked_at_ns` is not kept: its stamp cannot
    /// yet tell the next change.
    fn read(
        &self,
        turn: &SearchTurn,
        folder: &SourceFolder<'_>,
        planned: &PlannedFile<'_>,
        needle: &UnitNeedle<'_>,
        asked_at_ns: i128,
    ) -> Option<FileAnswer> {
        let place = self.place(planned.path);
        let mut kept = lock(&place);
        if let Some(kept) = kept.as_ref().filter(|kept| kept.stamp == planned.stamp) {
            return Some(kept.text.find(needle));
        }
        // Asked again after the wait for the file: each keystroke meanwhile outdated the one before,
        // and only the newest reads it.
        turn.check().ok()?;
        // The old version's room is free before the new one asks for its own.
        *kept = None;
        let (stamp, text) = if !SourceFormat::of_file(planned.path).has_reader() {
            (planned.stamp, SourceText::None)
        } else {
            match folder.snapshot(planned.path) {
                Ok(read) => (read.stamp, SourceText::read(planned.path, &read.bytes)),
                // Not kept: the next keystroke asks the disk again.
                Err(_) => return Some(FileAnswer::Unread),
            }
        };
        let answer = text.find(needle);
        *kept = stamp
            .is_settled_at(asked_at_ns)
            .then(|| KeptRoom::take(&self.bytes, text.kept_bytes()))
            .flatten()
            .map(|room| KeptSource {
                stamp,
                text,
                _room: room,
            });
        Some(answer)
    }
}

/// `asked_at_ns` is the time now; a file younger than its stamp can prove is read and not kept.
fn search(
    turn: &SearchTurn,
    request: &SourceSearchRequest,
    asked_at_ns: i128,
    progress: &dyn Fn(SourceSearchProgress),
) -> Result<SourceSearchReply, String> {
    if request.paths.len() > MAX_FILES {
        return Err(TOO_MANY_FILES.to_string());
    }
    let folder = SourceFolder::open(&request.root_path)?;
    let kept = turn.kept_of(folder.path())?;
    let needle = UnitNeedle::new(&request.needle);

    let mut answered = SourceSearchProgress::default();
    let mut unread = Vec::new();
    let mut searched = HashSet::new();
    let mut capped = false;
    let mut bytes = 0_u64;
    for (file, path) in request.paths.iter().enumerate() {
        turn.check()?;
        // Gone since the listing, or leading out of the folder: not looked into.
        let Ok(stamp) = folder.stamp(path) else {
            answered.add(file, FileAnswer::Unread);
            continue;
        };
        bytes = bytes.saturating_add(stamp.size());
        if bytes > MAX_BYTES {
            capped = true;
            break;
        }
        searched.insert(path.as_str());
        let planned = PlannedFile { file, path, stamp };
        match kept.find(&planned, &needle) {
            Some(answer) => answered.add(file, answer),
            None => unread.push(planned),
        }
    }

    kept.retain(&searched);
    if !unread.is_empty() && !answered.read.is_empty() {
        progress(answered.clone());
    }
    let next = AtomicUsize::new(0);
    let (landed, landings) = mpsc::channel();
    std::thread::scope(|scope| {
        for _ in 0..READERS.min(unread.len()) {
            let landed = landed.clone();
            let (folder, kept, needle, unread, next) = (&folder, &kept, &needle, &unread, &next);
            scope.spawn(move || {
                while let Some(planned) = unread.get(next.fetch_add(1, Ordering::SeqCst)) {
                    if turn.check().is_err() {
                        break;
                    }
                    let Some(answer) = kept.read(turn, folder, planned, needle, asked_at_ns) else {
                        break;
                    };
                    if landed.send((planned.file, answer)).is_err() {
                        break;
                    }
                }
            });
        }
        drop(landed);
        while let Some((landed, more)) = landed_together(&landings) {
            // The last ones travel with the reply.
            if more && turn.check().is_ok() {
                progress(landed.clone());
            }
            answered.append(landed);
        }
    });
    turn.check()?;
    answered.hits.sort_by_key(|hit| hit.file);
    answered.unread.sort_unstable();
    Ok(SourceSearchReply {
        hits: answered.hits,
        capped: capped || answered.past_limit,
        unread: answered.unread,
    })
}

/// The answers that land within [`PROGRESS_INTERVAL`] of the next one, and whether readers are still
/// at work; `None` once they are done and every answer is taken.
fn landed_together(
    landings: &Receiver<(usize, FileAnswer)>,
) -> Option<(SourceSearchProgress, bool)> {
    let mut together = SourceSearchProgress::default();
    let (file, answer) = landings.recv().ok()?;
    together.add(file, answer);
    let until = Instant::now() + PROGRESS_INTERVAL;
    loop {
        match landings.recv_timeout(until.saturating_duration_since(Instant::now())) {
            Ok((file, answer)) => together.add(file, answer),
            Err(RecvTimeoutError::Timeout) => return Some((together, true)),
            Err(RecvTimeoutError::Disconnected) => return Some((together, false)),
        }
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

#[cfg(test)]
#[path = "source_search_tests.rs"]
mod tests;
