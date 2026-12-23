//! A Windows write into a folder held open, so a junction swapped in after the folder was checked
//! cannot carry the write elsewhere. The folder is opened once by its path, and the open handle's
//! final path (`GetFinalPathNameByHandleW`) must be the real path the caller checked: a junction,
//! a link or another folder moved in before the open is refused there. Every later step names the
//! handle, never the path: the temporary is created relative to it (`NtCreateFile` with the folder
//! as `RootDirectory`), filled and flushed through its own handle, and renamed over the file
//! relative to the folder (`NtSetInformationFile`, `FileRenameInformationEx`), or published
//! without replacing anything for a create-only write. The temporary's
//! name is unguessable and its create refuses whatever holds the name, a link included
//! (`FILE_OPEN_REPARSE_POINT`), so nothing planted there is followed. The folder is held without
//! `FILE_SHARE_DELETE`, so it cannot be renamed away while the write runs.
//!
//! Unix gets the same from `openat` and `renameat` on an `O_NOFOLLOW` folder descriptor.

use std::ffi::{OsStr, OsString};
use std::fs::{File, OpenOptions};
use std::io;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::fs::OpenOptionsExt;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::path::{Path, PathBuf};

use windows_sys::Wdk::Foundation::OBJECT_ATTRIBUTES;
use windows_sys::Wdk::Storage::FileSystem::{
    FILE_CREATE, FILE_DIRECTORY_FILE, FILE_INFORMATION_CLASS, FILE_NON_DIRECTORY_FILE, FILE_OPEN,
    FILE_OPEN_IF, FILE_OPEN_REPARSE_POINT, FILE_RENAME_INFORMATION, FILE_RENAME_POSIX_SEMANTICS,
    FILE_RENAME_REPLACE_IF_EXISTS, FILE_SYNCHRONOUS_IO_NONALERT, FileRenameInformation,
    FileRenameInformationEx, NTCREATEFILE_CREATE_DISPOSITION, NTCREATEFILE_CREATE_OPTIONS,
    NtCreateFile, NtSetInformationFile,
};
use windows_sys::Win32::Foundation::{
    OBJ_CASE_INSENSITIVE, RtlNtStatusToDosError, STATUS_INVALID_PARAMETER, UNICODE_STRING,
};
use windows_sys::Win32::Storage::FileSystem::{
    DELETE, FILE_ACCESS_RIGHTS, FILE_ADD_FILE, FILE_ADD_SUBDIRECTORY, FILE_ATTRIBUTE_NORMAL,
    FILE_ATTRIBUTE_REPARSE_POINT, FILE_DISPOSITION_INFO, FILE_FLAG_BACKUP_SEMANTICS,
    FILE_GENERIC_WRITE, FILE_READ_ATTRIBUTES, FILE_SHARE_DELETE, FILE_SHARE_MODE, FILE_SHARE_READ,
    FILE_SHARE_WRITE, FILE_TRAVERSE, FileDispositionInfo, SYNCHRONIZE, SetFileInformationByHandle,
};
use windows_sys::Win32::System::IO::IO_STATUS_BLOCK;

use crate::fault_points::{Operation, flush, perform};
use crate::literal_path::{literal_path, plain_path};
use crate::temporary_name::next_unguessable_temporary_name;

/// What a held folder may do: look up, add a file or a folder, and read its own attributes.
const FOLDER_ACCESS: FILE_ACCESS_RIGHTS =
    FILE_TRAVERSE | FILE_ADD_FILE | FILE_ADD_SUBDIRECTORY | FILE_READ_ATTRIBUTES;

/// Why a folder could not be held for a write.
#[derive(Debug, thiserror::Error)]
pub enum HeldFolderError {
    /// The folder's handle leads somewhere other than the real path that was checked: a junction,
    /// a link or a move came between the check and the open.
    #[error("the folder {} now leads to {}", checked.display(), found.display())]
    Elsewhere { checked: PathBuf, found: PathBuf },
    #[error(transparent)]
    Io(#[from] io::Error),
}

/// Whether [`HeldFolder::create_file_with`] placed its file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Created {
    New,
    /// Something already held the name; it was left as it was.
    Taken,
}

/// A folder open for writes into it, at the real path it was checked at (see the module
/// documentation).
pub struct HeldFolder {
    handle: File,
    path: PathBuf,
}

impl HeldFolder {
    /// Opens `folder`, a real path as [`crate::real_path`] gives it, and refuses it unless the
    /// open handle leads to that same path.
    pub fn open(folder: &Path) -> Result<Self, HeldFolderError> {
        let handle = OpenOptions::new()
            .access_mode(FOLDER_ACCESS | SYNCHRONIZE)
            .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS)
            .open(literal_path(folder))?;
        let found = crate::plain_file::path_of(&handle)?;
        if plain_path(&found) != plain_path(folder) {
            return Err(HeldFolderError::Elsewhere {
                checked: folder.to_path_buf(),
                found,
            });
        }
        Ok(Self {
            handle,
            path: folder.to_path_buf(),
        })
    }

    /// The folder `name` in this one, created when nothing holds the name, and held as this one
    /// is. A link or a junction at the name is refused, never followed, so no folder is made
    /// where it leads.
    pub fn open_or_create_child(&self, name: &OsStr) -> Result<Self, HeldFolderError> {
        use std::os::windows::fs::MetadataExt;
        let path = self.path.join(name);
        let handle = open_or_create_folder_in(&self.handle, name)?;
        if handle.metadata()?.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            let found = crate::plain_file::path_of(&handle)?;
            return Err(HeldFolderError::Elsewhere {
                checked: path,
                found,
            });
        }
        Ok(Self { handle, path })
    }

    /// Writes the whole of `name` in this folder as [`crate::write_file_durably_with`] writes a
    /// path: `write_contents` writes the contents into a private temporary, which is flushed; then
    /// `before_rename` runs, and the temporary takes the name. An error from either removes the
    /// temporary and leaves `name` as it was. Windows offers no folder flush, and its rename is
    /// already durable.
    pub fn write_file_with(
        &self,
        name: &OsStr,
        write_contents: impl FnOnce(&mut File) -> io::Result<()>,
        before_rename: impl FnOnce() -> io::Result<()>,
    ) -> io::Result<()> {
        let target = self.path.join(name);
        let (temporary, mut file) = self.create_temporary(&name.to_string_lossy())?;
        let written = (|| {
            write_contents(&mut file)?;
            flush(&temporary, || file.sync_all())?;
            before_rename()?;
            perform(Operation::Rename, &target, || {
                rename_within(&file, &self.handle, name, Replace::Yes)
            })
        })();
        if written.is_err() {
            let _ = perform(Operation::Remove, &temporary, || delete_on_close(&file));
        }
        written
    }

    /// Creates `name` in this folder, never replacing it: the contents are written whole into a
    /// private temporary, which then takes the name only while nothing holds it. A name already
    /// taken, even by a link, leaves it as it was and answers [`Created::Taken`].
    pub fn create_file_with(
        &self,
        name: &OsStr,
        write_contents: impl FnOnce(&mut File) -> io::Result<()>,
    ) -> io::Result<Created> {
        self.create_file_checked(name, write_contents, || Ok(()))
    }

    /// [`HeldFolder::create_file_with`] with `before_rename` run right before the name is taken; an
    /// error from it removes the temporary.
    pub fn create_file_checked(
        &self,
        name: &OsStr,
        write_contents: impl FnOnce(&mut File) -> io::Result<()>,
        before_rename: impl FnOnce() -> io::Result<()>,
    ) -> io::Result<Created> {
        let names = std::iter::once(name.to_os_string());
        let placed = self.place_first_free(names, write_contents, before_rename)?;
        Ok(placed.map_or(Created::Taken, |_| Created::New))
    }

    /// Creates the first of `names` that nothing holds, as [`HeldFolder::create_file_with`] does,
    /// writing the contents once: the name used, or `None` when every one was taken.
    pub fn create_first_free_with(
        &self,
        names: impl Iterator<Item = OsString>,
        write_contents: impl FnOnce(&mut File) -> io::Result<()>,
    ) -> io::Result<Option<OsString>> {
        self.place_first_free(names, write_contents, || Ok(()))
    }

    fn place_first_free(
        &self,
        names: impl Iterator<Item = OsString>,
        write_contents: impl FnOnce(&mut File) -> io::Result<()>,
        before_rename: impl FnOnce() -> io::Result<()>,
    ) -> io::Result<Option<OsString>> {
        let mut names = names.peekable();
        let Some(first) = names.peek() else {
            return Ok(None);
        };
        let (temporary, mut file) = self.create_temporary(&first.to_string_lossy())?;
        let placed = (|| {
            write_contents(&mut file)?;
            flush(&temporary, || file.sync_all())?;
            before_rename()?;
            for name in names {
                match perform(Operation::Rename, &self.path.join(&name), || {
                    rename_within(&file, &self.handle, &name, Replace::Never)
                }) {
                    Ok(()) => return Ok(Some(name)),
                    Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
                    Err(error) => return Err(error),
                }
            }
            Ok(None)
        })();
        if !matches!(placed, Ok(Some(_))) {
            let _ = perform(Operation::Remove, &temporary, || delete_on_close(&file));
        }
        placed
    }

    fn create_temporary(&self, file_name: &str) -> io::Result<(PathBuf, File)> {
        let mut last = None;
        for _ in 0..64 {
            let candidate = next_unguessable_temporary_name(file_name);
            let shown = self.path.join(&candidate);
            match perform(Operation::Create, &shown, || {
                create_new_in(&self.handle, OsStr::new(&candidate))
            }) {
                Ok(file) => return Ok((shown, file)),
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => last = Some(error),
                Err(error) => return Err(error),
            }
        }
        Err(last.unwrap_or_else(|| io::Error::from(io::ErrorKind::AlreadyExists)))
    }
}

/// The error a failing `NTSTATUS` stands for.
fn status_error(status: i32) -> io::Error {
    // SAFETY: a pure translation of a status value.
    let code = unsafe { RtlNtStatusToDosError(status) };
    io::Error::from_raw_os_error(i32::try_from(code).unwrap_or(i32::MAX))
}

/// The UTF-16 units of `name`, which holds no separator: a name inside the folder, never a path.
fn name_units(name: &OsStr) -> io::Result<Vec<u16>> {
    let units: Vec<u16> = name.encode_wide().collect();
    if units.is_empty()
        || units
            .iter()
            .any(|&unit| unit == u16::from(b'\\') || unit == u16::from(b'/'))
    {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "a held folder writes a name, not a path",
        ));
    }
    Ok(units)
}

/// Creates `name` in `folder` for writing, refused when anything holds the name already, a link
/// or a junction included, which is never followed. Nobody else may open it while it is written,
/// and the handle may rename and delete it.
fn create_new_in(folder: &File, name: &OsStr) -> io::Result<File> {
    let created = open_relative(
        folder,
        name,
        Relative {
            access: FILE_GENERIC_WRITE | DELETE,
            share: 0,
            disposition: FILE_CREATE,
            options: FILE_NON_DIRECTORY_FILE,
        },
    );
    match created {
        Err(error)
            if error.kind() != io::ErrorKind::AlreadyExists && name_is_held(folder, name) =>
        {
            Err(io::Error::from(io::ErrorKind::AlreadyExists))
        }
        created => created,
    }
}

/// Whether anything holds `name` in `folder`. A junction there refuses a file create with access
/// denied rather than a name collision, and a caller passes over a taken name.
fn name_is_held(folder: &File, name: &OsStr) -> bool {
    open_relative(
        folder,
        name,
        Relative {
            access: FILE_READ_ATTRIBUTES,
            share: FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
            disposition: FILE_OPEN,
            options: 0,
        },
    )
    .is_ok()
}

/// Opens the folder `name` in `folder`, creating it when nothing holds the name. A link or a
/// junction there is opened as itself, never followed, so its facts can refuse it.
fn open_or_create_folder_in(folder: &File, name: &OsStr) -> io::Result<File> {
    open_relative(
        folder,
        name,
        Relative {
            access: FOLDER_ACCESS,
            share: FILE_SHARE_READ | FILE_SHARE_WRITE,
            disposition: FILE_OPEN_IF,
            options: FILE_DIRECTORY_FILE,
        },
    )
}

/// How [`open_relative`] opens a name.
#[derive(Clone, Copy)]
struct Relative {
    access: FILE_ACCESS_RIGHTS,
    share: FILE_SHARE_MODE,
    disposition: NTCREATEFILE_CREATE_DISPOSITION,
    options: NTCREATEFILE_CREATE_OPTIONS,
}

/// `NtCreateFile` of `name` relative to `folder`, synchronous, with a reparse point at the name
/// opened as itself (`FILE_OPEN_REPARSE_POINT`).
fn open_relative(folder: &File, name: &OsStr, how: Relative) -> io::Result<File> {
    let units = name_units(name)?;
    let length = u16::try_from(units.len() * 2)
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "the name is too long"))?;
    let object_name = UNICODE_STRING {
        Length: length,
        MaximumLength: length,
        Buffer: units.as_ptr().cast_mut(),
    };
    let attributes = OBJECT_ATTRIBUTES {
        Length: u32::try_from(std::mem::size_of::<OBJECT_ATTRIBUTES>()).unwrap_or(u32::MAX),
        RootDirectory: folder.as_raw_handle(),
        ObjectName: &raw const object_name,
        Attributes: OBJ_CASE_INSENSITIVE,
        SecurityDescriptor: std::ptr::null(),
        SecurityQualityOfService: std::ptr::null(),
    };
    let mut handle = std::ptr::null_mut();
    let mut status_block = IO_STATUS_BLOCK::default();
    // SAFETY: every pointer names a live value of the type the call reads or fills: the out
    // handle, the attributes whose name points into `units` (alive for the call, `length` bytes
    // long) and whose root is the open folder handle, and the status block. No allocation size
    // and no extended attributes are passed.
    let status = unsafe {
        NtCreateFile(
            &raw mut handle,
            how.access | SYNCHRONIZE,
            &raw const attributes,
            &raw mut status_block,
            std::ptr::null(),
            FILE_ATTRIBUTE_NORMAL,
            how.share,
            how.disposition,
            how.options | FILE_SYNCHRONOUS_IO_NONALERT | FILE_OPEN_REPARSE_POINT,
            std::ptr::null(),
            0,
        )
    };
    if status < 0 {
        return Err(status_error(status));
    }
    // SAFETY: `NtCreateFile` succeeded, so `handle` is an open, synchronous handle that nothing
    // else owns.
    Ok(File::from(unsafe { OwnedHandle::from_raw_handle(handle) }))
}

/// Whether a rename may replace what already holds the name.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Replace {
    Yes,
    /// A name already taken is refused with `AlreadyExists`, atomically.
    Never,
}

/// Gives `file` the name `name` in `folder`. POSIX semantics first (`FileRenameInformationEx`),
/// so a reader holding the note open does not fail a replacing save: the name moves to the new
/// file and the reader keeps the old one. Any failure of that class falls back to the classic one
/// (FAT, exFAT, WinFsp or Dokan mounts and VM shared folders answer the newer class with statuses
/// of their own): both rename the same handle within the same folder handle, and a failed rename
/// leaves the disk as it was.
fn rename_within(file: &File, folder: &File, name: &OsStr, replace: Replace) -> io::Result<()> {
    let units = name_units(name)?;
    let replacing = if replace == Replace::Yes {
        FILE_RENAME_REPLACE_IF_EXISTS
    } else {
        0
    };
    set_rename(
        file,
        folder,
        &units,
        FileRenameInformationEx,
        replacing | FILE_RENAME_POSIX_SEMANTICS,
    )
    .or_else(|_| {
        // `ReplaceIfExists`, the first byte of the classic class's union, is the low byte of the
        // flags word on this little-endian target.
        set_rename(file, folder, &units, FileRenameInformation, replacing)
    })
    .map_err(status_error)
}

/// One `NtSetInformationFile` rename of `file` to `units` relative to `folder`, with `flags` in
/// the structure's union; the failing `NTSTATUS` as the error.
fn set_rename(
    file: &File,
    folder: &File,
    units: &[u16],
    class: FILE_INFORMATION_CLASS,
    flags: u32,
) -> Result<(), i32> {
    let name_bytes = units.len() * 2;
    let header = std::mem::offset_of!(FILE_RENAME_INFORMATION, FileName);
    let size = (header + name_bytes).max(std::mem::size_of::<FILE_RENAME_INFORMATION>());
    let (Ok(length), Ok(name_length)) = (u32::try_from(size), u32::try_from(name_bytes)) else {
        return Err(STATUS_INVALID_PARAMETER);
    };
    let mut buffer = vec![0u64; size.div_ceil(8)];
    let info = buffer.as_mut_ptr().cast::<FILE_RENAME_INFORMATION>();
    // SAFETY: `buffer` is zeroed, aligned for the structure (whose fields align to at most 8) and
    // `size` bytes or more, so every field written lies inside it, as do the name's units from
    // `FileName`, at `header`, on: the pointer comes from the whole buffer's, not from the
    // one-unit array the structure declares.
    unsafe {
        (&raw mut (*info).Anonymous.Flags).write(flags);
        (&raw mut (*info).RootDirectory).write(folder.as_raw_handle());
        (&raw mut (*info).FileNameLength).write(name_length);
        (&raw mut (*info).FileName)
            .cast::<u16>()
            .copy_from_nonoverlapping(units.as_ptr(), units.len());
    }
    let mut status_block = IO_STATUS_BLOCK::default();
    // SAFETY: the file handle is open with `DELETE`, the buffer holds one rename structure of
    // `length` bytes, the same layout for both rename classes, and the status block is live for
    // the call.
    let status = unsafe {
        NtSetInformationFile(
            file.as_raw_handle(),
            &raw mut status_block,
            buffer.as_ptr().cast(),
            length,
            class,
        )
    };
    if status >= 0 { Ok(()) } else { Err(status) }
}

/// Marks `file` to be deleted when its handle closes, by the handle, whatever its name now leads to.
fn delete_on_close(file: &File) -> io::Result<()> {
    let disposition = FILE_DISPOSITION_INFO { DeleteFile: 1 };
    let size = u32::try_from(std::mem::size_of::<FILE_DISPOSITION_INFO>()).unwrap_or(u32::MAX);
    // SAFETY: the handle is open with `DELETE`, and `disposition` is one structure of `size`
    // bytes for the class named.
    let set = unsafe {
        SetFileInformationByHandle(
            file.as_raw_handle(),
            FileDispositionInfo,
            (&raw const disposition).cast(),
            size,
        )
    };
    if set == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use super::*;

    fn names_in(folder: &Path) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(folder)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn a_held_folder_replaces_the_file_and_leaves_no_temporary() {
        let temp = tempfile::tempdir().unwrap();
        let folder = crate::real_path(temp.path()).unwrap();
        std::fs::write(folder.join("note.md"), "old").unwrap();

        let held = HeldFolder::open(&folder).unwrap();
        held.write_file_with(
            OsStr::new("note.md"),
            |file| file.write_all(b"new"),
            || Ok(()),
        )
        .unwrap();

        assert_eq!(
            std::fs::read_to_string(folder.join("note.md")).unwrap(),
            "new"
        );
        assert_eq!(names_in(&folder), ["note.md"]);
    }

    #[test]
    fn a_refusal_before_the_rename_leaves_the_file_and_no_temporary() {
        let temp = tempfile::tempdir().unwrap();
        let folder = crate::real_path(temp.path()).unwrap();
        std::fs::write(folder.join("note.md"), "old").unwrap();

        let held = HeldFolder::open(&folder).unwrap();
        let refused = held.write_file_with(
            OsStr::new("note.md"),
            |file| file.write_all(b"new"),
            || Err(io::Error::other("changed on disk")),
        );

        assert!(refused.is_err());
        assert_eq!(
            std::fs::read_to_string(folder.join("note.md")).unwrap(),
            "old"
        );
        assert_eq!(names_in(&folder), ["note.md"]);
    }

    fn junction(at: &Path, to: &Path) {
        let made = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(at)
            .arg(to)
            .output()
            .unwrap();
        assert!(made.status.success(), "{made:?}");
    }

    /// `folder` spelled as the app hands it over, `std::fs::canonicalize`'s `\\?\` form, held
    /// and written into.
    fn writes_into(folder: &Path) {
        let checked = std::fs::canonicalize(literal_path(folder)).unwrap();
        let held =
            HeldFolder::open(&checked).unwrap_or_else(|error| panic!("{checked:?}: {error}"));
        held.write_file_with(
            OsStr::new("note.md"),
            |file| file.write_all(b"new"),
            || Ok(()),
        )
        .unwrap();
        assert_eq!(
            std::fs::read(literal_path(&folder.join("note.md"))).unwrap(),
            b"new"
        );
    }

    /// `dunce` keeps `\\?\` on a long path and on a part named like a device or ending in a
    /// dot; the check compares both sides unprefixed, so such a folder is still the one checked.
    #[test]
    fn a_long_path_and_a_device_named_folder_are_held() {
        let temp = tempfile::tempdir().unwrap();
        let mut long = temp.path().to_path_buf();
        for _ in 0..3 {
            long.push("a".repeat(100));
        }
        std::fs::create_dir_all(&long).unwrap();
        assert!(long.as_os_str().len() > 260);
        writes_into(&long);
        for odd in ["aux", "notes."] {
            let folder = temp.path().join(odd);
            std::fs::create_dir(literal_path(&folder)).unwrap();
            writes_into(&folder);
        }
    }

    /// A vault on a share, reached here through the loopback administrative share.
    #[test]
    fn a_folder_on_a_unc_share_is_held() {
        let temp = tempfile::tempdir().unwrap();
        let local = crate::real_path(temp.path()).unwrap();
        let text = local.to_string_lossy();
        let (drive, rest) = text.split_once(":\\").expect("a drive-letter path");
        let shared = PathBuf::from(format!("\\\\localhost\\{drive}$\\{rest}"));
        assert!(
            shared.is_dir(),
            "the loopback share {shared:?} is not reachable"
        );
        writes_into(&shared);
    }

    /// A drive letter mapped onto a folder (`subst`): both sides resolve to the folder it names.
    #[test]
    fn a_folder_on_a_mapped_drive_is_held() {
        struct Unmapped(String);
        impl Drop for Unmapped {
            fn drop(&mut self) {
                let _ = std::process::Command::new("subst")
                    .args([self.0.as_str(), "/D"])
                    .output();
            }
        }
        let temp = tempfile::tempdir().unwrap();
        let letter = ('M'..='Z')
            .rev()
            .map(|letter| format!("{letter}:"))
            .find(|drive| !Path::new(&format!("{drive}\\")).exists())
            .expect("a free drive letter");
        let mapped = std::process::Command::new("subst")
            .arg(&letter)
            .arg(temp.path())
            .output()
            .unwrap();
        assert!(mapped.status.success(), "{mapped:?}");
        let _unmapped = Unmapped(letter.clone());
        writes_into(&PathBuf::from(format!("{letter}\\")));
        assert!(temp.path().join("note.md").exists());
    }

    /// A junction planted at the temporary's name, leading to a folder that does not exist yet,
    /// is a name already taken: the create is refused and nothing appears where it leads.
    #[test]
    fn a_link_at_the_temporary_name_is_refused_never_followed() {
        let temp = tempfile::tempdir().unwrap();
        let base = crate::real_path(temp.path()).unwrap();
        let folder = base.join("notes");
        std::fs::create_dir(&folder).unwrap();
        let elsewhere = base.join("elsewhere");
        junction(&folder.join("planted"), &elsewhere);

        let held = HeldFolder::open(&folder).unwrap();
        let refused = create_new_in(&held.handle, OsStr::new("planted"));

        assert_eq!(
            refused.map(|_| ()).map_err(|error| error.kind()),
            Err(io::ErrorKind::AlreadyExists)
        );
        assert!(!elsewhere.exists(), "the create followed the planted link");
    }

    /// Folders are made relative to the held one: a junction at a missing folder's name is
    /// refused, and no folder appears where it leads.
    #[test]
    fn a_child_folder_is_made_by_handle_and_a_junction_there_is_refused() {
        let temp = tempfile::tempdir().unwrap();
        let base = crate::real_path(temp.path()).unwrap();
        let held = HeldFolder::open(&base).unwrap();
        let made = held.open_or_create_child(OsStr::new("new")).unwrap();
        made.open_or_create_child(OsStr::new("deeper")).unwrap();
        assert!(base.join("new").join("deeper").is_dir());

        let elsewhere = base.join("elsewhere");
        std::fs::create_dir(&elsewhere).unwrap();
        junction(&base.join("linked"), &elsewhere);
        let refused = held
            .open_or_create_child(OsStr::new("linked"))
            .and_then(|linked| linked.open_or_create_child(OsStr::new("planted")));

        assert!(
            matches!(refused, Err(HeldFolderError::Elsewhere { .. })),
            "{:?}",
            refused.err()
        );
        assert!(names_in(&elsewhere).is_empty());
    }

    /// A create-only write never replaces: a name taken before it, by a file or by a link, is
    /// left as it was, and no temporary stays behind.
    #[test]
    fn a_create_only_write_leaves_a_taken_name_as_it_was() {
        let temp = tempfile::tempdir().unwrap();
        let folder = crate::real_path(temp.path()).unwrap();
        let held = HeldFolder::open(&folder).unwrap();
        let write = |text: &'static [u8]| {
            held.create_file_with(OsStr::new("note.md"), |file| file.write_all(text))
                .unwrap()
        };

        assert_eq!(write(b"first"), Created::New);
        assert_eq!(write(b"second"), Created::Taken);

        assert_eq!(
            std::fs::read_to_string(folder.join("note.md")).unwrap(),
            "first"
        );
        assert_eq!(names_in(&folder), ["note.md"]);
    }

    /// The contents are written once and take the first free name; with none free, or a write that
    /// fails, nothing is left behind and every name keeps what it held.
    #[test]
    fn the_first_free_name_takes_the_contents_and_a_failed_write_leaves_nothing() {
        let temp = tempfile::tempdir().unwrap();
        let folder = crate::real_path(temp.path()).unwrap();
        std::fs::write(folder.join("a.md"), "kept").unwrap();
        let held = HeldFolder::open(&folder).unwrap();
        let names = |names: &[&str]| names.iter().map(OsString::from).collect::<Vec<_>>();
        let new = |file: &mut File| file.write_all(b"new");

        let placed = held.create_first_free_with(names(&["a.md", "b.md"]).into_iter(), new);
        assert_eq!(placed.unwrap(), Some(OsString::from("b.md")));
        let none = held.create_first_free_with(names(&["a.md", "b.md"]).into_iter(), new);
        assert_eq!(none.unwrap(), None);
        let failed = held.create_first_free_with(names(&["c.md"]).into_iter(), |file| {
            file.write_all(b"part")?;
            Err(io::Error::other("the source was pulled out"))
        });
        assert!(failed.is_err());

        let read = |name: &str| std::fs::read_to_string(folder.join(name)).unwrap();
        assert_eq!((read("a.md"), read("b.md")), ("kept".into(), "new".into()));
        assert_eq!(names_in(&folder), ["a.md", "b.md"]);
    }

    /// A reader holding the note open, as the app's own index does, does not fail the save: the
    /// name moves to the new file and the reader keeps reading the old one.
    #[test]
    fn a_reader_holding_the_note_open_does_not_fail_the_save() {
        use std::io::Read;
        let temp = tempfile::tempdir().unwrap();
        let folder = crate::real_path(temp.path()).unwrap();
        std::fs::write(folder.join("note.md"), "old").unwrap();
        let mut reader = File::open(folder.join("note.md")).unwrap();

        let held = HeldFolder::open(&folder).unwrap();
        held.write_file_with(
            OsStr::new("note.md"),
            |file| file.write_all(b"new"),
            || Ok(()),
        )
        .unwrap();

        let mut read = String::new();
        reader.read_to_string(&mut read).unwrap();
        assert_eq!(read, "old");
        assert_eq!(
            std::fs::read_to_string(folder.join("note.md")).unwrap(),
            "new"
        );
    }

    #[test]
    fn a_junction_at_the_checked_path_is_refused_before_anything_is_written() {
        let temp = tempfile::tempdir().unwrap();
        let base = crate::real_path(temp.path()).unwrap();
        let outside = base.join("outside");
        std::fs::create_dir(&outside).unwrap();
        let checked = base.join("notes");
        junction(&checked, &outside);

        let refused = HeldFolder::open(&checked).err();

        assert!(
            matches!(refused, Some(HeldFolderError::Elsewhere { .. })),
            "{refused:?}"
        );
        assert!(names_in(&outside).is_empty());
    }
}
