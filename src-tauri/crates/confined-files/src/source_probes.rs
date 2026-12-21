//! Every path a set of source questions touched, with what was there when it was asked, so a result
//! built from those answers can be kept until one of the paths changes.
//!
//! [`ProbedSource`] answers as the source it wraps and notes, before each answer, the entry the
//! path names and every folder between it and the root: the entry itself (a link being a link) and
//! what it leads to, each by kind, size, times and identity. A folder's times move when a name in
//! it comes, goes or is renamed, so a listing is covered by its folder; an ancestor that became a
//! link, or was moved away, changes too, so an answer that a confinement check would now refuse is
//! not kept either.
//!
//! [`SourceProbes::still_hold`] looks at every noted path again and holds only when each is what
//! it was. A look taken while an entry was inside the racy window (`SETTLE_NANOSECONDS`), or one the
//! system would not answer, makes the whole set never hold: an equal stamp of an entry written in
//! that window proves nothing.
//!
//! On Windows a look opens the path for its attributes alone and reads the same facts from the
//! handle; it vouches only on NTFS and ReFS, whose folder times move with the names in them (see
//! `windows_look`). Anywhere else, FAT and exFAT among them, nothing is kept.

use std::borrow::Cow;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use crate::settle_rule::{is_settled_at, now_nanoseconds};
use crate::source_access::{DirectoryListing, EntryKind, SourceFiles, SourceReadError};

/// What one entry was: its type, size, both times and identity.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct EntryLook {
    /// The file type bits of the mode (file, folder, link or other); on Windows the folder and
    /// reparse-point attributes.
    file_type: u32,
    size: u64,
    modified_ns: i128,
    changed_ns: i128,
    /// Device and inode; on Windows the volume serial number and the 128-bit file id.
    identity: (u64, u128),
}

/// A path as two looks saw it, `None` where nothing was there.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct PathLook {
    /// The entry itself (`lstat`; opened with `FILE_FLAG_OPEN_REPARSE_POINT` on Windows).
    own: Option<EntryLook>,
    /// What it leads to (`stat`; opened through the link on Windows).
    followed: Option<EntryLook>,
}

/// Why a path cannot vouch for a kept answer.
struct Unvouched;

#[cfg(unix)]
fn entry_look(metadata: &std::fs::Metadata) -> EntryLook {
    use std::os::unix::fs::MetadataExt;
    EntryLook {
        file_type: metadata.mode() & 0o170_000,
        size: metadata.size(),
        modified_ns: i128::from(metadata.mtime()) * 1_000_000_000
            + i128::from(metadata.mtime_nsec()),
        changed_ns: i128::from(metadata.ctime()) * 1_000_000_000
            + i128::from(metadata.ctime_nsec()),
        identity: (metadata.dev(), u128::from(metadata.ino())),
    }
}

/// Whether a look failed because nothing is at the path, as opposed to the system not answering.
fn names_nothing(error: &std::io::Error) -> bool {
    use std::io::ErrorKind;
    // A name below a file (`a.ts/b`) is not there either.
    matches!(error.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory)
        || is_a_refused_name(error)
}

/// A name Windows refuses to spell (`a?.ts`, `a<b`) names no entry there.
#[cfg(windows)]
fn is_a_refused_name(error: &std::io::Error) -> bool {
    use windows_sys::Win32::Foundation::ERROR_INVALID_NAME;
    error
        .raw_os_error()
        .is_some_and(|code| u32::try_from(code) == Ok(ERROR_INVALID_NAME))
}

#[cfg(unix)]
fn is_a_refused_name(_: &std::io::Error) -> bool {
    false
}

#[cfg(unix)]
fn one_look(look: std::io::Result<std::fs::Metadata>) -> Result<Option<EntryLook>, Unvouched> {
    match look {
        Ok(metadata) => Ok(Some(entry_look(&metadata))),
        Err(error) if names_nothing(&error) => Ok(None),
        Err(_) => Err(Unvouched),
    }
}

#[cfg(unix)]
fn look_at(path: &Path) -> Result<PathLook, Unvouched> {
    Ok(PathLook {
        own: one_look(std::fs::symlink_metadata(path))?,
        followed: one_look(std::fs::metadata(path))?,
    })
}

#[cfg(windows)]
use windows_look::look_at;

/// The Windows look: each entry opened for `FILE_READ_ATTRIBUTES` alone, with every share mode, so
/// a file another program holds open or locked is still looked at, and its facts read from the
/// handle.
///
/// That a folder's times stand for the names in it is what Microsoft's "[MS-FSA]: File System
/// Algorithms" (v20250909) requires of every Windows object store: creating a file (2.1.5.1.1,
/// "MUST update Link.ParentFile.LastModificationTime, Link.ParentFile.LastChangeTime"), adding a
/// hard link (2.1.5.15.7) and renaming (2.1.5.15.12: the source folder whenever the old name goes,
/// a rename inside one folder included, and the destination when the entry moves to a new one)
/// all move the parent's LastWriteTime and ChangeTime. The removal of a name on close (2.1.5.5) is
/// not stated there; the unit test below deletes a listed name on every platform, so a file system
/// that keeps a folder's times through a delete fails it. FAT and exFAT keep no ChangeTime and the
/// root folder of a FAT volume has no times at all ("File System Behavior in the Microsoft Windows
/// Environment", section 6), so only NTFS and ReFS vouch.
#[cfg(windows)]
mod windows_look {
    use std::fs::{File, OpenOptions};
    use std::os::windows::fs::OpenOptionsExt;
    use std::os::windows::io::AsRawHandle;
    use std::path::Path;

    use windows_sys::Win32::Storage::FileSystem::{
        FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_REPARSE_POINT, FILE_BASIC_INFO,
        FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT, FILE_FLAGS_AND_ATTRIBUTES,
        FILE_ID_INFO, FILE_INFO_BY_HANDLE_CLASS, FILE_READ_ATTRIBUTES, FILE_STANDARD_INFO,
        FileBasicInfo, FileIdInfo, FileStandardInfo, GetFileInformationByHandleEx,
        GetVolumeInformationByHandleW,
    };

    use super::{EntryLook, PathLook, Unvouched, names_nothing};
    use crate::literal_path::literal_path;

    /// 100-nanosecond ticks from 1601-01-01 to 1970-01-01.
    const UNIX_EPOCH_TICKS: i64 = 116_444_736_000_000_000;
    /// File systems whose folder times move with the names in them, as
    /// `GetVolumeInformationByHandleW` names them.
    const FOLDER_TIMES_KEPT: [&str; 2] = ["NTFS", "ReFS"];

    pub(super) fn look_at(path: &Path) -> Result<PathLook, Unvouched> {
        // `FILE_FLAG_BACKUP_SEMANTICS` lets a folder open.
        let own = open(
            path,
            FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS,
        )?;
        let own_look = own.as_ref().map(entry_look).transpose()?;
        let (followed, followed_look) = match own_look {
            // Nothing is there to lead anywhere.
            None => (None, None),
            // An entry that is no reparse point leads to itself: one handle answers for both.
            Some(look) if look.file_type & FILE_ATTRIBUTE_REPARSE_POINT == 0 => (None, own_look),
            Some(_) => {
                let followed = open(path, FILE_FLAG_BACKUP_SEMANTICS)?;
                let look = followed.as_ref().map(entry_look).transpose()?;
                (followed, look)
            }
        };
        // The volume of what the path leads to, or of the entry where it leads nowhere. A link
        // lives on NTFS or ReFS, as FAT holds none, so the entry's own volume needs no look of
        // its own when it leads elsewhere.
        if let Some(file) = followed.as_ref().or(own.as_ref())
            && !keeps_folder_times(file)
        {
            return Err(Unvouched);
        }
        Ok(PathLook {
            own: own_look,
            followed: followed_look,
        })
    }

    fn open(path: &Path, flags: FILE_FLAGS_AND_ATTRIBUTES) -> Result<Option<File>, Unvouched> {
        match OpenOptions::new()
            .access_mode(FILE_READ_ATTRIBUTES)
            .custom_flags(flags)
            .open(literal_path(path))
        {
            Ok(file) => Ok(Some(file)),
            Err(error) if names_nothing(&error) => Ok(None),
            Err(_) => Err(Unvouched),
        }
    }

    fn ticks_to_ns(ticks: i64) -> i128 {
        (i128::from(ticks) - i128::from(UNIX_EPOCH_TICKS)) * 100
    }

    fn entry_look(file: &File) -> Result<EntryLook, Unvouched> {
        let basic = handle_info::<FILE_BASIC_INFO>(file).ok_or(Unvouched)?;
        let standard = handle_info::<FILE_STANDARD_INFO>(file).ok_or(Unvouched)?;
        // Every NTFS and ReFS volume answers FileIdInfo on the Windows versions Rust supports;
        // the 64-bit file index of `GetFileInformationByHandle` is not unique on ReFS.
        let id = handle_info::<FILE_ID_INFO>(file).ok_or(Unvouched)?;
        Ok(EntryLook {
            file_type: basic.FileAttributes
                & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT),
            size: u64::try_from(standard.EndOfFile).map_err(|_| Unvouched)?,
            modified_ns: ticks_to_ns(basic.LastWriteTime),
            changed_ns: ticks_to_ns(basic.ChangeTime),
            identity: (
                id.VolumeSerialNumber,
                u128::from_le_bytes(id.FileId.Identifier),
            ),
        })
    }

    /// A structure `GetFileInformationByHandleEx` fills, with the class that fills it.
    trait HandleInfo: Default {
        const CLASS: FILE_INFO_BY_HANDLE_CLASS;
    }

    impl HandleInfo for FILE_BASIC_INFO {
        const CLASS: FILE_INFO_BY_HANDLE_CLASS = FileBasicInfo;
    }

    impl HandleInfo for FILE_STANDARD_INFO {
        const CLASS: FILE_INFO_BY_HANDLE_CLASS = FileStandardInfo;
    }

    impl HandleInfo for FILE_ID_INFO {
        const CLASS: FILE_INFO_BY_HANDLE_CLASS = FileIdInfo;
    }

    fn handle_info<T: HandleInfo>(file: &File) -> Option<T> {
        let mut info = T::default();
        let size = u32::try_from(std::mem::size_of::<T>()).ok()?;
        // SAFETY: the handle stays open for the call, and `info` is a `T` of `size` bytes, the
        // structure Microsoft documents `T::CLASS` to write ("FILE_INFO_BY_HANDLE_CLASS"); the
        // call writes no more than `size` bytes.
        let read = unsafe {
            GetFileInformationByHandleEx(
                file.as_raw_handle(),
                T::CLASS,
                (&mut info as *mut T).cast(),
                size,
            )
        };
        (read != 0).then_some(info)
    }

    fn keeps_folder_times(file: &File) -> bool {
        let mut name = [0u16; 64];
        let Ok(length) = u32::try_from(name.len()) else {
            return false;
        };
        // SAFETY: the handle stays open for the call; only the file-system name is asked for,
        // into `name` of `length` UTF-16 units, and every other out pointer is null.
        let read = unsafe {
            GetVolumeInformationByHandleW(
                file.as_raw_handle(),
                std::ptr::null_mut(),
                0,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                name.as_mut_ptr(),
                length,
            )
        };
        if read == 0 {
            return false;
        }
        let end = name
            .iter()
            .position(|&unit| unit == 0)
            .unwrap_or(name.len());
        name.get(..end).is_some_and(|units| {
            let name = String::from_utf16_lossy(units);
            FOLDER_TIMES_KEPT
                .iter()
                .any(|kept| name.eq_ignore_ascii_case(kept))
        })
    }
}

impl PathLook {
    /// Whether neither entry had changed within the racy window at `looked_at_ns`.
    fn is_settled_at(&self, looked_at_ns: i128) -> bool {
        [self.own, self.followed]
            .iter()
            .flatten()
            .all(|entry| is_settled_at(entry.modified_ns.max(entry.changed_ns), looked_at_ns))
    }
}

#[derive(Default)]
struct Noted {
    looks: HashMap<PathBuf, PathLook>,
    /// A look that cannot vouch was taken: the set never holds.
    unvouched: bool,
}

/// What a run of source questions touched, as it was when asked.
pub struct SourceProbes {
    looks: Vec<(PathBuf, PathLook)>,
    vouches: bool,
}

impl SourceProbes {
    /// The probes of a run that asked nothing of a source: they always hold.
    pub fn none() -> Self {
        Self {
            looks: Vec::new(),
            vouches: true,
        }
    }

    /// Whether every path noted is still what it was. A set noted with an unsettled or unreadable
    /// look never holds.
    pub fn still_hold(&self) -> bool {
        self.vouches
            && self
                .looks
                .iter()
                .all(|(path, was)| look_at(path).is_ok_and(|now| now == *was))
    }

    /// How many paths a [`Self::still_hold`] looks at.
    pub fn len(&self) -> usize {
        self.looks.len()
    }

    pub fn is_empty(&self) -> bool {
        self.looks.is_empty()
    }
}

/// Looks noted one at a time by a walk, each before what it vouches for is read.
pub(crate) struct WalkNotes {
    looks: Vec<(PathBuf, PathLook)>,
    vouches: bool,
}

impl WalkNotes {
    pub(crate) fn new() -> Self {
        Self {
            looks: Vec::new(),
            vouches: true,
        }
    }

    pub(crate) fn note(&mut self, path: &Path) {
        if !self.vouches {
            return;
        }
        let looked_at = now_nanoseconds();
        match look_at(path) {
            Ok(look) if look.is_settled_at(looked_at) => {
                self.looks.push((path.to_path_buf(), look));
            }
            _ => self.vouch_for_nothing(),
        }
    }

    /// The walk missed what a look cannot see change (a folder it could not list): the set never
    /// holds.
    pub(crate) fn vouch_for_nothing(&mut self) {
        self.vouches = false;
        self.looks.clear();
    }

    pub(crate) fn into_probes(self) -> SourceProbes {
        SourceProbes {
            looks: self.looks,
            vouches: self.vouches,
        }
    }
}

/// A source that answers as `inner` does and notes every path it was asked about.
pub struct ProbedSource<'a> {
    inner: &'a dyn SourceFiles,
    noted: Mutex<Noted>,
}

impl<'a> ProbedSource<'a> {
    pub fn new(inner: &'a dyn SourceFiles) -> Self {
        let probed = Self {
            inner,
            noted: Mutex::new(Noted::default()),
        };
        probed.note(inner.root());
        probed
    }

    /// The paths noted so far, each with its look.
    pub fn into_probes(self) -> SourceProbes {
        let noted = self
            .noted
            .into_inner()
            .unwrap_or_else(PoisonError::into_inner);
        SourceProbes {
            looks: noted.looks.into_iter().collect(),
            vouches: !noted.unvouched,
        }
    }

    /// Notes `path` and every folder between it and the root, each looked at once.
    fn note(&self, path: &Path) {
        let root = self.inner.root();
        let absolute = root.join(path);
        let mut noted = self.noted.lock().unwrap_or_else(PoisonError::into_inner);
        if noted.unvouched {
            return;
        }
        let looked_at = now_nanoseconds();
        let mut at: Option<&Path> = Some(absolute.as_path());
        while let Some(place) = at {
            if noted.looks.contains_key(place) {
                break;
            }
            match look_at(place) {
                Ok(look) if look.is_settled_at(looked_at) => {
                    noted.looks.insert(place.to_path_buf(), look);
                }
                _ => {
                    noted.unvouched = true;
                    noted.looks.clear();
                    return;
                }
            }
            if place == root {
                break;
            }
            at = place.parent().filter(|parent| parent.starts_with(root));
        }
    }
}

impl SourceFiles for ProbedSource<'_> {
    fn root(&self) -> &Path {
        self.inner.root()
    }

    fn kind(&self, path: &Path) -> Result<Option<EntryKind>, SourceReadError> {
        self.note(path);
        self.inner.kind(path)
    }

    fn link_kind(&self, path: &Path) -> Result<Option<EntryKind>, SourceReadError> {
        self.note(path);
        self.inner.link_kind(path)
    }

    fn regular_file_exists(&self, path: &Path) -> Result<bool, SourceReadError> {
        self.note(path);
        self.inner.regular_file_exists(path)
    }

    fn read_text(&self, path: &Path) -> Result<Cow<'_, str>, SourceReadError> {
        self.note(path);
        self.inner.read_text(path)
    }

    fn list_directory(&self, path: &Path) -> Result<DirectoryListing, SourceReadError> {
        self.note(path);
        self.inner.list_directory(path)
    }

    fn answers_from_census(&self) -> bool {
        self.inner.answers_from_census()
    }

    fn refused_a_read(&self) -> bool {
        self.inner.refused_a_read()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::DiskSource;

    /// `src` gains a name, `gone` loses one and `moved` renames one in place, each listed alone;
    /// `kept.ts` is never changed.
    fn settled_tree() -> (tempfile::TempDir, PathBuf) {
        let base = tempfile::tempdir().expect("temp dir");
        let root = dunce::canonicalize(base.path()).expect("real");
        for folder in ["src", "gone", "moved"] {
            std::fs::create_dir_all(root.join(folder)).expect("folder");
        }
        std::fs::write(root.join("src/a.ts"), "export const a = 1;\n").expect("a");
        std::fs::write(root.join("gone/old.ts"), "export const old = 1;\n").expect("old");
        std::fs::write(root.join("moved/before.ts"), "export const m = 1;\n").expect("before");
        std::fs::write(root.join("kept.ts"), "export const k = 1;\n").expect("kept");
        (base, root)
    }

    /// The racy window is measured against the times of the entries; the ctime of a fresh entry
    /// cannot be dated back, so these tests wait it out once.
    fn wait_out_the_window() {
        std::thread::sleep(std::time::Duration::from_nanos(
            u64::try_from(crate::SETTLE_NANOSECONDS).expect("positive") + 50_000_000,
        ));
    }

    #[test]
    fn probes_hold_until_a_read_file_changes_a_listed_folder_gains_loses_or_renames_a_name_or_a_missing_path_appears()
     {
        let (_base, root) = settled_tree();
        let fresh = DiskSource::new(&crate::SourceRoot::new(root.clone()), 1 << 20);
        let noted_fresh = ProbedSource::new(&fresh);
        let _ = noted_fresh.read_text(Path::new("src/a.ts"));
        let noted_fresh = noted_fresh.into_probes();
        assert!(
            !noted_fresh.still_hold(),
            "a file written inside the racy window vouches for nothing"
        );
        wait_out_the_window();
        let disk = DiskSource::new(&crate::SourceRoot::new(root.clone()), 1 << 20);
        let probe = |ask: &dyn Fn(&ProbedSource<'_>)| {
            let probed = ProbedSource::new(&disk);
            ask(&probed);
            probed.into_probes()
        };
        let listing = |folder: &'static str| {
            probe(&move |source| {
                let _ = source.list_directory(Path::new(folder));
            })
        };

        let read = probe(&|source| {
            let _ = source.read_text(Path::new("src/a.ts"));
        });
        let listed = listing("src");
        let lost = listing("gone");
        let renamed = listing("moved");
        let missing = probe(&|source| {
            let _ = source.kind(Path::new("src/b.ts"));
        });
        // A name below a file and a name the system refuses to spell are not there either: they
        // vouch as missing, not as a look the system would not answer.
        let below_a_file = probe(&|source| {
            let _ = source.kind(Path::new("kept.ts/b.ts"));
            let _ = source.kind(Path::new("src/a?.ts"));
        });
        let all = [&read, &listed, &lost, &renamed, &missing, &below_a_file];
        assert!(
            all.iter().all(|probes| probes.still_hold()),
            "nothing changed since the window passed"
        );

        std::fs::write(root.join("src/a.ts"), "export const a = 2;\n").expect("edit");
        assert!(!read.still_hold(), "the file that was read changed");
        assert!(
            listed.still_hold() && missing.still_hold() && below_a_file.still_hold(),
            "an edit in place changes no name in the folder"
        );

        std::fs::write(root.join("src/b.ts"), "export const b = 1;\n").expect("add");
        assert!(
            !listed.still_hold(),
            "the folder that was listed gained a name"
        );
        assert!(
            !missing.still_hold(),
            "the path that was missing is there now"
        );
        assert!(lost.still_hold() && renamed.still_hold());

        std::fs::remove_file(root.join("gone/old.ts")).expect("delete");
        assert!(!lost.still_hold(), "the folder that was listed lost a name");
        assert!(renamed.still_hold());

        std::fs::rename(root.join("moved/before.ts"), root.join("moved/after.ts")).expect("rename");
        assert!(
            !renamed.still_hold(),
            "a name in the folder that was listed was renamed in place"
        );
    }
}
