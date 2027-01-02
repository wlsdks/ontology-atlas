//! One name opened below an open folder (`NtCreateFile` with the folder as `RootDirectory`), which Win32
//! has no call for. Whatever moves above the folder meanwhile, the name is looked for in it.

use std::ffi::OsStr;
use std::fs::File;
use std::io;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};

use windows_sys::Wdk::Foundation::OBJECT_ATTRIBUTES;
use windows_sys::Wdk::Storage::FileSystem::{
    FILE_OPEN_REPARSE_POINT, FILE_SYNCHRONOUS_IO_NONALERT, NTCREATEFILE_CREATE_DISPOSITION,
    NTCREATEFILE_CREATE_OPTIONS, NtCreateFile,
};
use windows_sys::Win32::Foundation::{
    OBJ_CASE_INSENSITIVE, OBJ_DONT_REPARSE, OBJECT_ATTRIBUTE_FLAGS, RtlNtStatusToDosError,
    UNICODE_STRING,
};
use windows_sys::Win32::Storage::FileSystem::{
    FILE_ACCESS_RIGHTS, FILE_ATTRIBUTE_NORMAL, FILE_SHARE_MODE, SYNCHRONIZE,
};
use windows_sys::Win32::System::IO::IO_STATUS_BLOCK;

/// The error a failing `NTSTATUS` stands for.
pub(crate) fn status_error(status: i32) -> io::Error {
    // SAFETY: a pure translation of a status value.
    let code = unsafe { RtlNtStatusToDosError(status) };
    io::Error::from_raw_os_error(i32::try_from(code).unwrap_or(i32::MAX))
}

/// The UTF-16 units of `name`, which holds no separator: a name inside the folder, never a path. A `:`
/// would open another stream of a file, and a NUL ends the name for whoever asks next.
pub(crate) fn name_units(name: &OsStr) -> io::Result<Vec<u16>> {
    let units: Vec<u16> = name.encode_wide().collect();
    let is_refused = |unit: &u16| [b'\\', b'/', b':', 0].map(u16::from).contains(unit);
    if units.is_empty() || units.iter().any(is_refused) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "an open folder is asked for a name, not a path",
        ));
    }
    Ok(units)
}

/// How [`open_relative`] opens a name.
#[derive(Clone, Copy)]
pub(crate) struct Relative {
    pub(crate) access: FILE_ACCESS_RIGHTS,
    pub(crate) share: FILE_SHARE_MODE,
    pub(crate) disposition: NTCREATEFILE_CREATE_DISPOSITION,
    pub(crate) options: NTCREATEFILE_CREATE_OPTIONS,
}

/// `NtCreateFile` of `name` relative to `folder`, synchronous, with a reparse point at the name
/// opened as itself (`FILE_OPEN_REPARSE_POINT`).
pub(crate) fn open_relative(folder: &File, name: &OsStr, how: Relative) -> io::Result<File> {
    open_units(Some(folder), &name_units(name)?, how, OBJ_CASE_INSENSITIVE)
}

/// The last of `names`, each in the folder before it and the first in `folder`, where the folders between
/// may be passed through and not opened. Windows itself refuses a link among them, with
/// `ERROR_REPARSE_POINT_ENCOUNTERED` (`OBJ_DONT_REPARSE`), and follows none; one at the end is opened as
/// itself or refused.
pub(crate) fn open_through(folder: &File, names: &[&OsStr], how: Relative) -> io::Result<File> {
    let path = path_units(names)?;
    let flags = OBJ_CASE_INSENSITIVE | OBJ_DONT_REPARSE;
    open_units(Some(folder), &path, how, flags)
}

/// [`open_through`] from the top of `share` on `host`, which may be passed through as well.
pub(crate) fn open_through_share(
    host: &OsStr,
    share: &OsStr,
    names: &[&OsStr],
    how: Relative,
) -> io::Result<File> {
    // `\\?\UNC` is a link of the system's own to this, which the flag would refuse.
    let mut path: Vec<u16> = r"\Device\Mup\".encode_utf16().collect();
    path.extend(path_units(&[&[host, share], names].concat())?);
    open_units(None, &path, how, OBJ_CASE_INSENSITIVE | OBJ_DONT_REPARSE)
}

fn path_units(names: &[&OsStr]) -> io::Result<Vec<u16>> {
    let units: Vec<Vec<u16>> = names
        .iter()
        .map(|name| name_units(name))
        .collect::<io::Result<_>>()?;
    Ok(units.join(&u16::from(b'\\')))
}

/// `units` are a name or a path in `folder`, or with none the whole path of an object.
fn open_units(
    folder: Option<&File>,
    units: &[u16],
    how: Relative,
    flags: OBJECT_ATTRIBUTE_FLAGS,
) -> io::Result<File> {
    let length = u16::try_from(units.len() * 2)
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "the name is too long"))?;
    let object_name = UNICODE_STRING {
        Length: length,
        MaximumLength: length,
        Buffer: units.as_ptr().cast_mut(),
    };
    let attributes = OBJECT_ATTRIBUTES {
        Length: u32::try_from(std::mem::size_of::<OBJECT_ATTRIBUTES>()).unwrap_or(u32::MAX),
        RootDirectory: folder.map_or(std::ptr::null_mut(), AsRawHandle::as_raw_handle),
        ObjectName: &raw const object_name,
        Attributes: flags,
        SecurityDescriptor: std::ptr::null(),
        SecurityQualityOfService: std::ptr::null(),
    };
    let mut handle = std::ptr::null_mut();
    let mut status_block = IO_STATUS_BLOCK::default();
    // SAFETY: every pointer names a live value of the type the call reads or fills: the out
    // handle, the attributes whose name points into `units` (alive for the call, `length` bytes
    // long) and whose root is the open folder handle or none, and the status block. No allocation size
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
