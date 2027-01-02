//! A folder read on Windows one name at a time, so that no link in it or above it is ever followed.
//!
//! Each name is opened below the handle of the folder before it, and a link, a junction or any other
//! special file is opened as itself and refused by what its handle says, before a byte is read. Asking
//! Windows for the real path of a name instead would follow the link, and one that leads to another
//! computer signs the person in there. The handle then tells where the file really is, so a short name
//! (`GIT~1`) is judged by the rules of the long one.
//!
//! Every handle lets others rename and delete what it is open on: a reader must not hold a repository
//! that somebody works in. Windows still renames no folder while something below it is open, so a rename
//! that meets the moment of one read is refused, as beside any other reader.
//!
//! Unix gets the same from [`crate::directory_handles`].

use std::ffi::{OsStr, OsString};
use std::fs::File;
use std::io;
use std::mem::offset_of;
use std::ops::ControlFlow;
use std::os::windows::ffi::OsStringExt;
use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::os::windows::io::AsRawHandle;
use std::path::{Component, Path, PathBuf, Prefix};

use windows_sys::Wdk::Storage::FileSystem::{FILE_OPEN, FILE_OPEN_NO_RECALL};
use windows_sys::Win32::Foundation::{
    ERROR_DIRECTORY, ERROR_FILE_NOT_FOUND, ERROR_INVALID_NAME, ERROR_NO_MORE_FILES,
    ERROR_PATH_NOT_FOUND, ERROR_REPARSE_POINT_ENCOUNTERED,
};
use windows_sys::Win32::Storage::FileSystem::{
    FILE_ACCESS_RIGHTS, FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_REPARSE_POINT,
    FILE_ATTRIBUTE_TAG_INFO, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
    FILE_FULL_DIR_INFO, FILE_GENERIC_READ, FILE_LIST_DIRECTORY, FILE_READ_ATTRIBUTES,
    FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE, FileAttributeTagInfo,
    FileFullDirectoryInfo, FileFullDirectoryRestartInfo, GetFileInformationByHandleEx,
    MAXIMUM_REPARSE_DATA_BUFFER_SIZE, SYNCHRONIZE,
};
use windows_sys::Win32::System::IO::DeviceIoControl;
use windows_sys::Win32::System::Ioctl::FSCTL_GET_REPARSE_POINT;
use windows_sys::Win32::System::SystemServices::IO_REPARSE_TAG_MOUNT_POINT;

use crate::cloud_only::says_only_in_the_cloud;
use crate::literal_path::{plain_path, verbatim_path};
use crate::plain_file::path_of;
use crate::relative_open::{Relative, open_relative, open_through, open_through_share};

/// A tag with this bit names another file: a symbolic link, a junction, a link of WSL (Microsoft,
/// "Reparse Point Tags", `IsReparseTagNameSurrogate`).
const NAME_SURROGATE_BIT: u32 = 0x2000_0000;
/// `IO_REPARSE_TAG_CLOUD` to `IO_REPARSE_TAG_CLOUD_F`, which differ in these bits alone, and the older
/// tag of OneDrive.
const CLOUD_TAG: u32 = 0x9000_001A;
const CLOUD_TAG_VARIANT: u32 = 0x0000_F000;
const ONEDRIVE_TAG: u32 = 0x8000_0021;

/// What a name in an open folder is, as its own entry says.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NameKind {
    File,
    Folder,
    /// It leads elsewhere, in this folder or out of it.
    Link,
    /// A cloud client keeps it and its bytes are not on this disk, so that reading it would download it.
    Cloud,
    /// A folder whose names are not on this disk, so that listing it would download them.
    CloudFolder,
    /// A special file of another kind, such as a pipe of WSL.
    Other,
}

/// Why a name was not opened.
#[derive(Debug, thiserror::Error)]
pub enum WalkRefusal {
    /// Nothing is there, or no file can have the name.
    #[error("nothing is there")]
    Missing,
    /// A name on the way to it is a file.
    #[error("a file is on the way")]
    NotAFolder,
    /// A link stands at the name or on the way to it. Where it leads was not asked.
    #[error("a link is on the way")]
    Link,
    /// The file, or a folder on the way to it, is only in the cloud.
    #[error("it is only in the cloud")]
    Cloud,
    /// The folder is no longer where it was when it was opened, or the file no longer in it.
    #[error("it moved while it was opened")]
    Moved,
    #[error(transparent)]
    Io(#[from] io::Error),
}

/// What an opened name may be used for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WalkedFor {
    /// A file's bytes, or the names in a folder.
    Reading,
    /// Only whether it is there, and as what.
    Asking,
}

/// A folder open for reads below it, at the real path it was named by.
#[derive(Debug)]
pub struct WalkedFolder {
    handle: File,
    /// Where the handle led when it was opened, without the `\\?\` prefix.
    real: PathBuf,
}

/// A file or a folder opened below a [`WalkedFolder`].
#[derive(Debug)]
pub struct Walked {
    handle: File,
    relative: PathBuf,
    is_folder: bool,
}

impl WalkedFolder {
    /// Opens `folder`, a real path in either spelling, from its drive or its share on. A link on the way
    /// is refused, and so is a handle that leads to another path than the one named.
    pub fn open(folder: &Path) -> Result<Self, WalkRefusal> {
        let asked = plain_path(folder);
        let handle = open_from_the_drive(&asked)?;
        let real = plain_path(&path_of(&handle)?).into_owned();
        if real != asked {
            return Err(WalkRefusal::Moved);
        }
        Ok(Self { handle, real })
    }

    /// Where the folder is, as `verbatim::canonicalize` spells it.
    pub fn real_path(&self) -> PathBuf {
        verbatim_path(&self.real).into_owned()
    }

    /// What is at `relative`, `""` being the folder itself.
    pub fn at(&self, relative: &Path, used: WalkedFor) -> Result<Walked, WalkRefusal> {
        self.at_pausing(relative, used, &|_| {})
    }

    /// [`Self::at`], with `before_open` told each name before it is opened; a test swaps a folder there.
    fn at_pausing(
        &self,
        relative: &Path,
        used: WalkedFor,
        before_open: &dyn Fn(&OsStr),
    ) -> Result<Walked, WalkRefusal> {
        let mut names = Vec::new();
        for part in relative.components() {
            match part {
                Component::Normal(name) => names.push(name),
                Component::CurDir => {}
                _ => return Err(WalkRefusal::Missing),
            }
        }
        let Some((last, folders)) = names.split_last() else {
            return Ok(Walked {
                handle: self.handle.try_clone()?,
                relative: PathBuf::new(),
                is_folder: true,
            });
        };
        let mut above = None;
        for name in folders {
            before_open(name);
            let folder = open_folder(above.as_ref().unwrap_or(&self.handle), name)?;
            above = Some(folder);
        }
        before_open(last);
        let access = match used {
            WalkedFor::Reading => FILE_GENERIC_READ,
            WalkedFor::Asking => FILE_READ_ATTRIBUTES,
        };
        let handle = open_name(above.as_ref().unwrap_or(&self.handle), last, access)?;
        let is_folder = refuse_special(kind_of(&handle)?)? == NameKind::Folder;
        let relative = self.place_of(&handle)?;
        Ok(Walked {
            handle,
            relative,
            is_folder,
        })
    }

    /// Where `handle` is below the folder, as the disk spells it. The folder may have been renamed since
    /// it was opened, so where the two do not fit both are asked anew.
    fn place_of(&self, handle: &File) -> Result<PathBuf, WalkRefusal> {
        let below = |folder: &Path| -> io::Result<Option<PathBuf>> {
            let found = path_of(handle)?;
            let found = plain_path(&found);
            Ok(found.strip_prefix(folder).ok().map(Path::to_path_buf))
        };
        if let Some(place) = below(&self.real)? {
            return Ok(place);
        }
        let now = path_of(&self.handle)?;
        below(&plain_path(&now))?.ok_or(WalkRefusal::Moved)
    }
}

impl Walked {
    /// Its path below the folder with every name as the disk spells it, a short name as the long one.
    pub fn relative(&self) -> &Path {
        &self.relative
    }

    pub fn is_folder(&self) -> bool {
        self.is_folder
    }

    /// The open file, or the open folder. Every one it gives out reads on from the same place.
    pub fn file(&self) -> io::Result<File> {
        self.handle.try_clone()
    }

    /// Calls `take` with each name in the folder and what it is, in no order, until it answers
    /// [`ControlFlow::Break`].
    pub fn each_name<B>(
        &self,
        mut take: impl FnMut(&OsStr, NameKind) -> ControlFlow<B>,
    ) -> Result<Option<B>, WalkRefusal> {
        for_each_entry(&self.handle, |name, attributes| {
            let kind = if attributes & FILE_ATTRIBUTE_REPARSE_POINT == 0 {
                kind_by(attributes, 0)
            } else {
                // The entry does not say which special file it is, so the few there are get asked. One of the
                // marks of the cloud stands in listings alone (`FILE_ATTRIBUTE_RECALL_ON_OPEN`).
                let asked = open_name(&self.handle, name, FILE_READ_ATTRIBUTES)
                    .and_then(|special| Ok(kind_of(&special)?));
                match asked {
                    Ok(NameKind::File) if says_only_in_the_cloud(attributes) => NameKind::Cloud,
                    Ok(NameKind::Folder) if says_only_in_the_cloud(attributes) => {
                        NameKind::CloudFolder
                    }
                    Ok(kind) => kind,
                    Err(_) => NameKind::Other,
                }
            };
            take(name, kind)
        })
    }
}

/// The folder at `path`, a plain absolute one, opened name by name from the root of its drive or share.
fn open_from_the_drive(path: &Path) -> Result<File, WalkRefusal> {
    let mut parts = path.components();
    let Some(Component::Prefix(prefix)) = parts.next() else {
        return Err(WalkRefusal::Missing);
    };
    if !matches!(prefix.kind(), Prefix::Disk(_) | Prefix::UNC(_, _))
        || parts.next() != Some(Component::RootDir)
    {
        return Err(WalkRefusal::Missing);
    }
    let mut at = PathBuf::from(prefix.as_os_str());
    at.push("\\");
    let names = parts
        .map(|part| match part {
            Component::Normal(name) => Ok(name),
            _ => Err(WalkRefusal::Missing),
        })
        .collect::<Result<Vec<_>, _>>()?;
    let mut top = open_as_itself(&verbatim_path(&at)).map_err(refused_by);
    let mut left = names.as_slice();
    if let (true, Prefix::UNC(host, share)) = (is_closed(&top), prefix.kind()) {
        let (opened, after) = open_next(left, |names, how| {
            open_through_share(host, share, names, how)
        })?;
        top = pass_folder(opened);
        left = after;
    }
    let mut folder = top?;
    while !left.is_empty() {
        let (opened, after) = open_next(left, |names, how| match names {
            [name] => open_relative(&folder, name, how),
            _ => open_through(&folder, names, how),
        })?;
        folder = pass_folder(opened)?;
        left = after;
    }
    Ok(folder)
}

/// A person may enter a folder and not open the one above it, as on a share of a company.
fn is_closed(opened: &Result<File, WalkRefusal>) -> bool {
    matches!(opened, Err(WalkRefusal::Io(error)) if error.kind() == io::ErrorKind::PermissionDenied)
}

/// The nearest of `names` that opens, past those that are closed, and the names after it.
fn open_next<'a, 'n>(
    names: &'a [&'n OsStr],
    open: impl Fn(&[&'n OsStr], Relative) -> io::Result<File>,
) -> Result<(File, &'a [&'n OsStr]), WalkRefusal> {
    for count in 1..=names.len() {
        let (nearest, after) = names.split_at(count);
        let access = if after.is_empty() {
            FILE_READ_ATTRIBUTES | FILE_LIST_DIRECTORY
        } else {
            FILE_READ_ATTRIBUTES
        };
        let opened = open(nearest, reading(access)).map_err(refused_by);
        if after.is_empty() || !is_closed(&opened) {
            return Ok((opened?, after));
        }
    }
    Err(WalkRefusal::Missing)
}

/// What was opened, as the way on: a folder, or the disk a junction shows in its place.
fn pass_folder(opened: File) -> Result<File, WalkRefusal> {
    match refuse_special(kind_of(&opened)?) {
        Ok(NameKind::Folder) => Ok(opened),
        Ok(_) => Err(WalkRefusal::NotAFolder),
        Err(WalkRefusal::Link) => {
            let disk = mounted_disk(&opened).ok_or(WalkRefusal::Link)?;
            open_disk(&disk).map_err(refused_by)
        }
        Err(refusal) => Err(refusal),
    }
}

/// The disk of this computer that the open junction shows, by its own name. A disk without a letter is
/// reached that way alone, and the real path of its folders goes through the junction. The disk is opened by
/// that name and not through the junction, which could lead elsewhere by then.
fn mounted_disk(junction: &File) -> Option<PathBuf> {
    let target = junction_target(junction)?;
    let named = target.strip_prefix(r"\??\")?;
    let guid = named.strip_suffix('\\').unwrap_or(named);
    let is_a_disk = guid.to_ascii_lowercase().starts_with("volume{") && !guid.contains('\\');
    // Without the last `\` the name is the device the disk is on.
    is_a_disk.then(|| PathBuf::from(format!(r"\\?\{guid}\")))
}

/// Where a junction leads, as the system writes it (`\??\…`), read from its own handle: Microsoft,
/// "`REPARSE_DATA_BUFFER`", whose mount point part holds the offset and the length of the name in bytes, two
/// more numbers, and the names.
fn junction_target(junction: &File) -> Option<String> {
    const NAMES_AT: usize = 16;
    let mut data = vec![0u8; MAXIMUM_REPARSE_DATA_BUFFER_SIZE as usize];
    let mut filled = 0;
    // SAFETY: the handle is open for the call, which waits, and the buffer is as long as said.
    let told = unsafe {
        DeviceIoControl(
            junction.as_raw_handle(),
            FSCTL_GET_REPARSE_POINT,
            std::ptr::null(),
            0,
            data.as_mut_ptr().cast(),
            MAXIMUM_REPARSE_DATA_BUFFER_SIZE,
            &raw mut filled,
            std::ptr::null_mut(),
        )
    };
    if told == 0 {
        return None;
    }
    let data = data.get(..filled as usize)?;
    let number = |at: usize| Some(u16::from_le_bytes(data.get(at..at + 2)?.try_into().ok()?));
    let tag = u32::from_le_bytes(data.get(..4)?.try_into().ok()?);
    if tag != IO_REPARSE_TAG_MOUNT_POINT {
        return None;
    }
    let from = NAMES_AT + usize::from(number(8)?);
    let name = data.get(from..from + usize::from(number(10)?))?;
    let units: Vec<u16> = name
        .as_chunks::<2>()
        .0
        .iter()
        .map(|pair| u16::from_le_bytes(*pair))
        .collect();
    String::from_utf16(&units).ok()
}

fn open_disk(named: &Path) -> io::Result<File> {
    std::fs::OpenOptions::new()
        .access_mode(FILE_READ_ATTRIBUTES | FILE_LIST_DIRECTORY | SYNCHRONIZE)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(named)
}

fn open_as_itself(path: &Path) -> io::Result<File> {
    std::fs::OpenOptions::new()
        .access_mode(FILE_READ_ATTRIBUTES | SYNCHRONIZE)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
}

/// The folder `name` in `folder`; a file there is no way to anything.
fn open_folder(folder: &File, name: &OsStr) -> Result<File, WalkRefusal> {
    let next = open_name(folder, name, FILE_READ_ATTRIBUTES)?;
    match refuse_special(kind_of(&next)?)? {
        NameKind::Folder => Ok(next),
        _ => Err(WalkRefusal::NotAFolder),
    }
}

fn open_name(folder: &File, name: &OsStr, access: FILE_ACCESS_RIGHTS) -> Result<File, WalkRefusal> {
    open_relative(folder, name, reading(access)).map_err(refused_by)
}

/// Opens what is there, holding nobody off it.
fn reading(access: FILE_ACCESS_RIGHTS) -> Relative {
    Relative {
        access,
        share: FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
        disposition: FILE_OPEN,
        // Whoever keeps files elsewhere is not to fetch one because a reader looked.
        options: FILE_OPEN_NO_RECALL,
    }
}

fn refused_by(error: io::Error) -> WalkRefusal {
    let nothing_there = [
        ERROR_FILE_NOT_FOUND,
        ERROR_PATH_NOT_FOUND,
        ERROR_INVALID_NAME,
        ERROR_DIRECTORY,
    ];
    let code = error
        .raw_os_error()
        .and_then(|code| u32::try_from(code).ok());
    let is_missing = code.is_some_and(|code| nothing_there.contains(&code));
    if is_missing || error.kind() == io::ErrorKind::InvalidInput {
        WalkRefusal::Missing
    } else if code == Some(ERROR_REPARSE_POINT_ENCOUNTERED) {
        WalkRefusal::Link
    } else {
        WalkRefusal::Io(error)
    }
}

/// A file or a folder passes, and everything else is refused.
fn refuse_special(kind: NameKind) -> Result<NameKind, WalkRefusal> {
    match kind {
        NameKind::File | NameKind::Folder => Ok(kind),
        NameKind::Link => Err(WalkRefusal::Link),
        NameKind::Cloud | NameKind::CloudFolder => Err(WalkRefusal::Cloud),
        NameKind::Other => Err(WalkRefusal::Io(io::Error::other("a special file"))),
    }
}

/// A cloud client marks every file and folder it keeps, also one that lies whole on this disk. Such a mark
/// leads nowhere else, so the file is the one of its name, and the rest of the app reads it the same way.
fn kind_by(attributes: u32, tag: u32) -> NameKind {
    let is_special = attributes & FILE_ATTRIBUTE_REPARSE_POINT != 0;
    let is_kept_by_a_cloud = tag & !CLOUD_TAG_VARIANT == CLOUD_TAG || tag == ONEDRIVE_TAG;
    if is_special && tag & NAME_SURROGATE_BIT != 0 {
        NameKind::Link
    } else if is_special && !is_kept_by_a_cloud {
        NameKind::Other
    } else {
        let is_folder = attributes & FILE_ATTRIBUTE_DIRECTORY != 0;
        match (says_only_in_the_cloud(attributes), is_folder) {
            (true, false) => NameKind::Cloud,
            (true, true) => NameKind::CloudFolder,
            (false, false) => NameKind::File,
            (false, true) => NameKind::Folder,
        }
    }
}

fn kind_of(file: &File) -> io::Result<NameKind> {
    let mut facts = FILE_ATTRIBUTE_TAG_INFO::default();
    // SAFETY: the handle stays open for the call, and `facts` is the structure of the size passed that
    // this class fills.
    let told = unsafe {
        GetFileInformationByHandleEx(
            file.as_raw_handle(),
            FileAttributeTagInfo,
            (&raw mut facts).cast(),
            u32::try_from(std::mem::size_of::<FILE_ATTRIBUTE_TAG_INFO>()).unwrap_or(u32::MAX),
        )
    };
    if told != 0 {
        return Ok(kind_by(facts.FileAttributes, facts.ReparseTag));
    }
    // A disk that does not tell tags still tells whether the file is special, and then as which is not known.
    Ok(kind_by(file.metadata()?.file_attributes(), 0))
}

/// Calls `take` with each name in `folder` and its attributes until it breaks. A listing goes on where the
/// last one of the same handle stopped, so this one begins anew by name.
fn for_each_entry<B>(
    folder: &File,
    mut take: impl FnMut(&OsStr, u32) -> ControlFlow<B>,
) -> Result<Option<B>, WalkRefusal> {
    // 64 KiB, aligned for the structures in it.
    let mut buffer = vec![0u64; 8 * 1024];
    let size = u32::try_from(std::mem::size_of_val(buffer.as_slice())).unwrap_or(u32::MAX);
    let mut class = FileFullDirectoryRestartInfo;
    loop {
        // SAFETY: the handle is open with `FILE_LIST_DIRECTORY`, and the buffer is as long as said.
        let filled = unsafe {
            GetFileInformationByHandleEx(
                folder.as_raw_handle(),
                class,
                buffer.as_mut_ptr().cast(),
                size,
            )
        };
        if filled == 0 {
            let error = io::Error::last_os_error();
            // An empty folder of a disk without `.` and `..` has no first name to tell.
            let is_the_end = error
                .raw_os_error()
                .and_then(|code| u32::try_from(code).ok())
                .is_some_and(|code| code == ERROR_NO_MORE_FILES || code == ERROR_FILE_NOT_FOUND);
            return if is_the_end {
                Ok(None)
            } else {
                Err(error.into())
            };
        }
        class = FileFullDirectoryInfo;
        // SAFETY: the whole buffer was made with zeros, and nothing writes it while this borrow lives.
        let bytes =
            unsafe { std::slice::from_raw_parts(buffer.as_ptr().cast::<u8>(), size as usize) };
        let mut at = 0;
        loop {
            // A driver need not put an entry where its structure would be aligned, or tell the truth of it.
            let entry = entry_at(bytes, at).ok_or_else(|| {
                io::Error::new(io::ErrorKind::InvalidData, "a listing that is no list")
            })?;
            if entry.name != "."
                && entry.name != ".."
                && let ControlFlow::Break(why) = take(&entry.name, entry.attributes)
            {
                return Ok(Some(why));
            }
            if entry.next == 0 {
                break;
            }
            at += entry.next;
        }
    }
}

struct Entry {
    name: OsString,
    attributes: u32,
    /// How far on the next one begins; 0 in the last.
    next: usize,
}

/// The entry `at` bytes into a listing; `None` where it does not lie in it whole.
fn entry_at(listing: &[u8], at: usize) -> Option<Entry> {
    let entry = listing.get(at..)?;
    let number = |from: usize| {
        let bytes = entry.get(from..from + 4)?;
        Some(u32::from_ne_bytes(bytes.try_into().ok()?))
    };
    let length = number(offset_of!(FILE_FULL_DIR_INFO, FileNameLength))? as usize;
    let from = offset_of!(FILE_FULL_DIR_INFO, FileName);
    let units: Vec<u16> = entry
        .get(from..from.checked_add(length)?)?
        .as_chunks::<2>()
        .0
        .iter()
        .map(|pair| u16::from_ne_bytes(*pair))
        .collect();
    Some(Entry {
        name: OsString::from_wide(&units),
        attributes: number(offset_of!(FILE_FULL_DIR_INFO, FileAttributes))?,
        next: number(offset_of!(FILE_FULL_DIR_INFO, NextEntryOffset))? as usize,
    })
}

#[cfg(test)]
mod tests;
