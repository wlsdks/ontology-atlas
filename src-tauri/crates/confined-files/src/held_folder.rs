//! A Windows write into a folder held open, so a junction swapped in after the folder was checked
//! cannot carry the write elsewhere. The folder is opened once by its path, and the open handle's
//! final path (`GetFinalPathNameByHandleW`) must be the real path the caller checked: a junction,
//! a link or another folder moved in before the open is refused there. Every later step names the
//! handle, never the path: the temporary is created relative to it (`NtCreateFile` with the folder
//! as `RootDirectory`), filled and flushed through its own handle, and renamed over the file
//! relative to the folder (`NtSetInformationFile`, `FileRenameInformation`). The folder is held
//! without `FILE_SHARE_DELETE`, so it cannot be renamed away while the write runs.
//!
//! Unix gets the same from `openat` and `renameat` on an `O_NOFOLLOW` folder descriptor.

use std::ffi::OsStr;
use std::fs::{File, OpenOptions};
use std::io;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::fs::OpenOptionsExt;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::path::{Path, PathBuf};

use windows_sys::Wdk::Foundation::OBJECT_ATTRIBUTES;
use windows_sys::Wdk::Storage::FileSystem::{
    FILE_CREATE, FILE_NON_DIRECTORY_FILE, FILE_RENAME_INFORMATION, FILE_SYNCHRONOUS_IO_NONALERT,
    FileRenameInformation, NtCreateFile, NtSetInformationFile,
};
use windows_sys::Win32::Foundation::{OBJ_CASE_INSENSITIVE, RtlNtStatusToDosError, UNICODE_STRING};
use windows_sys::Win32::Storage::FileSystem::{
    DELETE, FILE_ADD_FILE, FILE_ATTRIBUTE_NORMAL, FILE_DISPOSITION_INFO,
    FILE_FLAG_BACKUP_SEMANTICS, FILE_GENERIC_WRITE, FILE_READ_ATTRIBUTES, FILE_SHARE_READ,
    FILE_SHARE_WRITE, FILE_TRAVERSE, FileDispositionInfo, SYNCHRONIZE, SetFileInformationByHandle,
};
use windows_sys::Win32::System::IO::IO_STATUS_BLOCK;

use crate::fault_points::{Operation, flush, perform};
use crate::literal_path::{literal_path, plain_path};
use crate::temporary_name::next_atomic_temporary_name;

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
            .access_mode(FILE_TRAVERSE | FILE_ADD_FILE | FILE_READ_ATTRIBUTES | SYNCHRONIZE)
            .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS)
            .open(literal_path(folder))?;
        let found = crate::plain_file::path_of(&handle)?;
        if found.as_path() != plain_path(folder).as_ref() {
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

    /// Writes the whole of `name` in this folder as [`crate::write_file_durably_with`] writes a
    /// path: `fill` writes the contents into a private temporary, which is flushed; then
    /// `before_rename` runs, and the temporary takes the name. An error from either removes the
    /// temporary and leaves `name` as it was. Windows offers no folder flush, and its rename is
    /// already durable.
    pub fn write_file_with(
        &self,
        name: &OsStr,
        fill: impl FnOnce(&mut File) -> io::Result<()>,
        before_rename: impl FnOnce() -> io::Result<()>,
    ) -> io::Result<()> {
        let target = self.path.join(name);
        let (temporary, mut file) = self.create_temporary(&name.to_string_lossy())?;
        let written = (|| {
            fill(&mut file)?;
            flush(&temporary, || file.sync_all())?;
            before_rename()?;
            perform(Operation::Rename, &target, || {
                rename_within(&file, &self.handle, name)
            })
        })();
        if written.is_err() {
            let _ = perform(Operation::Remove, &temporary, || delete_on_close(&file));
        }
        written
    }

    fn create_temporary(&self, file_name: &str) -> io::Result<(PathBuf, File)> {
        let mut last = None;
        for _ in 0..64 {
            let candidate = next_atomic_temporary_name(file_name);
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

/// The error an `NTSTATUS` stands for, or `Ok` for a success.
fn status_result(status: i32) -> io::Result<()> {
    if status >= 0 {
        return Ok(());
    }
    // SAFETY: a pure translation of a status value.
    let code = unsafe { RtlNtStatusToDosError(status) };
    Err(io::Error::from_raw_os_error(
        i32::try_from(code).unwrap_or(i32::MAX),
    ))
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

/// Creates `name` in `folder` for writing, refused when anything holds the name already. Nobody
/// else may open it while it is written, and the handle may rename and delete it.
fn create_new_in(folder: &File, name: &OsStr) -> io::Result<File> {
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
            FILE_GENERIC_WRITE | DELETE,
            &raw const attributes,
            &raw mut status_block,
            std::ptr::null(),
            FILE_ATTRIBUTE_NORMAL,
            0,
            FILE_CREATE,
            FILE_NON_DIRECTORY_FILE | FILE_SYNCHRONOUS_IO_NONALERT,
            std::ptr::null(),
            0,
        )
    };
    status_result(status)?;
    // SAFETY: `NtCreateFile` succeeded, so `handle` is an open, synchronous file handle that
    // nothing else owns.
    Ok(File::from(unsafe { OwnedHandle::from_raw_handle(handle) }))
}

/// Gives `file` the name `name` in `folder`, replacing what holds it.
fn rename_within(file: &File, folder: &File, name: &OsStr) -> io::Result<()> {
    let units = name_units(name)?;
    let name_bytes = units.len() * 2;
    let header = std::mem::offset_of!(FILE_RENAME_INFORMATION, FileName);
    let size = (header + name_bytes).max(std::mem::size_of::<FILE_RENAME_INFORMATION>());
    let length = u32::try_from(size)
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "the name is too long"))?;
    let name_length = u32::try_from(name_bytes).unwrap_or(u32::MAX);
    let mut buffer = vec![0u64; size.div_ceil(8)];
    let info = buffer.as_mut_ptr().cast::<FILE_RENAME_INFORMATION>();
    // SAFETY: `buffer` is zeroed, aligned for the structure (whose fields align to at most 8) and
    // `size` bytes or more, so every field written lies inside it, as do the name's units from
    // `FileName`, at `header`, on: the pointer comes from the whole buffer's, not from the
    // one-unit array the structure declares.
    unsafe {
        (&raw mut (*info).Anonymous.ReplaceIfExists).write(1);
        (&raw mut (*info).RootDirectory).write(folder.as_raw_handle());
        (&raw mut (*info).FileNameLength).write(name_length);
        (&raw mut (*info).FileName)
            .cast::<u16>()
            .copy_from_nonoverlapping(units.as_ptr(), units.len());
    }
    let mut status_block = IO_STATUS_BLOCK::default();
    // SAFETY: the file handle is open with `DELETE`, the buffer holds one rename structure of
    // `length` bytes for the class named, and the status block is live for the call.
    let status = unsafe {
        NtSetInformationFile(
            file.as_raw_handle(),
            &raw mut status_block,
            buffer.as_ptr().cast(),
            length,
            FileRenameInformation,
        )
    };
    status_result(status)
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

    #[test]
    fn a_junction_at_the_checked_path_is_refused_before_anything_is_written() {
        let temp = tempfile::tempdir().unwrap();
        let base = crate::real_path(temp.path()).unwrap();
        let outside = base.join("outside");
        std::fs::create_dir(&outside).unwrap();
        let checked = base.join("notes");
        let made = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&checked)
            .arg(&outside)
            .output()
            .unwrap();
        assert!(made.status.success(), "{made:?}");

        let refused = HeldFolder::open(&checked).err();

        assert!(
            matches!(refused, Some(HeldFolderError::Elsewhere { .. })),
            "{refused:?}"
        );
        assert!(names_in(&outside).is_empty());
    }
}
