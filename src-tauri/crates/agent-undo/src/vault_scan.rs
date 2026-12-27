//! What the vault's tracked files hold at one moment: each file's stamp and the hash of its bytes,
//! whose copy the content store keeps. A file whose stamp has not moved since the last scan, and
//! was already settled when it was read, is not read again; on a volume that keeps no trustworthy
//! change time every file is read every time.

use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, File};
use std::io::{ErrorKind, Read};
use std::path::Path;

use confined_files::{
    VAULT_NOTE_MAX_BYTES, WalkPartial, WalkedKind, is_only_in_the_cloud, is_settled_at,
    now_nanoseconds, open_the_only_name, vault_walk_lists, walk_vault_files,
};
use serde::{Deserialize, Serialize};
use vault_index::{Stamp, Volume};

use crate::content_store::{ContentStore, content_hash};
use crate::undo_error::UndoError;

/// The files outside the Markdown that bind a project to its code folder and record its meaning
/// check. Undoing a turn without them would leave a binding the turn made.
pub const BINDING_FILES: [&str; 2] = [
    ".ontology-atlas/project-sources.json",
    ".ontology-atlas/project-meaning.json",
];

const READ_ATTEMPTS: usize = 3;
/// Past this many threads the disk, not the hashing, sets the pace.
const READ_THREADS: usize = 8;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct FileVersion {
    pub(crate) hash: String,
    size: i64,
    mtime_ns: i64,
    ctime_ns: i64,
    /// Taken just before the bytes behind `hash` were read.
    read_at_ns: i64,
    /// The Unix permission bits, so a `0600` file comes back `0600`; `None` off Unix and in a scan
    /// written before they were kept. A `chmod` moves the change time, so the stamp catches it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) mode: Option<u32>,
}

impl FileVersion {
    fn new(hash: String, stamp: Stamp, read_at_ns: i128, mode: Option<u32>) -> Self {
        Self {
            hash,
            size: stamp.size,
            mtime_ns: stamp.mtime_ns,
            ctime_ns: stamp.ctime_ns,
            read_at_ns: i64::try_from(read_at_ns).unwrap_or(i64::MIN),
            mode,
        }
    }

    pub(crate) fn size(&self) -> u64 {
        u64::try_from(self.size).unwrap_or(0)
    }

    pub(crate) const fn stamp(&self) -> Stamp {
        Stamp {
            size: self.size,
            mtime_ns: self.mtime_ns,
            ctime_ns: self.ctime_ns,
        }
    }

    /// When the disk last saw the file change, also by a rename or a copy that kept its date;
    /// `None` on a volume that keeps no such time.
    pub(crate) fn changed_at_ms(&self) -> Option<i64> {
        (self.ctime_ns != 0).then_some(self.ctime_ns / 1_000_000)
    }

    /// Whether `stamp` proves the file still holds these bytes: the volume vouches for its change
    /// time, nothing in the stamp moved, and the file was already settled when it was read.
    pub(crate) fn stands_for(&self, stamp: Stamp) -> bool {
        stamp.ctime_ns != 0
            && stamp.size == self.size
            && stamp.mtime_ns == self.mtime_ns
            && stamp.ctime_ns == self.ctime_ns
            && is_settled_at(i128::from(stamp.mtime_ns), i128::from(self.read_at_ns))
    }
}

/// Vault-relative paths with `/` separators, in byte order.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub(crate) struct VaultScan {
    pub(crate) files: BTreeMap<String, FileVersion>,
    /// Folders below the root (`/` separated) the scan could not list whole. It knows nothing of
    /// the files below them, so no change below them is ever recorded against it.
    #[serde(default, skip_serializing_if = "BTreeSet::is_empty")]
    pub(crate) unseen: BTreeSet<String>,
}

/// Whether `path` lies below one of `folders` (all `/` separated, below the root).
pub(crate) fn below_any(path: &str, folders: &BTreeSet<String>) -> bool {
    !folders.is_empty()
        && path.match_indices('/').any(|(at, _)| {
            path.get(..at)
                .is_some_and(|folder| folders.contains(folder))
        })
}

/// What a scan cost, as a snapshot reports it.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanCost {
    pub files: usize,
    /// Files read and hashed because their stamp moved or could not be trusted.
    pub read_files: usize,
    pub read_bytes: u64,
    /// Bytes this scan added to the content store.
    pub stored_bytes: u64,
    /// Files that kept changing while they were read. Each keeps what the scan before knew of it,
    /// so its change lands in the group that closes once it settles.
    pub unstable_files: usize,
    /// Files past the size a walk reads a note at, left uncopied. Each keeps what the scan before
    /// knew of it, so no group names it and no undo writes over it.
    pub oversized_files: usize,
    /// Why the vault walk listed part of the vault, as every walk of it says. A walk past its
    /// entry budget refuses the scan instead (`VaultTooLarge`), and so does one that could not list
    /// the root (`FolderUnreadable`); a folder below it that could not be listed is `unseen`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub partial: Option<WalkPartial>,
}

/// Scans the vault at `root`, reusing what `previous` knows of files whose stamp has not moved and
/// keeping a copy of every version it reads. The files to read are read on several threads: a
/// cold store copies the whole vault once, and that copy is the slow part of a first turn. `others` are files
/// that no walk of the vault lists.
pub(crate) fn scan(
    root: &Path,
    previous: &VaultScan,
    store: &ContentStore,
    others: &BTreeSet<String>,
) -> Result<Scanned, UndoError> {
    #[cfg(test)]
    {
        let mut parked = SCAN_PAUSE
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let pause = match parked.take() {
            Some((at, pause)) if at == root => Some(pause),
            other => {
                *parked = other;
                None
            }
        };
        drop(parked);
        if let Some(pause) = pause {
            pause.wait();
            pause.wait();
        }
    }
    let volume = Volume::of(root);
    let mut files = BTreeMap::new();
    let mut to_read = Vec::new();
    let (tracked, partial, unseen) = tracked_files(root)?;
    let tracked = tracked.into_iter().map(|relative| {
        let stamp = volume.stamp(&root.join(&relative));
        (relative, stamp)
    });
    let of_others = others
        .iter()
        .map(|relative| (relative.clone(), stamp_at(root, relative, &volume)));
    let mut lost = BTreeSet::new();
    for (relative, stamp) in tracked.chain(of_others) {
        let Some(stamp) = stamp else {
            if others.contains(&relative) && !is_nothing_there(root, &relative) {
                lost.insert(relative);
            }
            continue;
        };
        match previous.files.get(&relative) {
            // A copy the store lost is read and kept again, or an undo would have nothing to put back.
            Some(known) if known.stands_for(stamp) && store.keeps(&known.hash) => {
                files.insert(relative, known.clone());
            }
            _ => to_read.push(relative),
        }
    }
    let mut cost = ScanCost::default();
    let mut kept_changing = BTreeSet::new();
    let workers = std::thread::available_parallelism()
        .map_or(1, usize::from)
        .min(READ_THREADS);
    // One order of the store's writes, so a planted fault meets the same one each time.
    #[cfg(test)]
    let workers = if confined_files::fault_points::FaultRun::watches(root) {
        1
    } else {
        workers
    };
    let share = to_read.len().div_ceil(workers).max(1);
    let read = std::thread::scope(|scope| {
        let running: Vec<_> = to_read
            .chunks(share)
            .map(|paths| {
                scope.spawn(|| read_and_keep(root, paths, previous, &volume, store, others))
            })
            .collect();
        running
            .into_iter()
            .map(|worker| {
                worker.join().unwrap_or_else(|_| {
                    Err(UndoError::Io(std::io::Error::other(
                        "a scan thread stopped",
                    )))
                })
            })
            .collect::<Result<Vec<_>, UndoError>>()
    })?;
    for ReadPart {
        versions,
        cost: part,
        kept_changing: unstable,
        lost: not_read,
    } in read
    {
        kept_changing.extend(unstable);
        lost.extend(not_read);
        cost.read_files += part.read_files;
        cost.read_bytes += part.read_bytes;
        cost.stored_bytes += part.stored_bytes;
        cost.unstable_files += part.unstable_files;
        cost.oversized_files += part.oversized_files;
        files.extend(versions);
    }
    cost.files = files.len();
    cost.partial = partial;
    Ok(Scanned {
        next: VaultScan { files, unseen },
        cost,
        kept_changing,
        lost,
    })
}

pub(crate) struct Scanned {
    pub(crate) next: VaultScan,
    pub(crate) cost: ScanCost,
    /// The files of [`ScanCost::unstable_files`].
    pub(crate) kept_changing: BTreeSet<String>,
    /// Those of `others` that could not be copied. None of them stops a scan.
    pub(crate) lost: BTreeSet<String>,
}

#[derive(Default)]
struct ReadPart {
    versions: Vec<(String, FileVersion)>,
    cost: ScanCost,
    kept_changing: Vec<String>,
    lost: Vec<String>,
}

fn read_and_keep(
    root: &Path,
    paths: &[String],
    previous: &VaultScan,
    volume: &Volume,
    store: &ContentStore,
    others: &BTreeSet<String>,
) -> Result<ReadPart, UndoError> {
    let mut part = ReadPart::default();
    let ReadPart {
        versions,
        cost,
        kept_changing,
        lost,
    } = &mut part;
    for relative in paths {
        if others.contains(relative) {
            match copy_of_another_file(root, relative, volume, store) {
                Ok(None) => {}
                Ok(Some((version, stored))) => {
                    cost.read_files += 1;
                    cost.read_bytes += version.size();
                    cost.stored_bytes += stored;
                    versions.push((relative.clone(), version));
                }
                // The next look asks again, as of a note; its earlier copy stays.
                Err(UndoError::FileKeptChanging(_)) => {
                    cost.unstable_files += 1;
                    kept_changing.push(relative.clone());
                    if let Some(known) = previous.files.get(relative) {
                        versions.push((relative.clone(), known.clone()));
                    }
                }
                Err(_) => lost.push(relative.clone()),
            }
            continue;
        }
        if stamp_at(root, relative, volume).is_none() {
            continue;
        }
        let read = match read_version(&root.join(relative), volume, relative, Reads::ANote) {
            Ok(read) => read,
            // One file being written must not cost the whole snapshot.
            Err(error @ (UndoError::FileKeptChanging(_) | UndoError::FileTooLarge(_))) => {
                if matches!(error, UndoError::FileTooLarge(_)) {
                    cost.oversized_files += 1;
                } else {
                    cost.unstable_files += 1;
                    kept_changing.push(relative.clone());
                }
                if let Some(known) = previous.files.get(relative) {
                    versions.push((relative.clone(), known.clone()));
                }
                continue;
            }
            Err(error) => return Err(error),
        };
        let Some((version, bytes)) = read else {
            continue;
        };
        cost.read_files += 1;
        cost.read_bytes += u64::try_from(bytes.len()).unwrap_or(u64::MAX);
        cost.stored_bytes += store.put(&version.hash, &bytes)?;
        versions.push((relative.clone(), version));
    }
    Ok(part)
}

fn copy_of_another_file(
    root: &Path,
    relative: &str,
    volume: &Volume,
    store: &ContentStore,
) -> Result<Option<(FileVersion, u64)>, UndoError> {
    if is_nothing_there(root, relative) {
        return Ok(None);
    }
    let read = read_there(root, relative, volume, Reads::AnotherFile)?;
    read.map(|(version, bytes)| Ok((version.clone(), store.put(&version.hash, &bytes)?)))
        .transpose()
}

/// The stamp of the regular file at `relative`, with no link on the way.
pub(crate) fn stamp_at(root: &Path, relative: &str, volume: &Volume) -> Option<Stamp> {
    let path = root.join(relative);
    let mut folders = path.ancestors().skip(1).take_while(|one| *one != root);
    let is_there = |folder: &Path| fs::symlink_metadata(folder).is_ok_and(|one| one.is_dir());
    folders.all(is_there).then(|| volume.stamp(&path)).flatten()
}

/// `false` for a link, there or on the way, for a folder, and for what cannot be looked at.
pub(crate) fn is_nothing_there(root: &Path, relative: &str) -> bool {
    let path = root.join(relative);
    let mut ways = path.ancestors().take_while(|one| *one != root);
    ways.all(|one| match fs::symlink_metadata(one) {
        Err(error) if error.kind() == ErrorKind::NotFound => true,
        there => there.is_ok_and(|there| there.is_dir()) && *one != *path,
    })
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Reads {
    ANote,
    /// Only one whose bytes are on this disk and under no second name.
    AnotherFile,
}

impl Reads {
    fn of(root: &Path, relative: &str) -> Self {
        if tracks(root, relative) {
            Self::ANote
        } else {
            Self::AnotherFile
        }
    }

    fn open(self, path: &Path) -> std::io::Result<File> {
        if self == Self::ANote {
            return File::open(path);
        }
        if is_only_in_the_cloud(&fs::symlink_metadata(path)?) {
            return Err(std::io::Error::other("its bytes are not on this disk"));
        }
        open_the_only_name(path)
    }
}

/// `None` where nothing is. Whatever else stands there than a file is somebody's change under way.
fn read_there(
    root: &Path,
    relative: &str,
    volume: &Volume,
    reads: Reads,
) -> Result<Option<(FileVersion, Vec<u8>)>, UndoError> {
    if stamp_at(root, relative, volume).is_some() {
        return read_version(&root.join(relative), volume, relative, reads);
    }
    if is_nothing_there(root, relative) {
        return Ok(None);
    }
    Err(UndoError::FileKeptChanging(relative.to_string()))
}

/// The current version and bytes of one tracked file, `None` when it is absent.
pub(crate) fn current_version(
    root: &Path,
    relative: &str,
) -> Result<Option<(FileVersion, Vec<u8>)>, UndoError> {
    read_there(root, relative, &Volume::of(root), Reads::of(root, relative))
}

/// What stands in one file of the vault.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TextThere {
    NoFile,
    Text(String),
    /// It is no UTF-8.
    Bytes(Vec<u8>),
    NotRead,
}

pub fn text_there(root: &Path, relative: &str) -> TextThere {
    let path = root.join(relative);
    match fs::symlink_metadata(&path) {
        Ok(metadata) if metadata.len() > VAULT_NOTE_MAX_BYTES => return TextThere::NotRead,
        _ => {}
    }
    match read_version(&path, &Volume::of(root), relative, Reads::ANote) {
        Ok(None) => TextThere::NoFile,
        Ok(Some((_, bytes))) => String::from_utf8(bytes).map_or_else(
            |no_text| TextThere::Bytes(no_text.into_bytes()),
            TextThere::Text,
        ),
        Err(_) => TextThere::NotRead,
    }
}

/// The current hash of one tracked file, `None` when it is absent: the stamp `known` holds answers
/// when it still stands for the file, and the bytes are read otherwise.
pub(crate) fn current_hash(
    root: &Path,
    relative: &str,
    known: Option<&FileVersion>,
) -> Result<Option<String>, UndoError> {
    let volume = Volume::of(root);
    if let Some(stamp) = stamp_at(root, relative, &volume)
        && let Some(known) = known.filter(|known| known.stands_for(stamp))
    {
        return Ok(Some(known.hash.clone()));
    }
    let read = read_there(root, relative, &volume, Reads::of(root, relative))?;
    Ok(read.map(|(version, _)| version.hash))
}

/// A scan of the vault named here waits on the barrier twice before it walks, so a test holds a
/// scan in flight between the two waits.
#[cfg(test)]
pub(crate) static SCAN_PAUSE: std::sync::Mutex<
    Option<(std::path::PathBuf, std::sync::Arc<std::sync::Barrier>)>,
> = std::sync::Mutex::new(None);

/// Files a test says change on every read: the race a real writer loses only sometimes.
#[cfg(test)]
pub(crate) static KEEPS_CHANGING: std::sync::Mutex<std::collections::BTreeSet<std::path::PathBuf>> =
    std::sync::Mutex::new(std::collections::BTreeSet::new());

/// The bytes of a regular file, never through a link, read until a stamp taken before and after
/// agrees. `None` when the name holds no regular file.
fn read_version(
    path: &Path,
    volume: &Volume,
    relative: &str,
    reads: Reads,
) -> Result<Option<(FileVersion, Vec<u8>)>, UndoError> {
    #[cfg(test)]
    if KEEPS_CHANGING
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .contains(path)
    {
        return Err(UndoError::FileKeptChanging(relative.to_string()));
    }
    for _ in 0..READ_ATTEMPTS {
        let read_at_ns = now_nanoseconds();
        let Some(before) = volume.stamp(path) else {
            return Ok(None);
        };
        if u64::try_from(before.size).unwrap_or(u64::MAX) > VAULT_NOTE_MAX_BYTES {
            return Err(UndoError::FileTooLarge(relative.to_string()));
        }
        let mut file = match reads.open(path) {
            Ok(file) => file,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(error.into()),
        };
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes)?;
        let metadata = file.metadata()?;
        let after = volume.stamp_open(&file, &metadata);
        // A link swapped in after the first stamp opens another file, whose stamp differs too.
        if before == after {
            let version =
                FileVersion::new(content_hash(&bytes), after, read_at_ns, mode_of(&metadata));
            return Ok(Some((version, bytes)));
        }
    }
    Err(UndoError::FileKeptChanging(relative.to_string()))
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "the version for the other platforms can fail, and callers share one signature"
)]
#[cfg(unix)]
fn mode_of(metadata: &fs::Metadata) -> Option<u32> {
    use std::os::unix::fs::PermissionsExt;
    Some(metadata.permissions().mode() & 0o7777)
}

#[cfg(not(unix))]
fn mode_of(_metadata: &fs::Metadata) -> Option<u32> {
    None
}

/// Whether a scan copies the file at `relative` (below the vault root, `/` or `\` separated),
/// so an undo can put it back: the vault walk lists it as a note (or a Markdown raw source), or it
/// is a binding file, it is no larger than a note the walk reads, and every folder on the way that
/// exists can be listed now. A write the store would not copy must ask, so this is the rule the
/// no-card path asks before it applies; `UndoStore::tracks` adds what the open turn could not see.
pub fn tracks(root: &Path, relative: &str) -> bool {
    if BINDING_FILES.contains(&relative) {
        return true;
    }
    let copied = match vault_walk_lists(root, relative) {
        Some(WalkedKind::Note) => true,
        Some(WalkedKind::Source) => relative.ends_with(".md"),
        _ => false,
    };
    copied
        && fs::symlink_metadata(root.join(relative))
            .map_or(true, |metadata| metadata.len() <= VAULT_NOTE_MAX_BYTES)
        && every_folder_on_the_way_lists(root, relative)
}

/// Whether each folder on the way to `relative` that exists can be listed now. A scan leaves what
/// is below a folder it cannot list out of the turn, so a write there could not be undone. A
/// folder not made yet is made by the write, as one the scan lists.
fn every_folder_on_the_way_lists(root: &Path, relative: &str) -> bool {
    let mut folders: Vec<&str> = relative.split(['/', '\\']).collect();
    folders.pop();
    let mut folder = root.to_path_buf();
    for name in std::iter::once(None).chain(folders.into_iter().map(Some)) {
        if let Some(name) = name {
            folder.push(name);
        }
        match fs::read_dir(&folder) {
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return true,
            Err(_) => return false,
        }
    }
    true
}

/// What a scan copies: every Markdown file the vault walk lists, then the binding files that exist;
/// why the walk listed part of the vault; and the folders it could not list whole.
type Tracked = (Vec<String>, Option<WalkPartial>, BTreeSet<String>);

/// The files a scan copies. A walk stopped by its entry budget is refused rather than half copied.
/// A folder the walk could not list hides its files, which read as deleted and, once it reads
/// again, as created: it is named `unseen`, so no change below it is recorded and an undo never
/// deletes a note the turn did not touch. A root that could not be listed whole leaves nothing
/// exact, so that scan is refused.
fn tracked_files(root: &Path) -> Result<Tracked, UndoError> {
    let mut found = Vec::new();
    let outcome = walk_vault_files(root, &mut |file| {
        let copied = match file.kind {
            WalkedKind::Note => true,
            WalkedKind::Source => file.relative.ends_with(".md"),
            WalkedKind::Image => false,
        };
        if copied {
            found.push(file.relative.to_string());
        }
    })
    .map_err(|_| UndoError::FolderUnreadable)?;
    if outcome.partial == Some(WalkPartial::Entries) {
        return Err(UndoError::VaultTooLarge);
    }
    if outcome
        .unreadable_folders
        .iter()
        .any(|folder| folder == ".")
    {
        return Err(UndoError::FolderUnreadable);
    }
    for binding in BINDING_FILES {
        if Stamp::of_regular_file(&root.join(binding)).is_some() {
            found.push(binding.to_string());
        }
    }
    Ok((
        found,
        outcome.partial,
        outcome.unreadable_folders.into_iter().collect(),
    ))
}
