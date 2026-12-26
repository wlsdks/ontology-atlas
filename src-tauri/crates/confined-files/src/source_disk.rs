//! A source tree read from the disk, under the rules the snapshot gives by construction. The
//! boundary's rules, each checked before any byte is read:
//!
//! - a path is resolved against the root when it is relative, and must end up inside the root;
//! - a path with a hidden part (a leading dot) or a part named like a credential is refused, both
//!   as written and as it really resolves, so a link cannot reach `.git` or a key file;
//! - a link is followed only where its real location is inside the root's real folder, so a
//!   folder link to somewhere else in the repository works and one that leaves it is refused;
//! - a file larger than the caller's limit is refused, never cut, so a half-read file cannot
//!   look like a complete one.

use std::borrow::Cow;
use std::fs::File;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::change_times::moves_change_time;
use crate::literal_path::literal_path;
use crate::os_error::{OsErrorCode, is_a_refused_name};
use crate::plain_file::{FileFacts, facts_at, facts_of};
#[cfg(all(unix, not(target_vendor = "apple")))]
use crate::plain_file::{open_read, path_of};
use crate::private_names::{is_credential_name, is_hidden_name};
use crate::real_paths::{is_within, real_path, segments_below};
use crate::resolved_places::{
    FolderNames, Listed, ListedNames, NearestPlace, Resolution, ResolvedPlaces,
};
use crate::scan_root::SourceRoot;
use crate::source_access::{
    DirectoryEntry, DirectoryListing, EntryKind, Refusal, SourceFiles, SourceReadError, absolute,
    address, address_seeing_hidden, is_never_shown,
};
use crate::stable_read::FileStamp;

/// A file larger than this is never re-read as evidence: it stays moved.
pub const MAX_EVIDENCE_TEXT_BYTES: usize = 1024 * 1024;
/// Bytes one call reads at most as evidence, committed and working sides together.
pub const MAX_EVIDENCE_READ_BYTES: usize = 32 * 1024 * 1024;
/// Git's own binary test: a NUL byte in the first 8000 bytes.
const BINARY_PROBE_BYTES: usize = 8000;

/// What is left of the bytes one call may read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ReadBudget {
    pub left: usize,
}

impl ReadBudget {
    pub fn evidence() -> Self {
        Self {
            left: MAX_EVIDENCE_READ_BYTES,
        }
    }
}

/// `bytes` as evidence text, or `None` when they are over [`MAX_EVIDENCE_TEXT_BYTES`], binary (a
/// NUL byte among the first 8000) or not UTF-8. An empty file is the empty text. A leading
/// byte-order mark is dropped, as `TextDecoder` drops it.
pub fn evidence_text(bytes: &[u8]) -> Option<String> {
    if bytes.len() > MAX_EVIDENCE_TEXT_BYTES {
        return None;
    }
    if bytes.iter().take(BINARY_PROBE_BYTES).any(|byte| *byte == 0) {
        return None;
    }
    let text = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    std::str::from_utf8(text).ok().map(str::to_string)
}

/// The disk below one [`SourceRoot`].
pub struct DiskSource {
    root: PathBuf,
    real_root: RealRoot,
    max_file_bytes: usize,
    places: ResolvedPlaces,
    /// The volume whose stamps prove an unwritten file, when the root is on one.
    stamped_device: Option<u64>,
}

/// Whether the root folder is there, is not, or could not be told: a root that is not there
/// holds nothing, and one the system would not answer for is refused, never read as empty.
enum RealRoot {
    Folder(PathBuf),
    NotThere,
    Unreadable,
}

/// Whether a failure to resolve a path says nothing is there, which is not a failure to look.
fn says_nothing_is_there(error: &std::io::Error) -> bool {
    matches!(
        OsErrorCode::of(error),
        OsErrorCode::NotFound | OsErrorCode::NotADirectory | OsErrorCode::TooManyLinks
    ) || is_a_refused_name(error)
}

fn kind_of(file_type: std::fs::FileType) -> EntryKind {
    if file_type.is_symlink() {
        EntryKind::Symlink
    } else if file_type.is_dir() {
        EntryKind::Directory
    } else if file_type.is_file() {
        EntryKind::File
    } else {
        EntryKind::Other
    }
}

impl DiskSource {
    /// `max_file_bytes` is the most one read returns; a larger file is refused. The caller
    /// states it because only the caller knows what a file it must understand may weigh.
    pub fn new(root: &SourceRoot, max_file_bytes: usize) -> Self {
        let stamped_device = facts_at(root.as_path())
            .ok()
            .filter(|_| moves_change_time(root.as_path()))
            .map(|facts| facts.identity.0);
        Self {
            root: root.as_path().to_path_buf(),
            real_root: match real_path(root.as_path()) {
                Ok(real) => RealRoot::Folder(real),
                Err(error) if says_nothing_is_there(&error) => RealRoot::NotThere,
                Err(_) => RealRoot::Unreadable,
            },
            max_file_bytes,
            places: ResolvedPlaces::default(),
            stamped_device,
        }
    }

    /// `path` checked by name and made absolute below the root.
    fn address(&self, path: &Path) -> Result<PathBuf, Refusal> {
        let name = address(&self.root, &[], path)?;
        Ok(absolute(&self.root, &name))
    }

    /// Where a path really is, or `None` when nothing is there: refused unless that is inside the
    /// root's real folder and has no hidden or credential-named part below it. A path that is not
    /// there yet is judged by its nearest existing folder. With `follow` false the path itself
    /// may be a link that leads anywhere (it is only looked at, never opened), so its folder is
    /// judged.
    fn confine(&self, checked: &Path, follow: bool) -> Result<Option<PathBuf>, Refusal> {
        self.confine_showing(checked, follow, false)
    }

    /// [`Self::confine`], with hidden parts allowed when `sees_hidden`: credential names and
    /// `.git` stay refused, also as the path really resolves.
    fn confine_showing(
        &self,
        checked: &Path,
        follow: bool,
        sees_hidden: bool,
    ) -> Result<Option<PathBuf>, Refusal> {
        Ok(self
            .confine_place(checked, follow, sees_hidden)?
            .map(|place| place.real))
    }

    fn confine_place(
        &self,
        checked: &Path,
        follow: bool,
        sees_hidden: bool,
    ) -> Result<Option<NearestPlace>, Refusal> {
        // A folder that is not there holds nothing, and nothing outside it is reachable through it:
        // the answer is "nothing is there", never a refusal that a caller reads as "not looked at".
        let real_root = match &self.real_root {
            RealRoot::Folder(real) => real,
            RealRoot::NotThere => return Ok(None),
            RealRoot::Unreadable => return Err(Refusal::Unreadable),
        };
        let judged = if follow {
            checked
        } else {
            checked.parent().unwrap_or(checked)
        };
        let nearest = self.nearest_place(judged)?;
        let below = if is_within(real_root, &nearest.real) {
            segments_below(real_root, &nearest.real)
        } else {
            None
        }
        .ok_or(Refusal::OutsideApprovedRoot)?;
        let refused = |part: &String| {
            if sees_hidden {
                is_never_shown(part)
            } else {
                is_hidden_name(part) || is_credential_name(part)
            }
        };
        // Seeing through hidden folders stops at a hidden file: the last part is the file only
        // when the whole path is there.
        let hidden_file = sees_hidden
            && nearest.is_the_path
            && below.last().is_some_and(|last| is_hidden_name(last));
        if hidden_file || below.iter().any(refused) {
            return Err(Refusal::PrivateOrHiddenPath);
        }
        Ok((nearest.is_the_path && follow).then_some(nearest))
    }

    /// `judged` with its links resolved, or the nearest folder above it that is there.
    fn nearest_place(&self, judged: &Path) -> Resolution {
        if let Some(kept) = self.places.recall(judged) {
            return kept;
        }
        if let Some(listed) = self.place_in_listed_folder(judged) {
            return Ok(listed);
        }
        let resolution = match real_path(judged) {
            Ok(real) => Ok(NearestPlace {
                real,
                is_the_path: true,
                is_listed_file: false,
            }),
            Err(error) if !says_nothing_is_there(&error) => Err(Refusal::Unreadable),
            Err(_) => match judged.parent() {
                Some(parent) if parent != judged => {
                    self.nearest_place(parent).map(|above| NearestPlace {
                        real: above.real,
                        is_the_path: false,
                        is_listed_file: false,
                    })
                }
                _ => Err(Refusal::OutsideApprovedRoot),
            },
        };
        self.places.remember(judged, &resolution);
        resolution
    }

    /// Where `judged` is, as the listing of its folder says it, or `None` when only the disk can
    /// say. Windows reads some names as devices or trims them, so there the disk is always asked.
    fn place_in_listed_folder(&self, judged: &Path) -> Option<NearestPlace> {
        let (folder, name) = (judged.parent()?, judged.file_name()?);
        let RealRoot::Folder(real_root) = &self.real_root else {
            return None;
        };
        if cfg!(windows) || !folder.starts_with(&self.root) {
            return None;
        }
        let known = match self.places.names_in(folder) {
            FolderNames::TooFewAsks => return None,
            FolderNames::Known(names) => Some(names),
            FolderNames::WorthListing => None,
        };
        let above = self.nearest_place(folder).ok()?;
        if !above.is_the_path || !is_within(real_root, &above.real) {
            return None;
        }
        let names = if let Some(names) = known {
            names
        } else {
            let mut names = ListedNames::default();
            for entry in std::fs::read_dir(&above.real).ok()? {
                let entry = entry.ok()?;
                names.add(entry.file_name(), entry.file_type().ok()?.is_file());
            }
            self.keep_names(folder, &above.real, names)?
        };
        match names.find(name) {
            Listed::RegularFile => Some(NearestPlace {
                real: above.real.join(name),
                is_the_path: true,
                is_listed_file: true,
            }),
            Listed::NotThere => Some(NearestPlace {
                real: above.real,
                is_the_path: false,
                is_listed_file: false,
            }),
            Listed::Unsure => None,
        }
    }

    /// Keeps what a listing of `folder`, really at `real`, showed. A folder that may be listed and
    /// not entered is left to the disk, which refuses each name in it.
    fn keep_names(
        &self,
        folder: &Path,
        real: &Path,
        names: ListedNames,
    ) -> Option<Arc<ListedNames>> {
        std::fs::metadata(real.join(".")).ok()?;
        let names = Arc::new(names);
        self.places.keep_names(folder, Arc::clone(&names));
        Some(names)
    }

    /// The stamp of the file `facts` are of, when an equal one proves the same bytes and this
    /// source reads a file of that size.
    fn stamp_of(&self, facts: FileFacts) -> Option<FileStamp> {
        let fits = usize::try_from(facts.size).is_ok_and(|size| size <= self.max_file_bytes);
        let is_vouched_for = self.stamped_device == Some(facts.identity.0);
        (facts.regular && fits && is_vouched_for).then(|| FileStamp::of(facts))
    }

    /// A regular file, not a link, in a folder that really is inside the root.
    pub fn is_own_file(&self, path: &Path) -> bool {
        self.link_kind(path) == Ok(Some(EntryKind::File))
    }

    /// The working-tree file as evidence text, only when it is a regular file inside the root, its
    /// path is not hidden or credential-named (also as it really resolves), and it fits what is
    /// left of `budget`. At most one byte past [`MAX_EVIDENCE_TEXT_BYTES`] is read, however large
    /// the file has grown. `None` for anything else.
    pub fn read_evidence_text(&self, path: &Path, budget: &mut ReadBudget) -> Option<String> {
        let checked = self.address(path).ok()?;
        let real = self.confine(&checked, true).ok()??;
        let RealRoot::Folder(real_root) = &self.real_root else {
            return None;
        };
        if real == *real_root {
            return None;
        }
        let file = open_in_place(&real).ok()?;
        let metadata = file.metadata().ok()?;
        let size = usize::try_from(metadata.len()).ok()?;
        if !metadata.is_file() || size > MAX_EVIDENCE_TEXT_BYTES || size > budget.left {
            return None;
        }
        let mut bytes = Vec::with_capacity(size.min(MAX_EVIDENCE_TEXT_BYTES));
        file.take(
            u64::try_from(MAX_EVIDENCE_TEXT_BYTES)
                .ok()?
                .saturating_add(1),
        )
        .read_to_end(&mut bytes)
        .ok()?;
        if bytes.len() > budget.left {
            return None;
        }
        budget.left -= bytes.len();
        evidence_text(&bytes)
    }
}

/// Opens the file at `real`, a path with every link resolved, for reading. A link anywhere on the
/// way was planted since, and is refused: macOS refuses it during the open, and elsewhere on Unix
/// the open handle says where it is.
#[cfg(target_vendor = "apple")]
pub(crate) fn open_in_place(real: &Path) -> io::Result<File> {
    use rustix::fs::{Mode, OFlags};
    let flags = OFlags::RDONLY | OFlags::NONBLOCK | OFlags::CLOEXEC | OFlags::NOFOLLOW_ANY;
    Ok(File::from(rustix::fs::open(real, flags, Mode::empty())?))
}

#[cfg(all(unix, not(target_vendor = "apple")))]
fn open_in_place(real: &Path) -> io::Result<File> {
    let file = open_read(real)?;
    if path_of(&file)? == real {
        Ok(file)
    } else {
        Err(io::ErrorKind::NotFound.into())
    }
}

/// On Windows no place comes from a listing: it was resolved just before.
#[cfg(windows)]
fn open_in_place(real: &Path) -> io::Result<File> {
    File::open(real)
}

/// What is at `real`, a path with every link resolved: a link there was planted since, and is
/// nothing this source shows.
fn entry_in_place(real: &Path) -> Result<Option<std::fs::Metadata>, SourceReadError> {
    let found = if cfg!(windows) {
        std::fs::metadata(real)
    } else {
        std::fs::symlink_metadata(real)
    };
    match found.map_err(|error| read_failure(&error)) {
        Ok(found) => Ok(Some(found).filter(|found| cfg!(windows) || !found.is_symlink())),
        Err(SourceReadError::Absent) => Ok(None),
        Err(refused) => Err(refused),
    }
}

/// What a failed look at a file says of it: nothing is there, or it is there and was not read.
fn read_failure(error: &std::io::Error) -> SourceReadError {
    if says_nothing_is_there(error) {
        SourceReadError::Absent
    } else {
        SourceReadError::Refused(Refusal::Unreadable)
    }
}

impl SourceFiles for DiskSource {
    fn root(&self) -> &Path {
        &self.root
    }

    fn kind(&self, path: &Path) -> Result<Option<EntryKind>, SourceReadError> {
        let checked = self.address(path).map_err(SourceReadError::Refused)?;
        let Some(real) = self
            .confine(&checked, true)
            .map_err(SourceReadError::Refused)?
        else {
            return Ok(None);
        };
        Ok(entry_in_place(&real)?.map(|found| kind_of(found.file_type())))
    }

    fn link_kind(&self, path: &Path) -> Result<Option<EntryKind>, SourceReadError> {
        let checked = self.address(path).map_err(SourceReadError::Refused)?;
        self.confine(&checked, false)
            .map_err(SourceReadError::Refused)?;
        Ok(std::fs::symlink_metadata(literal_path(&checked))
            .ok()
            .map(|found| kind_of(found.file_type())))
    }

    fn regular_file_exists(&self, path: &Path) -> Result<bool, SourceReadError> {
        let checked = address_seeing_hidden(&self.root, &[], path)
            .map(|name| absolute(&self.root, &name))
            .map_err(SourceReadError::Refused)?;
        let Some(place) = self
            .confine_place(&checked, true, true)
            .map_err(SourceReadError::Refused)?
        else {
            return Ok(false);
        };
        Ok(place.is_listed_file
            || entry_in_place(&place.real)?.is_some_and(|found| found.is_file()))
    }

    fn read_text(&self, path: &Path) -> Result<Cow<'_, str>, SourceReadError> {
        self.read_stamped_text(path).map(|(text, _)| text)
    }

    fn read_stamped_text(
        &self,
        path: &Path,
    ) -> Result<(Cow<'_, str>, Option<FileStamp>), SourceReadError> {
        let checked = self.address(path).map_err(SourceReadError::Refused)?;
        let real = self
            .confine(&checked, true)
            .map_err(SourceReadError::Refused)?
            .ok_or(SourceReadError::Absent)?;
        let file = open_in_place(&real).map_err(|error| read_failure(&error))?;
        let facts = facts_of(&file)
            .ok()
            .filter(|facts| facts.regular)
            .ok_or(SourceReadError::Refused(Refusal::FileBytesUnavailable))?;
        let mut bytes = Vec::new();
        let limit = u64::try_from(self.max_file_bytes).unwrap_or(u64::MAX);
        file.take(limit.saturating_add(1))
            .read_to_end(&mut bytes)
            .map_err(|error| read_failure(&error))?;
        if bytes.len() > self.max_file_bytes {
            return Err(SourceReadError::Refused(Refusal::FileOverSizeLimit));
        }
        let text = String::from_utf8_lossy(&bytes).into_owned();
        Ok((Cow::Owned(text), self.stamp_of(facts)))
    }

    fn stamp(&self, path: &Path) -> Option<FileStamp> {
        self.stamped_device?;
        let checked = self.address(path).ok()?;
        let real = self.confine(&checked, true).ok()??;
        entry_in_place(&real).ok()??;
        self.stamp_of(facts_at(&real).ok()?)
    }

    fn list_directory(&self, path: &Path) -> Result<DirectoryListing, SourceReadError> {
        let checked = self.address(path).map_err(SourceReadError::Refused)?;
        let real = self
            .confine(&checked, true)
            .map_err(SourceReadError::Refused)?
            .ok_or(SourceReadError::Absent)?;
        let listing = std::fs::read_dir(&real).map_err(|error| {
            if error.kind() == std::io::ErrorKind::NotADirectory {
                SourceReadError::Refused(Refusal::DirectoryUnavailable)
            } else {
                read_failure(&error)
            }
        })?;
        let mut names = Some(ListedNames::default());
        let mut entries: Vec<DirectoryEntry> = Vec::new();
        let mut credential_named_files: Vec<String> = Vec::new();
        for entry in listing {
            let Ok(entry) = entry else {
                names = None;
                continue;
            };
            match (&mut names, entry.file_type()) {
                (Some(names), Ok(kind)) => names.add(entry.file_name(), kind.is_file()),
                _ => names = None,
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            if is_hidden_name(&name) {
                continue;
            }
            let Some(kind) = entry.file_type().ok().map(kind_of) else {
                continue;
            };
            if is_credential_name(&name) {
                if kind == EntryKind::File {
                    credential_named_files.push(name);
                }
                continue;
            }
            entries.push(DirectoryEntry { name, kind });
        }
        if let Some(names) = names {
            self.keep_names(&checked, &real, names);
        }
        entries.sort_by(|left, right| left.name.as_bytes().cmp(right.name.as_bytes()));
        credential_named_files.sort_unstable();
        Ok(DirectoryListing {
            entries,
            credential_named_files,
        })
    }
}

#[cfg(test)]
#[cfg(unix)]
mod tests {
    use super::*;
    use crate::scan_root::ScanRoots;
    use std::os::unix::fs::symlink;

    const LIMIT: usize = 512 * 1024;

    struct Tree {
        _directory: tempfile::TempDir,
        root: PathBuf,
        outside: PathBuf,
        source: DiskSource,
    }

    fn source_of(root: &Path, limit: usize) -> DiskSource {
        let scan = ScanRoots::new(root.to_path_buf(), root.to_path_buf()).expect("roots");
        DiskSource::new(&scan.allow(root, "rootPath").expect("allowed"), limit)
    }

    fn tree() -> Tree {
        let directory = tempfile::tempdir().expect("temp dir");
        let base = real_path(directory.path()).expect("real");
        let root = base.join("repo");
        let outside = base.join("outside");
        std::fs::create_dir_all(root.join("src")).expect("src");
        std::fs::create_dir_all(&outside).expect("outside");
        std::fs::write(root.join("src/a.ts"), "import './b';").expect("a");
        std::fs::write(outside.join("sentinel.ts"), "outside sentinel").expect("sentinel");
        let source = source_of(&root, LIMIT);
        Tree {
            _directory: directory,
            root,
            outside,
            source,
        }
    }

    fn refusal<T: std::fmt::Debug>(result: Result<T, SourceReadError>) -> Refusal {
        match result {
            Err(SourceReadError::Refused(reason)) => reason,
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn a_regular_file_below_the_root_is_read_and_a_missing_one_is_absent() {
        let tree = tree();
        assert_eq!(
            tree.source
                .read_text(&tree.root.join("src/a.ts"))
                .as_deref(),
            Ok("import './b';")
        );
        assert_eq!(
            tree.source.read_text(&tree.root.join("src/none.ts")),
            Err(SourceReadError::Absent)
        );
        assert_eq!(
            tree.source.kind(&tree.root.join("src/none/deeper.ts")),
            Ok(None)
        );
        assert_eq!(
            tree.source.kind(&tree.root.join("src")),
            Ok(Some(EntryKind::Directory))
        );
    }

    /// A folder whose parent grants no search permission cannot be resolved: `realpath` fails with
    /// EACCES, which says nothing about whether the folder is there (POSIX `realpath`: "Search
    /// permission was denied for a component of the path prefix").
    #[test]
    fn a_root_the_system_will_not_resolve_is_refused_not_read_as_empty() {
        use std::os::unix::fs::PermissionsExt;
        let directory = tempfile::tempdir().expect("temp dir");
        let base = real_path(directory.path()).expect("real");
        let parent = base.join("closed");
        let root = parent.join("repo");
        std::fs::create_dir_all(root.join("src")).expect("root");
        std::fs::write(root.join("src/a.ts"), "x").expect("file");
        let scan = ScanRoots::new(root.clone(), root.clone()).expect("roots");
        let allowed = scan.allow(&root, "rootPath").expect("allowed");
        std::fs::set_permissions(&parent, std::fs::Permissions::from_mode(0o000)).expect("close");
        let denied = std::fs::read_dir(&parent).is_err();
        let source = DiskSource::new(&allowed, LIMIT);
        let answer = source.kind(Path::new("src/a.ts"));
        std::fs::set_permissions(&parent, std::fs::Permissions::from_mode(0o755)).expect("open");
        if denied {
            assert_eq!(refusal(answer), Refusal::Unreadable);
        }
    }

    #[test]
    fn a_folder_inside_the_root_the_system_will_not_resolve_is_refused_not_absent() {
        use std::os::unix::fs::PermissionsExt;
        let tree = tree();
        let closed = tree.root.join("closed");
        std::fs::create_dir_all(closed.join("deeper")).expect("folder");
        std::fs::set_permissions(&closed, std::fs::Permissions::from_mode(0o000)).expect("close");
        let denied = std::fs::read_dir(&closed).is_err();
        let answer = tree.source.kind(&closed.join("deeper/a.ts"));
        let listing = tree.source.list_directory(&closed);
        std::fs::set_permissions(&closed, std::fs::Permissions::from_mode(0o755)).expect("open");
        if denied {
            assert_eq!(refusal(answer), Refusal::Unreadable);
            assert_eq!(refusal(listing), Refusal::Unreadable);
        }
    }

    #[test]
    fn a_file_the_system_will_not_open_is_refused_not_absent() {
        use std::os::unix::fs::PermissionsExt;
        let tree = tree();
        let closed = tree.root.join("closed.ts");
        std::fs::write(&closed, "x").expect("file");
        std::fs::set_permissions(&closed, std::fs::Permissions::from_mode(0o000)).expect("close");
        if std::fs::read(&closed).is_err() {
            assert_eq!(refusal(tree.source.read_text(&closed)), Refusal::Unreadable);
        }
    }

    #[test]
    fn a_relative_path_is_read_below_the_root() {
        let tree = tree();
        assert_eq!(
            tree.source.read_text(Path::new("src/a.ts")).as_deref(),
            Ok("import './b';")
        );
        assert_eq!(
            refusal(tree.source.read_text(Path::new("../outside/sentinel.ts"))),
            Refusal::OutsideApprovedRoot
        );
    }

    #[test]
    fn a_folder_link_out_of_the_root_cannot_be_listed_read_or_probed() {
        let tree = tree();
        symlink(&tree.outside, tree.root.join("linked")).expect("link");
        assert_eq!(
            refusal(tree.source.list_directory(&tree.root.join("linked"))),
            Refusal::OutsideApprovedRoot
        );
        assert_eq!(
            refusal(tree.source.read_text(&tree.root.join("linked/sentinel.ts"))),
            Refusal::OutsideApprovedRoot
        );
        assert_eq!(
            refusal(tree.source.kind(&tree.root.join("linked"))),
            Refusal::OutsideApprovedRoot
        );
        assert_eq!(
            refusal(tree.source.link_kind(&tree.root.join("linked/sentinel.ts"))),
            Refusal::OutsideApprovedRoot,
            "what is under a link that leaves the root is not even looked at"
        );
        // The link itself is visible as a link, so a scan can skip it without a read.
        assert_eq!(
            tree.source.link_kind(&tree.root.join("linked")),
            Ok(Some(EntryKind::Symlink))
        );
    }

    #[test]
    fn a_file_link_to_the_outside_is_refused_and_a_link_inside_the_root_is_followed() {
        let tree = tree();
        symlink(
            tree.outside.join("sentinel.ts"),
            tree.root.join("src/leak.ts"),
        )
        .expect("link");
        assert_eq!(
            refusal(tree.source.read_text(&tree.root.join("src/leak.ts"))),
            Refusal::OutsideApprovedRoot
        );
        assert!(!tree.source.is_own_file(&tree.root.join("src/leak.ts")));
        assert!(tree.source.is_own_file(&tree.root.join("src/a.ts")));
        // A folder link that stays inside the root is read through.
        symlink(tree.root.join("src"), tree.root.join("alias")).expect("link");
        assert_eq!(
            tree.source
                .read_text(&tree.root.join("alias/a.ts"))
                .as_deref(),
            Ok("import './b';")
        );
        assert_eq!(
            tree.source.kind(&tree.root.join("alias")),
            Ok(Some(EntryKind::Directory))
        );
    }

    #[test]
    fn a_link_inside_the_root_cannot_reach_a_hidden_or_credential_name() {
        let tree = tree();
        std::fs::create_dir_all(tree.root.join(".git")).expect("git");
        std::fs::write(tree.root.join(".git/config"), "[core]").expect("config");
        std::fs::create_dir_all(tree.root.join("secrets")).expect("secrets");
        std::fs::write(tree.root.join("secrets/token.ts"), "x").expect("token");
        symlink(tree.root.join(".git"), tree.root.join("docs")).expect("link");
        symlink(tree.root.join("secrets"), tree.root.join("notes")).expect("link");
        symlink(
            tree.root.join("secrets/token.ts"),
            tree.root.join("plain.ts"),
        )
        .expect("link");
        for path in ["docs/config", "notes/token.ts", "plain.ts"] {
            assert_eq!(
                refusal(tree.source.read_text(&tree.root.join(path))),
                Refusal::PrivateOrHiddenPath,
                "{path}"
            );
        }
        let mut budget = ReadBudget::evidence();
        assert_eq!(
            tree.source
                .read_evidence_text(&tree.root.join("docs/config"), &mut budget),
            None
        );
    }

    #[test]
    fn hidden_credential_climbing_and_absolute_paths_are_refused_before_the_disk() {
        let tree = tree();
        std::fs::write(tree.root.join(".env"), "TOKEN=1").expect("env");
        std::fs::write(tree.root.join("id_rsa"), "key").expect("key");
        for (path, reason) in [
            (tree.root.join(".env"), Refusal::PrivateOrHiddenPath),
            (tree.root.join("id_rsa"), Refusal::PrivateOrHiddenPath),
            (
                tree.root.join("../outside/sentinel.ts"),
                Refusal::OutsideApprovedRoot,
            ),
            (
                tree.outside.join("sentinel.ts"),
                Refusal::OutsideApprovedRoot,
            ),
            (PathBuf::from("/etc/passwd"), Refusal::OutsideApprovedRoot),
        ] {
            assert_eq!(
                refusal(tree.source.read_text(&path)),
                reason,
                "{}",
                path.display()
            );
        }
    }

    #[test]
    fn a_listing_leaves_out_hidden_and_credential_names_counts_the_credential_files_and_is_in_byte_order()
     {
        let tree = tree();
        std::fs::write(tree.root.join(".env"), "x").expect("env");
        std::fs::write(tree.root.join(".secrets.ts"), "x").expect("hidden credential");
        std::fs::write(tree.root.join("server.pem"), "x").expect("pem");
        std::fs::write(tree.root.join("Secrets.ts"), "x").expect("secrets");
        std::fs::create_dir(tree.root.join("credentials")).expect("a folder named like one");
        std::fs::write(tree.root.join("alpha.ts"), "x").expect("alpha");
        std::fs::write(tree.root.join("Zeta.ts"), "x").expect("Zeta");
        let listing = tree.source.list_directory(&tree.root).expect("list");
        let names: Vec<&str> = listing
            .entries
            .iter()
            .map(|entry| entry.name.as_str())
            .collect();
        assert_eq!(names, ["Zeta.ts", "alpha.ts", "src"]);
        assert_eq!(
            listing.credential_named_files,
            ["Secrets.ts", "server.pem"],
            "a hidden name and a folder are not counted; a credential-named file is, unopened"
        );
    }

    #[test]
    fn the_caller_sets_the_limit_and_a_file_over_it_is_refused_not_cut() {
        let tree = tree();
        let small = source_of(&tree.root, 8);
        assert_eq!(
            refusal(small.read_text(&tree.root.join("src/a.ts"))),
            Refusal::FileOverSizeLimit
        );
        // A 1 MiB TypeScript file keeps its imports when the caller allows it.
        let big = "import './b';\n".repeat(70_000);
        std::fs::write(tree.root.join("src/big.ts"), &big).expect("big");
        assert!(big.len() > 900_000);
        let roomy = source_of(&tree.root, 2 * 1024 * 1024);
        assert_eq!(
            roomy
                .read_text(&tree.root.join("src/big.ts"))
                .map(|text| text.len()),
            Ok(big.len())
        );
    }

    #[test]
    fn an_empty_file_is_the_empty_text() {
        let tree = tree();
        std::fs::write(tree.root.join("src/empty.ts"), "").expect("empty");
        assert_eq!(
            tree.source
                .read_text(&tree.root.join("src/empty.ts"))
                .as_deref(),
            Ok("")
        );
        let mut budget = ReadBudget::evidence();
        assert_eq!(
            tree.source
                .read_evidence_text(&tree.root.join("src/empty.ts"), &mut budget)
                .as_deref(),
            Some("")
        );
    }

    #[test]
    fn evidence_is_read_only_from_a_visible_regular_file_inside_the_root_within_the_budget() {
        let tree = tree();
        std::fs::write(tree.root.join(".env"), "TOKEN=1").expect("env");
        symlink(
            tree.outside.join("sentinel.ts"),
            tree.root.join("src/leak.ts"),
        )
        .expect("link");
        let mut budget = ReadBudget::evidence();
        assert_eq!(
            tree.source
                .read_evidence_text(&tree.root.join("src/a.ts"), &mut budget)
                .as_deref(),
            Some("import './b';")
        );
        assert_eq!(budget.left, MAX_EVIDENCE_READ_BYTES - "import './b';".len());
        for path in [
            tree.root.join(".env"),
            tree.root.join("src/leak.ts"),
            tree.root.join("src"),
            tree.root.join("src/none.ts"),
            tree.outside.join("sentinel.ts"),
        ] {
            assert_eq!(
                tree.source.read_evidence_text(&path, &mut budget),
                None,
                "{}",
                path.display()
            );
        }
        let mut short = ReadBudget { left: 4 };
        assert_eq!(
            tree.source
                .read_evidence_text(&tree.root.join("src/a.ts"), &mut short),
            None
        );
    }

    #[test]
    fn a_file_in_a_hidden_folder_is_known_to_exist_but_credentials_and_git_stay_refused() {
        let tree = tree();
        for (name, text) in [
            (".generated/surface.json", "{}"),
            (".storybook/main.ts", ""),
            (".env", "KEY=1"),
            (".git/config", ""),
            ("src/credentials.json", "{}"),
            (".generated/secret.pem", ""),
        ] {
            let path = tree.root.join(name);
            std::fs::create_dir_all(path.parent().expect("parent")).expect("folder");
            std::fs::write(path, text).expect("file");
        }
        let exists = |name: &str| tree.source.regular_file_exists(&tree.root.join(name));
        assert_eq!(exists(".generated/surface.json"), Ok(true));
        assert_eq!(exists(".storybook/main.ts"), Ok(true));
        assert_eq!(exists("src/a.ts"), Ok(true));
        assert_eq!(exists(".generated/none.json"), Ok(false));
        assert_eq!(exists("src"), Ok(false), "a folder is not a regular file");
        for refused in [
            ".git/config",
            ".git",
            ".env",
            ".generated",
            "src/credentials.json",
            ".generated/secret.pem",
            "../outside/sentinel.ts",
        ] {
            assert!(
                matches!(exists(refused), Err(SourceReadError::Refused(_))),
                "{refused}"
            );
        }
        // A hidden file is not seen through, only hidden folders are: `.env` stays refused, and a
        // read of a file in a hidden folder is refused as before.
        assert_eq!(refusal(exists(".env")), Refusal::PrivateOrHiddenPath);
        assert_eq!(
            refusal(
                tree.source
                    .read_text(&tree.root.join(".generated/surface.json"))
            ),
            Refusal::PrivateOrHiddenPath
        );
    }

    #[test]
    fn a_hidden_file_is_refused_by_its_name_alone_so_a_missing_one_answers_as_an_existing_one() {
        let tree = tree();
        std::fs::write(tree.root.join("src/.env"), "KEY=1").expect("env");
        let exists = |name: &str| tree.source.regular_file_exists(&tree.root.join(name));
        let present = refusal(exists("src/.env"));
        let missing = refusal(exists("src/.missing-env"));
        assert_eq!(present, Refusal::PrivateOrHiddenPath);
        assert_eq!(missing, present);
        for folded in [".GIT/config", "src/.Git/HEAD", ".GiT"] {
            assert_eq!(
                refusal(exists(folded)),
                Refusal::PrivateOrHiddenPath,
                "{folded}: git's folder is refused in any letter case, present or not"
            );
        }
    }

    #[test]
    fn a_link_is_followed_only_while_it_stays_inside_the_root_and_off_the_credentials() {
        let tree = tree();
        std::fs::create_dir_all(tree.root.join(".generated")).expect("folder");
        std::fs::write(tree.root.join(".generated/surface.json"), "{}").expect("file");
        std::fs::write(tree.root.join(".env"), "KEY=1").expect("env");
        symlink(
            tree.root.join(".generated/surface.json"),
            tree.root.join("src/inside.json"),
        )
        .expect("link");
        symlink(
            tree.outside.join("sentinel.ts"),
            tree.root.join("src/leaves.ts"),
        )
        .expect("link");
        symlink(tree.root.join(".env"), tree.root.join("src/sees-env.txt")).expect("link");
        let exists = |name: &str| tree.source.regular_file_exists(&tree.root.join(name));
        assert_eq!(exists("src/inside.json"), Ok(true));
        assert_eq!(
            refusal(exists("src/leaves.ts")),
            Refusal::OutsideApprovedRoot
        );
        assert_eq!(
            refusal(exists("src/sees-env.txt")),
            Refusal::PrivateOrHiddenPath
        );
    }

    /// A folder asked about often is answered from its listing; every answer must be the one the
    /// disk gives a source that has listed nothing.
    #[test]
    fn a_listed_folder_answers_as_the_disk_does() {
        let tree = tree();
        let src = tree.root.join("src");
        std::fs::write(src.join("Cart.ts"), "cart").expect("file");
        std::fs::create_dir(src.join("folder")).expect("folder");
        symlink(src.join("Cart.ts"), src.join("inside.ts")).expect("link");
        symlink(tree.outside.join("sentinel.ts"), src.join("leak.ts")).expect("link");
        symlink(src.join("gone.ts"), src.join("dangling.ts")).expect("link");
        let names = [
            "a.ts",
            "Cart.ts",
            "cart.ts",
            "missing.ts",
            "folder",
            "inside.ts",
            "leak.ts",
            "dangling.ts",
            "a.ts/below.ts",
            "missing/b.ts",
            ".env",
            "folder/none.ts",
        ];
        let too_long = "a".repeat(300);
        tree.source.list_directory(&src).expect("listing");
        for name in names.into_iter().chain([too_long.as_str()]) {
            let path = src.join(name);
            let fresh = source_of(&tree.root, LIMIT);
            assert_eq!(tree.source.kind(&path), fresh.kind(&path), "{name}");
            assert_eq!(
                tree.source.regular_file_exists(&path),
                fresh.regular_file_exists(&path),
                "{name}"
            );
            assert_eq!(
                tree.source.read_text(&path),
                fresh.read_text(&path),
                "{name}"
            );
            assert_eq!(tree.source.stamp(&path), fresh.stamp(&path), "{name}");
        }
    }

    #[test]
    fn a_file_or_its_folder_swapped_for_a_link_after_the_listing_is_not_read() {
        let tree = tree();
        let src = tree.root.join("src");
        let deeper = src.join("deeper");
        std::fs::create_dir(&deeper).expect("folder");
        for file in [src.join("b.ts"), deeper.join("sentinel.ts")] {
            std::fs::write(file, "mine").expect("file");
        }
        for folder in [&src, &deeper] {
            tree.source.list_directory(folder).expect("listing");
        }
        std::fs::remove_file(src.join("b.ts")).expect("remove");
        symlink(tree.outside.join("sentinel.ts"), src.join("b.ts")).expect("link");
        std::fs::remove_dir_all(&deeper).expect("remove");
        symlink(&tree.outside, &deeper).expect("link");
        for path in [src.join("b.ts"), deeper.join("sentinel.ts")] {
            assert_eq!(tree.source.read_text(&path), Err(SourceReadError::Absent));
            let mut budget = ReadBudget::evidence();
            assert_eq!(tree.source.read_evidence_text(&path, &mut budget), None);
        }
        let swapped = src.join("b.ts");
        assert_eq!(tree.source.kind(&swapped), Ok(None));
        assert_eq!(tree.source.stamp(&swapped), None);
    }

    #[test]
    fn a_stamp_is_given_only_for_a_file_this_source_reads() {
        let tree = tree();
        let file = tree.root.join("src/a.ts");
        let (_, read) = tree.source.read_stamped_text(&file).expect("text");
        assert!(read.is_some());
        assert_eq!(tree.source.stamp(&file), read);
        let smaller = source_of(&tree.root, 3);
        assert_eq!(smaller.stamp(&file), None, "over the size limit");
    }

    #[test]
    fn a_file_with_a_second_name_is_read_by_either() {
        let tree = tree();
        let src = tree.root.join("src");
        std::fs::hard_link(src.join("a.ts"), src.join("twin.ts")).expect("second name");
        tree.source.list_directory(&src).expect("listing");
        for name in ["a.ts", "twin.ts"] {
            assert_eq!(
                tree.source.read_text(&src.join(name)).as_deref(),
                Ok("import './b';"),
                "{name}"
            );
        }
    }

    #[test]
    fn evidence_text_refuses_oversized_binary_and_invalid_bytes() {
        assert_eq!(evidence_text(b"").as_deref(), Some(""));
        assert_eq!(evidence_text(b"a\0b"), None);
        assert_eq!(evidence_text(&[0xff, 0xfe, 0x41]), None);
        assert_eq!(
            evidence_text(&vec![b'a'; MAX_EVIDENCE_TEXT_BYTES + 1]),
            None
        );
        assert_eq!(
            evidence_text(&vec![b'a'; MAX_EVIDENCE_TEXT_BYTES]).map(|t| t.len()),
            Some(MAX_EVIDENCE_TEXT_BYTES)
        );
        assert_eq!(
            evidence_text(b"\xEF\xBB\xBFhello").as_deref(),
            Some("hello")
        );
        // A NUL after the first 8000 bytes is not git's binary signal.
        let mut late = vec![b'a'; BINARY_PROBE_BYTES];
        late.push(0);
        assert!(evidence_text(&late).is_some());
    }
}

#[cfg(test)]
mod missing_root_tests {
    use super::*;
    use crate::scan_root::ScanRoots;

    #[test]
    fn a_root_that_is_not_there_holds_nothing_and_refuses_nothing() {
        let directory = tempfile::tempdir().expect("temp dir");
        let root = directory.path().join("absent");
        let scan = ScanRoots::new(root.clone(), root.clone()).expect("roots");
        let source = DiskSource::new(&scan.allow(&root, "rootPath").expect("allowed"), 1024);
        let file = Path::new("src/app.ts");
        assert_eq!(source.kind(file), Ok(None));
        assert_eq!(source.link_kind(file), Ok(None));
        assert_eq!(source.regular_file_exists(file), Ok(false));
        assert!(matches!(
            source.read_text(file),
            Err(SourceReadError::Absent)
        ));
    }
}
