//! Folders and the entries in them, reached through open descriptors that never follow a link.
//! Each step opens one name relative to the folder before it with `O_NOFOLLOW`, so a folder
//! swapped for a link after it was inspected fails instead of redirecting a read or a write.
//! Every descriptor here is owned (`rustix`), so none is leaked or closed twice.

use rustix::fs::{AtFlags, Dir, FileType, Mode, OFlags, RenameFlags};
use std::ffi::{CStr, CString};
use std::fs::File;
use std::io;
use std::os::fd::AsFd;
use std::path::{Component, Path};

/// How a folder on the way down is opened.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FolderOpening {
    /// Readable, so its names can be listed.
    Listable,
    /// Only passed through, so a folder that grants search but not read (`0311`) is still passed.
    /// Where the system has no such flag the folder must also be readable.
    PassThrough,
}

/// Why one name could not be opened without following a link.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    Link,
    NotAFolder,
    Missing,
    PermissionDenied,
    Other,
}

#[derive(Debug)]
pub enum WalkError {
    /// The path does not start at `/`.
    NotAbsolute,
    /// The path names `.`, `..` or a prefix.
    UnsupportedComponent,
    /// `/` itself could not be opened.
    Root(io::Error),
    /// A folder below `/` could not be opened without following a link.
    Folder { refusal: Refusal, error: io::Error },
}

/// The one root-to-leaf walk: opens `/`, then each component of `path` below it with
/// `O_NOFOLLOW`, and answers the last folder.
pub fn open_folder_no_follow(path: &Path, opening: FolderOpening) -> Result<File, WalkError> {
    if !path.is_absolute() {
        return Err(WalkError::NotAbsolute);
    }
    let mut current = File::from(
        rustix::fs::open("/", folder_flags(opening), Mode::empty())
            .map_err(|error| WalkError::Root(error.into()))?,
    );
    for component in path.components() {
        match component {
            Component::RootDir => {}
            Component::Normal(name) => {
                current = open_folder_at(&current, name, opening)
                    .map_err(|(refusal, error)| WalkError::Folder { refusal, error })?;
            }
            _ => return Err(WalkError::UnsupportedComponent),
        }
    }
    Ok(current)
}

fn folder_flags(opening: FolderOpening) -> OFlags {
    let access = match opening {
        FolderOpening::Listable => OFlags::RDONLY | OFlags::DIRECTORY,
        FolderOpening::PassThrough => pass_through_flags(),
    };
    access | OFlags::CLOEXEC | OFlags::NOFOLLOW
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
fn pass_through_flags() -> OFlags {
    // `O_SEARCH` has no rustix name on Apple systems; the bits are the system's own.
    OFlags::from_bits_retain(libc::O_SEARCH as u32)
}

#[cfg(any(target_os = "linux", target_os = "android"))]
fn pass_through_flags() -> OFlags {
    OFlags::PATH | OFlags::DIRECTORY
}

#[cfg(not(any(
    target_os = "macos",
    target_os = "ios",
    target_os = "linux",
    target_os = "android"
)))]
fn pass_through_flags() -> OFlags {
    OFlags::RDONLY | OFlags::DIRECTORY
}

/// Opens the folder `name` inside `parent` without following a link.
pub fn open_folder_at<P: rustix::path::Arg + Copy>(
    parent: &impl AsFd,
    name: P,
    opening: FolderOpening,
) -> Result<File, (Refusal, io::Error)> {
    let folder = open_classified(parent, name, folder_flags(opening))?;
    if opening == FolderOpening::PassThrough {
        // `O_PATH | O_NOFOLLOW` can hold a link itself instead of failing on it.
        let kind = folder
            .metadata()
            .map_err(|error| (refusal_of(&error), error))?;
        let kind = kind.file_type();
        if kind.is_symlink() {
            return Err((Refusal::Link, io::Error::from(rustix::io::Errno::LOOP)));
        }
        if !kind.is_dir() {
            return Err((
                Refusal::NotAFolder,
                io::Error::from(rustix::io::Errno::NOTDIR),
            ));
        }
    }
    Ok(folder)
}

/// Opens the entry `name` inside `parent` to read it, without following a link. `O_NONBLOCK`
/// keeps a FIFO planted under the name from holding the open.
pub fn open_file_at<P: rustix::path::Arg + Copy>(
    parent: &impl AsFd,
    name: P,
) -> Result<File, (Refusal, io::Error)> {
    open_classified(
        parent,
        name,
        OFlags::RDONLY | OFlags::CLOEXEC | OFlags::NOFOLLOW | OFlags::NONBLOCK,
    )
}

/// Creates `name` inside `parent` for writing, failing when any entry already has the name.
pub fn create_new_file_at<P: rustix::path::Arg>(
    parent: &impl AsFd,
    name: P,
    mode: rustix::fs::RawMode,
) -> io::Result<File> {
    rustix::fs::openat(
        parent,
        name,
        OFlags::WRONLY | OFlags::CREATE | OFlags::EXCL | OFlags::CLOEXEC | OFlags::NOFOLLOW,
        Mode::from_bits_truncate(mode),
    )
    .map(File::from)
    .map_err(io::Error::from)
}

/// Opens `name` with `flags | O_NOFOLLOW | O_CLOEXEC`; a failure says whether a link was met.
pub fn open_with_at<P: rustix::path::Arg>(
    parent: &impl AsFd,
    name: P,
    flags: OFlags,
    mode: rustix::fs::RawMode,
) -> io::Result<File> {
    rustix::fs::openat(
        parent,
        name,
        flags | OFlags::CLOEXEC | OFlags::NOFOLLOW,
        Mode::from_bits_truncate(mode),
    )
    .map(File::from)
    .map_err(io::Error::from)
}

fn open_classified<P: rustix::path::Arg + Copy>(
    parent: &impl AsFd,
    name: P,
    flags: OFlags,
) -> Result<File, (Refusal, io::Error)> {
    match rustix::fs::openat(parent, name, flags, Mode::empty()) {
        Ok(descriptor) => Ok(File::from(descriptor)),
        Err(errno) => {
            // `ENOTDIR` and `ELOOP` both mean a link on some systems; the entry itself decides.
            let is_link = matches!(
                rustix::fs::statat(parent, name, AtFlags::SYMLINK_NOFOLLOW),
                Ok(stat) if file_type(&stat) == FileType::Symlink
            );
            let error = io::Error::from(errno);
            let refusal = if is_link || errno == rustix::io::Errno::LOOP {
                Refusal::Link
            } else if errno == rustix::io::Errno::NOTDIR {
                Refusal::NotAFolder
            } else {
                refusal_of(&error)
            };
            Err((refusal, error))
        }
    }
}

fn refusal_of(error: &io::Error) -> Refusal {
    match error.kind() {
        io::ErrorKind::NotFound => Refusal::Missing,
        io::ErrorKind::PermissionDenied => Refusal::PermissionDenied,
        _ => Refusal::Other,
    }
}

/// What `fstatat(AT_SYMLINK_NOFOLLOW)` says of one entry, in the units `MetadataExt` uses.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct EntryFacts {
    pub kind: FileType,
    pub device: u64,
    pub inode: u64,
    pub size: u64,
    pub modified_seconds: i64,
    /// The part of a second past `modified_seconds`.
    pub modified_nanoseconds: i64,
}

/// The facts of `name` inside `parent`, of a link itself rather than what it points at.
pub fn entry_facts_at<P: rustix::path::Arg>(parent: &impl AsFd, name: P) -> io::Result<EntryFacts> {
    let stat = rustix::fs::statat(parent, name, AtFlags::SYMLINK_NOFOLLOW)?;
    Ok(facts_of(&stat))
}

/// The same facts of an open file, so a caller can tell whether a name still holds it.
pub fn open_file_facts(file: &impl AsFd) -> io::Result<EntryFacts> {
    Ok(facts_of(&rustix::fs::fstat(file)?))
}

#[allow(
    clippy::cast_sign_loss,
    clippy::cast_possible_wrap,
    clippy::unnecessary_cast,
    reason = "the field widths differ by system; these are the casts `MetadataExt` makes"
)]
fn facts_of(stat: &rustix::fs::Stat) -> EntryFacts {
    EntryFacts {
        kind: file_type(stat),
        device: stat.st_dev as u64,
        inode: stat.st_ino as u64,
        size: stat.st_size.max(0) as u64,
        modified_seconds: stat.st_mtime as i64,
        modified_nanoseconds: stat.st_mtime_nsec as i64,
    }
}

#[allow(
    clippy::unnecessary_cast,
    reason = "`st_mode` is 16 bits on Apple systems and 32 elsewhere"
)]
fn file_type(stat: &rustix::fs::Stat) -> FileType {
    FileType::from_raw_mode(stat.st_mode as rustix::fs::RawMode)
}

/// The names in `folder` without `.` and `..`, in the order the system lists them. A read
/// error is an item, never the end of the folder, so a caller cannot mistake a failed
/// listing for a short one. The folder's own descriptor and offset are untouched: the
/// listing reads through a fresh descriptor of its own.
pub fn entry_names(folder: &impl AsFd) -> io::Result<EntryNames> {
    Ok(EntryNames {
        directory: Dir::read_from(folder)?,
    })
}

pub struct EntryNames {
    directory: Dir,
}

impl Iterator for EntryNames {
    type Item = io::Result<CString>;

    fn next(&mut self) -> Option<Self::Item> {
        loop {
            return match self.directory.read()? {
                Ok(entry) => {
                    if matches!(entry.file_name().to_bytes(), b"." | b"..") {
                        continue;
                    }
                    Some(Ok(entry.file_name().to_owned()))
                }
                Err(errno) => Some(Err(errno.into())),
            };
        }
    }
}

/// Removes the entry `name` (not a folder) from `parent`.
pub fn remove_file_at(parent: &impl AsFd, name: &CStr) -> io::Result<()> {
    rustix::fs::unlinkat(parent, name, AtFlags::empty()).map_err(io::Error::from)
}

/// Removes the folder `name` from `parent` with all it holds. Each step goes from an open folder and
/// a link is removed itself, so nothing outside `parent` is reached.
pub fn remove_folder_at(parent: &impl AsFd, name: &CStr) -> io::Result<()> {
    let folder =
        open_folder_at(parent, name, FolderOpening::Listable).map_err(|(_, error)| error)?;
    let names = entry_names(&folder)?.collect::<io::Result<Vec<_>>>()?;
    for name in names {
        remove_entry_at(&folder, &name)?;
    }
    rustix::fs::unlinkat(parent, name, AtFlags::REMOVEDIR).map_err(io::Error::from)
}

/// [`remove_file_at`] or [`remove_folder_at`], as `name` is one or the other.
pub fn remove_entry_at(parent: &impl AsFd, name: &CStr) -> io::Result<()> {
    if entry_facts_at(parent, name)?.kind == FileType::Directory {
        remove_folder_at(parent, name)
    } else {
        remove_file_at(parent, name)
    }
}

/// Moves `from` to the free name `to` in the same folder; an entry already there answers
/// `AlreadyExists` and is never replaced. It is a rename, not a second name, because macOS tells no
/// watcher when a file that once had two names is deleted, so the app would list it for good. A
/// disk without an exclusive rename gets the second name, and the first is then removed; one
/// without second names either (exFAT, FAT) has the name claimed before the rename.
pub fn move_new_at(parent: &impl AsFd, from: &CStr, to: &CStr) -> io::Result<()> {
    match rustix::fs::renameat_with(parent, from, parent, to, RenameFlags::NOREPLACE) {
        Err(error) if is_not_offered(error) => link_then_remove_at(parent, from, to),
        moved => moved.map_err(io::Error::from),
    }
}

fn link_then_remove_at(parent: &impl AsFd, from: &CStr, to: &CStr) -> io::Result<()> {
    match rustix::fs::linkat(parent, from, parent, to, AtFlags::empty()) {
        // Linux answers PERM for a disk that gives a file one name only.
        Err(error) if is_not_offered(error) || error == rustix::io::Errno::PERM => {
            return claim_then_rename_at(parent, from, to);
        }
        linked => linked?,
    }
    // The new name already holds the file, so the create landed whatever becomes of the old one.
    if let Err(error) = remove_file_at(parent, from) {
        log::warn!("created a file but could not remove its private temporary: {error}");
    }
    Ok(())
}

/// Whether the disk answers that it does not know the call. The two "not supported" codes are one
/// number on Linux and two on macOS, where a network disk can answer either.
fn is_not_offered(error: rustix::io::Errno) -> bool {
    use rustix::io::Errno;

    [Errno::INVAL, Errno::NOSYS, Errno::NOTSUP, Errno::OPNOTSUPP].contains(&error)
}

/// Takes the name `to` with an empty file, which fails when anything holds it, and renames `from`
/// over that file of our own. A program that wrote into it, or put its own file there, meanwhile
/// keeps the name. One that does so between that look and the rename is not seen, and a stop there leaves the empty file:
/// such a disk has no step that does both at once.
fn claim_then_rename_at(parent: &impl AsFd, from: &CStr, to: &CStr) -> io::Result<()> {
    create_new_file_at(parent, to, 0o600)?;
    rename_over_claimed_at(parent, from, to)
}

fn rename_over_claimed_at(parent: &impl AsFd, from: &CStr, to: &CStr) -> io::Result<()> {
    let held = entry_facts_at(parent, to)?;
    if held.kind != FileType::RegularFile || held.size > 0 {
        return Err(io::ErrorKind::AlreadyExists.into());
    }
    rustix::fs::renameat(parent, from, parent, to).map_err(|error| {
        if let Err(left) = remove_file_at(parent, to) {
            log::warn!("could not remove the empty file that held a name: {left}");
        }
        error.into()
    })
}

/// Takes the exclusive `flock` on `file` without waiting.
pub fn try_lock_exclusive(file: &File) -> io::Result<()> {
    rustix::fs::flock(file, rustix::fs::FlockOperation::NonBlockingLockExclusive)
        .map_err(io::Error::from)
}

/// Makes a FIFO at `path` with mode 0600, as a test plants one where a file belongs.
#[cfg(feature = "test-hooks")]
pub fn make_fifo(path: &Path) {
    let mut command = std::process::Command::new("mkfifo");
    let made = command.args(["-m", "600"]).arg(path).status();
    assert!(
        made.is_ok_and(|status| status.success()),
        "mkfifo {}",
        path.display()
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;

    /// A folder of the test's own, spelled as the file system resolves it, gone when it is dropped.
    struct Scratch {
        path: std::path::PathBuf,
        _folder: tempfile::TempDir,
    }

    impl std::ops::Deref for Scratch {
        type Target = std::path::PathBuf;

        fn deref(&self) -> &std::path::PathBuf {
            &self.path
        }
    }

    impl AsRef<Path> for Scratch {
        fn as_ref(&self) -> &Path {
            &self.path
        }
    }

    fn scratch(label: &str) -> Scratch {
        let folder = tempfile::Builder::new()
            .prefix(&format!("atlas-directory-handles-{label}-"))
            .tempdir()
            .unwrap();
        Scratch {
            path: crate::verbatim::canonicalize(folder.path()).unwrap(),
            _folder: folder,
        }
    }

    #[test]
    fn a_file_moved_to_a_new_name_never_replaces_one() {
        let folder = scratch("move-new");
        let parent = File::open(folder.as_path()).unwrap();
        for (name, text) in [("first", "one"), ("second", "two")] {
            std::fs::write(folder.join(name), text).unwrap();
        }
        let taken = move_new_at(&parent, c"first", c"second").unwrap_err();
        assert_eq!(taken.kind(), io::ErrorKind::AlreadyExists);
        let taken = claim_then_rename_at(&parent, c"first", c"second").unwrap_err();
        assert_eq!(taken.kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(
            std::fs::read_to_string(folder.join("second")).unwrap(),
            "two"
        );
        assert!(claim_then_rename_at(&parent, c"missing", c"fourth").is_err());
        assert!(!folder.join("fourth").exists());
        claim_then_rename_at(&parent, c"first", c"fourth").unwrap();
        move_new_at(&parent, c"fourth", c"third").unwrap();
        let read = |name: &str| std::fs::read_to_string(folder.join(name)).ok();
        assert_eq!(read("second").as_deref(), Some("two"));
        assert_eq!((read("first"), read("third")), (None, Some("one".into())));
    }

    #[test]
    fn a_name_another_program_wrote_into_after_it_was_claimed_is_left_to_that_program() {
        let folder = scratch("claimed");
        let parent = File::open(folder.as_path()).unwrap();
        std::fs::write(folder.join("first"), "one").unwrap();
        let write_into_it = || std::fs::write(folder.join("second"), "theirs").unwrap();
        let replace_it = || {
            std::fs::write(folder.join("theirs"), "theirs").unwrap();
            std::fs::rename(folder.join("theirs"), folder.join("second")).unwrap();
        };
        for take_the_name in [&write_into_it as &dyn Fn(), &replace_it] {
            create_new_file_at(&parent, c"second", 0o600).unwrap();
            take_the_name();
            let taken = rename_over_claimed_at(&parent, c"first", c"second").unwrap_err();
            assert_eq!(taken.kind(), io::ErrorKind::AlreadyExists);
            let read = |name: &str| std::fs::read_to_string(folder.join(name)).unwrap();
            assert_eq!(
                (read("first"), read("second")),
                ("one".into(), "theirs".into())
            );
            std::fs::remove_file(folder.join("second")).unwrap();
        }
    }

    #[test]
    fn a_disk_without_an_exclusive_rename_is_told_by_either_not_supported_code() {
        for code in [libc::ENOTSUP, libc::EOPNOTSUPP, libc::EINVAL, libc::ENOSYS] {
            let error = rustix::io::Errno::from_raw_os_error(code);
            assert!(is_not_offered(error), "{error}");
        }
        assert!(!is_not_offered(rustix::io::Errno::EXIST));
    }

    /// Once the new name is linked the file exists: a temporary that cannot be removed after that
    /// is left and logged, and the move still answers that it landed.
    #[test]
    fn a_linked_move_succeeds_when_its_temporary_cannot_be_removed() {
        use std::os::unix::fs::PermissionsExt;

        let folder = scratch("link-then-remove");
        std::fs::create_dir(folder.join("notes")).unwrap();
        std::fs::write(folder.join("temporary"), "made").unwrap();
        let parent = File::open(folder.as_path()).unwrap();
        // The link into `notes/` lands; the unlink in the read-only folder then fails.
        let lock = |mode| {
            std::fs::set_permissions(folder.as_path(), std::fs::Permissions::from_mode(mode))
        };
        lock(0o555).unwrap();
        let moved = link_then_remove_at(&parent, c"temporary", c"notes/new.md");
        lock(0o755).unwrap();
        moved.unwrap();
        let made = std::fs::read_to_string(folder.join("notes/new.md")).unwrap();
        assert_eq!(made, "made");
        assert!(folder.join("temporary").exists(), "it stays, as logged");
    }

    #[test]
    fn a_link_anywhere_on_the_way_is_refused_as_a_link() {
        let base = scratch("link");
        std::fs::create_dir_all(base.join("real/inner")).unwrap();
        symlink(base.join("real"), base.join("linked")).unwrap();
        for opening in [FolderOpening::Listable, FolderOpening::PassThrough] {
            assert!(open_folder_no_follow(&base.join("real/inner"), opening).is_ok());
            match open_folder_no_follow(&base.join("linked/inner"), opening) {
                Err(WalkError::Folder {
                    refusal: Refusal::Link,
                    ..
                }) => {}
                other => panic!("{opening:?}: {other:?}"),
            }
        }
        std::fs::write(base.join("file"), "x").unwrap();
        match open_folder_no_follow(&base.join("file"), FolderOpening::Listable) {
            Err(WalkError::Folder {
                refusal: Refusal::NotAFolder,
                ..
            }) => {}
            other => panic!("{other:?}"),
        }
        assert!(matches!(
            open_folder_no_follow(Path::new("relative"), FolderOpening::Listable),
            Err(WalkError::NotAbsolute)
        ));
        assert!(matches!(
            open_folder_no_follow(&base.join("real/../real"), FolderOpening::Listable),
            Err(WalkError::UnsupportedComponent)
        ));
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_removed_folder_takes_its_links_and_nothing_they_lead_to() {
        let base = scratch("remove-folder");
        std::fs::create_dir_all(base.join("gone/inner/deeper")).unwrap();
        std::fs::create_dir(base.join("outside")).unwrap();
        for file in ["gone/inner/deeper/a", "gone/b", "outside/mine"] {
            std::fs::write(base.join(file), "x").unwrap();
        }
        symlink(base.join("outside"), base.join("gone/inner/link")).unwrap();
        symlink(base.join("outside"), base.join("linked")).unwrap();
        let parent = File::open(base.as_path()).unwrap();
        assert!(remove_folder_at(&parent, c"linked").is_err());
        remove_folder_at(&parent, c"gone").unwrap();
        assert!(!base.join("gone").exists());
        assert!(base.join("outside/mine").exists());
    }

    #[test]
    fn a_folder_that_grants_search_but_not_read_is_passed_through() {
        use std::os::unix::fs::PermissionsExt;
        let base = scratch("search");
        std::fs::create_dir_all(base.join("closed/inner")).unwrap();
        std::fs::set_permissions(base.join("closed"), std::fs::Permissions::from_mode(0o311))
            .unwrap();
        let passed = open_folder_no_follow(&base.join("closed/inner"), FolderOpening::PassThrough);
        std::fs::set_permissions(base.join("closed"), std::fs::Permissions::from_mode(0o755))
            .unwrap();
        assert!(passed.is_ok(), "{passed:?}");
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn the_listing_skips_the_dot_entries_and_leaves_the_folder_handle_where_it_was() {
        let base = scratch("names");
        for name in ["a", "b", "c"] {
            std::fs::write(base.join(name), name).unwrap();
        }
        let folder = open_folder_no_follow(&base, FolderOpening::Listable).unwrap();
        for _ in 0..2 {
            let mut names = entry_names(&folder)
                .unwrap()
                .map(|name| name.unwrap().into_string().unwrap())
                .collect::<Vec<_>>();
            names.sort();
            assert_eq!(names, ["a", "b", "c"]);
        }
        let _ = std::fs::remove_dir_all(base);
    }
}
