//! What the question desk read of each file, kept per window for the next question: a page's
//! claims and a source's units, each for the version of the file it was read from. A question then
//! costs a look at each file's stamp, and only a changed file is read again. The kept text never
//! grows past [`KEPT_MAX_BYTES`], is dropped when the window searches another folder, and goes
//! with the window.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use confined_files::{FileStamp, VaultRoot};
use name_match::desk::{PageClaims, SourcePassage};
use name_match::wire::PreparedSnapshot;
use raw_source_text::{SourceFile, SourceFormat, UnitKind, read_whole_source, reply_for};
use rayon::prelude::*;

use super::super::documents::{DOCUMENT_FILE_BYTES_MAX, is_visible_markdown};
use super::{DeskListedSource, DeskProgress};
use crate::open_vault::protocol::OpenVaultError;
use crate::open_vault::requests::Cancellation;
use crate::open_vault::session::granted_root;
use crate::source_text::SourceFolder;
use crate::vault::scope::normalize_relative_path;

/// The most memory one window's kept pages and sources take. A file that would pass it is
/// searched, and read again at the next question.
const KEPT_MAX_BYTES: usize = 64 * 1024 * 1024;

/// What a planned source gave this question.
#[derive(Debug, Clone)]
pub(crate) enum SourceRead {
    Read(Arc<Vec<SourcePassage>>),
    /// It could not be read, or gave no text.
    Unreadable,
    /// Its time is not the one the listing gave: it changed since, and is left out.
    Changed,
}

struct KeptFile<T> {
    stamp: FileStamp,
    value: Arc<T>,
    bytes: usize,
}

#[derive(Default)]
struct Kept {
    root: String,
    pages: HashMap<String, KeptFile<PageClaims>>,
    sources: HashMap<String, KeptFile<Vec<SourcePassage>>>,
    bytes: usize,
}

impl Kept {
    fn page(&self, path: &str, stamp: FileStamp) -> Option<Arc<PageClaims>> {
        self.pages
            .get(path)
            .filter(|kept| kept.stamp == stamp)
            .map(|kept| Arc::clone(&kept.value))
    }

    fn source(&self, path: &str, stamp: FileStamp) -> Option<Arc<Vec<SourcePassage>>> {
        self.sources
            .get(path)
            .filter(|kept| kept.stamp == stamp)
            .map(|kept| Arc::clone(&kept.value))
    }

    /// Keeps `value` for `path` in place of an older version, unless that would pass the budget.
    fn keep<T>(
        files: &mut HashMap<String, KeptFile<T>>,
        total: &mut usize,
        path: &str,
        file: KeptFile<T>,
    ) {
        if let Some(old) = files.remove(path) {
            *total -= old.bytes;
        }
        if *total + file.bytes <= KEPT_MAX_BYTES {
            *total += file.bytes;
            files.insert(path.to_string(), file);
        }
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The kept reads of each window.
#[derive(Default)]
pub(crate) struct QuestionDesks {
    by_window: Mutex<HashMap<String, Arc<Mutex<Kept>>>>,
}

impl QuestionDesks {
    #[expect(
        clippy::unnecessary_wraps,
        reason = "its signature matches the functions it stands beside, which can fail"
    )]
    /// The window's kept reads for `root_path`; another folder's are dropped first.
    pub(crate) fn folder(
        &self,
        window: &str,
        root_path: &str,
    ) -> Result<ReadFolder, OpenVaultError> {
        let kept = Arc::clone(lock(&self.by_window).entry(window.to_string()).or_default());
        {
            let mut held = lock(&kept);
            if held.root != root_path {
                *held = Kept {
                    root: root_path.to_string(),
                    ..Kept::default()
                };
            }
        }
        Ok(ReadFolder {
            root_path: root_path.to_string(),
            kept,
        })
    }

    /// Drops the window's kept reads: the page reloaded or the window closed.
    pub(crate) fn forget_window(&self, window: &str) {
        lock(&self.by_window).remove(window);
    }
}

/// One request's view of a window's kept reads in its folder.
pub(crate) struct ReadFolder {
    root_path: String,
    kept: Arc<Mutex<Kept>>,
}

/// A page's text, read inside the granted `root`: `None` for a file that is gone, not visible
/// Markdown, outside the folder through a link or over [`DOCUMENT_FILE_BYTES_MAX`].
fn read_page(root: &VaultRoot, path: &str) -> Option<(FileStamp, Option<String>)> {
    let relative = normalize_relative_path(path).ok()?;
    if !is_visible_markdown(&relative) {
        return None;
    }
    let file = root.confined_file(&relative)?;
    let stamp = file.stamp().ok()??;
    if stamp.size() > DOCUMENT_FILE_BYTES_MAX {
        return Some((stamp, None));
    }
    let snapshot = file.read_snapshot().ok()??;
    let text = String::from_utf8_lossy(&snapshot.bytes).into_owned();
    Some((snapshot.stamp, Some(text)))
}

/// A source's units as `read_source_units` gives them; empty when it has no text.
fn read_units(folder: &SourceFolder<'_>, path: &str) -> Option<(FileStamp, Vec<SourcePassage>)> {
    if !SourceFormat::of_file(path).has_reader() {
        return None;
    }
    let snapshot = folder.snapshot(path).ok()?;
    let file = SourceFile {
        relative_path: path,
        bytes: &snapshot.bytes,
        byte_length: snapshot.stamp.size(),
        sha256: String::new(),
        mtime_ms: snapshot.stamp.modified_whole_milliseconds(),
    };
    // Read through `reply_for`, so the size limit and the format come from the rule the screens use.
    let mut units = Vec::new();
    reply_for(file, |bytes, extension| {
        units = read_whole_source(bytes, extension)?.units;
        Ok(())
    })
    .ok()?;
    let passages = units
        .into_iter()
        .map(|unit| SourcePassage::new(unit.anchor, unit.text, unit.kind == UnitKind::Heading))
        .collect();
    Some((snapshot.stamp, passages))
}

#[expect(
    clippy::cast_precision_loss,
    reason = "a file time in milliseconds is far below 2^53"
)]
fn listed_time_matches(stamp: FileStamp, listed: f64) -> bool {
    stamp.modified_whole_milliseconds() as f64 == listed
}

#[cfg(test)]
impl ReadFolder {
    /// How many pages and sources the window keeps.
    pub(crate) fn kept_counts(&self) -> (usize, usize) {
        let kept = lock(&self.kept);
        (kept.pages.len(), kept.sources.len())
    }
}

/// What one file gave a request: kept from before, read now (to keep when it had settled), or
/// nothing to keep.
enum Outcome<'a, T> {
    Kept(Arc<T>),
    Read {
        path: &'a str,
        stamp: FileStamp,
        value: Arc<T>,
        settled: bool,
    },
    Unkept(Arc<T>),
}

impl<T> Outcome<'_, T> {
    fn value(&self) -> &Arc<T> {
        match self {
            Self::Kept(value) | Self::Unkept(value) | Self::Read { value, .. } => value,
        }
    }
}

impl ReadFolder {
    fn root(&self) -> Result<VaultRoot, OpenVaultError> {
        granted_root(&self.root_path)
    }

    /// The stamp of the visible Markdown file at `path` inside `root`, without opening it.
    fn page_stamp(root: &VaultRoot, path: &str) -> Option<FileStamp> {
        let relative = normalize_relative_path(path).ok()?;
        if !is_visible_markdown(&relative) {
            return None;
        }
        root.confined_file(&relative)?.stamp().ok()?
    }

    /// The claims of each page, in the order asked: `None` for one the Library has not read, which
    /// the question leaves out, and no claims for one that cannot be read now. O(bytes of the pages
    /// not kept) plus one stamp per page, on the calling pool's threads.
    pub(crate) fn read_pages(
        &self,
        names: &PreparedSnapshot,
        positions: &[(usize, bool)],
        cancellation: &Cancellation,
        asked_at: i128,
    ) -> Result<Vec<Option<Arc<PageClaims>>>, OpenVaultError> {
        let root = self.root()?;
        let outcomes: Vec<Option<Outcome<'_, PageClaims>>> = positions
            .par_iter()
            .map(|&(position, read_by_library)| {
                cancellation.check()?;
                let Some(path) = names.document_path(position).filter(|_| read_by_library) else {
                    return Ok(None);
                };
                let stamp = Self::page_stamp(&root, path);
                if let Some(claims) = stamp.and_then(|stamp| lock(&self.kept).page(path, stamp)) {
                    return Ok(Some(Outcome::Kept(claims)));
                }
                Ok(Some(match read_page(&root, path) {
                    Some((stamp, Some(text))) => Outcome::Read {
                        path,
                        stamp,
                        value: Arc::new(PageClaims::of_page(&text)),
                        settled: stamp.is_settled_at(asked_at),
                    },
                    Some((_, None)) | None => Outcome::Unkept(Arc::default()),
                }))
            })
            .collect::<Result<_, OpenVaultError>>()?;
        let mut kept = lock(&self.kept);
        let kept = &mut *kept;
        for outcome in outcomes.iter().flatten() {
            if let Outcome::Read {
                path,
                stamp,
                value,
                settled: true,
            } = outcome
            {
                let file = KeptFile {
                    stamp: *stamp,
                    value: Arc::clone(value),
                    bytes: value.kept_bytes() + path.len(),
                };
                Kept::keep(&mut kept.pages, &mut kept.bytes, path, file);
            }
        }
        Ok(outcomes
            .iter()
            .map(|outcome| outcome.as_ref().map(|outcome| Arc::clone(outcome.value())))
            .collect())
    }

    /// What each planned source gives, in plan order: its units, kept or read now, or why it gives
    /// none. Every source is first looked at by its stamp, and `progress` counts those settled
    /// without a read; it then counts each one read. O(bytes of the sources not kept).
    pub(crate) fn read_sources(
        &self,
        planned: &[&DeskListedSource],
        cancellation: &Cancellation,
        asked_at: i128,
        progress: &(dyn Fn(DeskProgress) + Sync),
    ) -> Result<Vec<SourceRead>, OpenVaultError> {
        let folder = SourceFolder::open(&self.root_path).map_err(|_| OpenVaultError::ReadFailed)?;
        let looked: Vec<Result<FileStamp, SourceRead>> = planned
            .iter()
            .map(|source| {
                let stamp = folder
                    .stamp(&source.path)
                    .map_err(|_| SourceRead::Unreadable)?;
                if !listed_time_matches(stamp, source.mtime) {
                    return Err(SourceRead::Changed);
                }
                match lock(&self.kept).source(&source.path, stamp) {
                    Some(passages) if passages.is_empty() => Err(SourceRead::Unreadable),
                    Some(passages) => Err(SourceRead::Read(passages)),
                    None => Ok(stamp),
                }
            })
            .collect();
        let settled = Mutex::new(as_count(
            looked.iter().filter(|looked| looked.is_err()).count(),
        ));
        progress(DeskProgress {
            read: *lock(&settled),
        });
        let outcomes: Vec<Outcome<'_, Vec<SourcePassage>>> = planned
            .par_iter()
            .zip(&looked)
            .map(|(source, looked)| {
                let Ok(_) = looked else {
                    return Ok(Outcome::Unkept(Arc::default()));
                };
                cancellation.check()?;
                let outcome = match read_units(&folder, &source.path) {
                    Some((stamp, passages)) if listed_time_matches(stamp, source.mtime) => {
                        Outcome::Read {
                            path: source.path.as_str(),
                            stamp,
                            value: Arc::new(passages),
                            settled: stamp.is_settled_at(asked_at),
                        }
                    }
                    _ => Outcome::Unkept(Arc::default()),
                };
                // Said under the lock, or two reads that end together arrive as "3 of 3", "2 of 3".
                let mut read = lock(&settled);
                *read += 1;
                progress(DeskProgress { read: *read });
                drop(read);
                Ok(outcome)
            })
            .collect::<Result<_, OpenVaultError>>()?;
        let mut kept = lock(&self.kept);
        let kept = &mut *kept;
        let reads = looked
            .into_iter()
            .zip(outcomes)
            .map(|(looked, outcome)| match (looked, outcome) {
                (Err(read), _) => read,
                (
                    Ok(_),
                    Outcome::Read {
                        path,
                        stamp,
                        value,
                        settled,
                    },
                ) => {
                    if settled {
                        let bytes =
                            path.len() + value.iter().map(SourcePassage::kept_bytes).sum::<usize>();
                        Kept::keep(
                            &mut kept.sources,
                            &mut kept.bytes,
                            path,
                            KeptFile {
                                stamp,
                                value: Arc::clone(&value),
                                bytes,
                            },
                        );
                    }
                    if value.is_empty() {
                        SourceRead::Unreadable
                    } else {
                        SourceRead::Read(value)
                    }
                }
                (Ok(_), Outcome::Kept(_) | Outcome::Unkept(_)) => SourceRead::Unreadable,
            })
            .collect();
        Ok(reads)
    }
}

fn as_count(count: usize) -> u32 {
    u32::try_from(count).unwrap_or(u32::MAX)
}
