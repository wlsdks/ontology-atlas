//! What the vault's tracked files hold at one moment: each file's stamp and the hash of its bytes,
//! whose copy the content store keeps. A file whose stamp has not moved since the last scan, and
//! was already settled when it was read, is not read again; on a volume that keeps no trustworthy
//! change time every file is read every time.

use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::Read;
use std::path::Path;

use confined_files::{is_settled_at, now_nanoseconds};
use serde::{Deserialize, Serialize};
use vault_index::{Stamp, Volume};

use crate::content_store::{content_hash, ContentStore};
use crate::undo_error::UndoError;

/// The files outside the Markdown that bind a project to its code folder and record its meaning
/// check. Undoing a turn without them would leave a binding the turn made.
pub const BINDING_FILES: [&str; 2] = [
    ".ontology-atlas/project-sources.json",
    ".ontology-atlas/project-meaning.json",
];

/// The app's own vault walk limits (`vault/walk.rs`): a deeper file is not in the vault as the app
/// sees it, and a larger vault is refused rather than half copied.
const MAX_FILES: usize = 100_000;
const MAX_DEPTH: usize = 12;
const SKIPPED_FOLDERS: [&str; 1] = ["node_modules"];
const CACHE_DIR_TAG: &str = "CACHEDIR.TAG";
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
}

/// Scans the vault at `root`, reusing what `previous` knows of files whose stamp has not moved and
/// keeping a copy of every version it reads. The files to read are read on several threads: a
/// cold store copies the whole vault once, and that copy is the slow part of a first turn.
pub(crate) fn scan(
    root: &Path,
    previous: &VaultScan,
    store: &ContentStore,
) -> Result<(VaultScan, ScanCost), UndoError> {
    let volume = Volume::of(root);
    let mut files = BTreeMap::new();
    let mut to_read = Vec::new();
    for relative in tracked_files(root)? {
        let Some(stamp) = volume.stamp(&root.join(&relative)) else {
            continue;
        };
        match previous.files.get(&relative) {
            Some(known) if known.stands_for(stamp) => {
                files.insert(relative, known.clone());
            }
            _ => to_read.push(relative),
        }
    }
    let mut cost = ScanCost::default();
    let workers = std::thread::available_parallelism()
        .map_or(1, usize::from)
        .min(READ_THREADS);
    let share = to_read.len().div_ceil(workers).max(1);
    let read = std::thread::scope(|scope| {
        let running: Vec<_> = to_read
            .chunks(share)
            .map(|paths| scope.spawn(|| read_and_keep(root, paths, previous, &volume, store)))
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
    for (versions, part) in read {
        cost.read_files += part.read_files;
        cost.read_bytes += part.read_bytes;
        cost.stored_bytes += part.stored_bytes;
        cost.unstable_files += part.unstable_files;
        files.extend(versions);
    }
    cost.files = files.len();
    Ok((VaultScan { files }, cost))
}

type ReadPart = (Vec<(String, FileVersion)>, ScanCost);

fn read_and_keep(
    root: &Path,
    paths: &[String],
    previous: &VaultScan,
    volume: &Volume,
    store: &ContentStore,
) -> Result<ReadPart, UndoError> {
    let mut versions = Vec::with_capacity(paths.len());
    let mut cost = ScanCost::default();
    for relative in paths {
        let read = match read_version(&root.join(relative), volume, relative) {
            Ok(read) => read,
            // One file being written must not cost the whole snapshot.
            Err(UndoError::FileKeptChanging(_)) => {
                cost.unstable_files += 1;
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
    Ok((versions, cost))
}

/// The current version and bytes of one tracked file, `None` when it is absent.
pub(crate) fn current_version(
    root: &Path,
    relative: &str,
) -> Result<Option<(FileVersion, Vec<u8>)>, UndoError> {
    read_version(&root.join(relative), &Volume::of(root), relative)
}

/// The current hash of one tracked file, `None` when it is absent: the stamp `known` holds answers
/// when it still stands for the file, and the bytes are read otherwise.
pub(crate) fn current_hash(
    root: &Path,
    relative: &str,
    known: Option<&FileVersion>,
) -> Result<Option<String>, UndoError> {
    let volume = Volume::of(root);
    let path = root.join(relative);
    let Some(stamp) = volume.stamp(&path) else {
        return Ok(None);
    };
    if let Some(known) = known.filter(|known| known.stands_for(stamp)) {
        return Ok(Some(known.hash.clone()));
    }
    Ok(read_version(&path, &volume, relative)?.map(|(version, _)| version.hash))
}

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
        let mut file = match File::open(path) {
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
/// so an undo can put it back: the walk below would list it, or it is a binding file. A write the
/// store would not copy must ask, so this is the rule the no-card path asks before it applies.
pub fn tracks(root: &Path, relative: &str) -> bool {
    if BINDING_FILES.contains(&relative) {
        return true;
    }
    let segments: Vec<&str> = relative.split(['/', '\\']).collect();
    let Some((file, folders)) = segments.split_last() else {
        return false;
    };
    if !file.ends_with(".md") || folders.len() > MAX_DEPTH {
        return false;
    }
    if segments
        .iter()
        .any(|segment| segment.is_empty() || segment.starts_with('.'))
        || folders
            .iter()
            .any(|folder| SKIPPED_FOLDERS.contains(folder))
    {
        return false;
    }
    // Every folder from the root down is real (the walk never follows a link) and carries no
    // cache tag; one not made yet is made by the write, as a plain folder.
    let mut dir = root.to_path_buf();
    for folder in std::iter::once(None).chain(folders.iter().map(Some)) {
        if let Some(folder) = folder {
            dir.push(folder);
        }
        match fs::symlink_metadata(&dir) {
            Ok(metadata) if !metadata.is_dir() => return false,
            // The walk skips a folder holding an entry of that name, whatever kind it is.
            Ok(_) if fs::symlink_metadata(dir.join(CACHE_DIR_TAG)).is_ok() => return false,
            Ok(_) => {}
            Err(_) => return true,
        }
    }
    !fs::symlink_metadata(dir.join(file)).is_ok_and(|metadata| !metadata.is_file())
}

/// Every Markdown file the app's vault walk lists, then the binding files that exist.
fn tracked_files(root: &Path) -> Result<Vec<String>, UndoError> {
    let mut found = Vec::new();
    walk(root, "", 0, &mut found)?;
    for binding in BINDING_FILES {
        if Stamp::of_regular_file(&root.join(binding)).is_some() {
            found.push(binding.to_string());
        }
    }
    Ok(found)
}

fn walk(dir: &Path, prefix: &str, depth: usize, found: &mut Vec<String>) -> Result<(), UndoError> {
    if depth > MAX_DEPTH {
        return Ok(());
    }
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if depth == 0 => return Err(error.into()),
        // A folder that cannot be listed holds no file anyone can name.
        Err(_) => return Ok(()),
    };
    let mut children = Vec::new();
    for entry in entries.flatten() {
        let (Ok(kind), Some(name)) = (
            entry.file_type(),
            entry.file_name().to_str().map(str::to_owned),
        ) else {
            continue;
        };
        // `DirEntry::file_type` does not follow a link, so a link is neither a folder nor a file.
        children.push((name, kind.is_dir(), kind.is_file()));
    }
    if children.iter().any(|(name, ..)| name == CACHE_DIR_TAG) {
        return Ok(());
    }
    for (name, is_dir, is_file) in children {
        if name.starts_with('.') {
            continue;
        }
        let relative = if prefix.is_empty() {
            name.clone()
        } else {
            format!("{prefix}/{name}")
        };
        if is_dir {
            if !SKIPPED_FOLDERS.contains(&name.as_str()) {
                walk(&dir.join(&name), &relative, depth + 1, found)?;
            }
        } else if is_file && name.ends_with(".md") {
            if found.len() >= MAX_FILES {
                return Err(UndoError::VaultTooLarge);
            }
            found.push(relative);
        }
    }
    Ok(())
}
