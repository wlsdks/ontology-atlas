//! The one way Atlas, outside the sandbox, reads, writes, walks or removes beneath a folder a fix's
//! command could write (class `sandbox-residue`). The command, or a job it left running, may have
//! left anything there and may still be swapping it, so no step names a path twice: each opens one
//! name from the handle the step before opened, refusing a link (`O_NOFOLLOW`), and uses what it
//! opened. Anything unexpected refuses (a link on the way, a folder it cannot read, a pipe, a file
//! with a second name, a tree deeper than Git's), and a refusal marks the fix untrusted.
//!
//! With one name per open, `O_NOFOLLOW` already means "no link anywhere": macOS's `O_NOFOLLOW_ANY`
//! or `O_RESOLVE_BENEATH` would add only the place's own ancestors, which no command writes, and
//! would refuse a repository under a linked folder. Removing a whole tree is left to
//! `std::fs::remove_dir_all`, which never follows a link either; it marks nothing.

use std::ffi::OsStr;
use std::path::{Component, Path, PathBuf};

use crate::end::UNTRUSTED_LINE;

/// Atlas's record, where no command writes, that the fix is no longer trusted, with why.
const UNTRUSTED_RECORD: &str = "untrusted";

/// A plain file read beneath a written folder: its bytes and permission bits.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlainFile {
    pub bytes: Vec<u8>,
    pub mode: u32,
}

/// A folder a fix's command could write, opened once; every name beneath it is reached from here.
pub struct WrittenFolder {
    folder: sys::Folder,
    temp_parent: PathBuf,
}

impl WrittenFolder {
    /// `folder` of the fix whose temporary folders sit in `temp_parent`; none when it is not there.
    pub fn open(folder: &Path, temp_parent: &Path) -> Result<Option<Self>, String> {
        match sys::Folder::open(folder) {
            Ok(opened) => Ok(Some(Self {
                folder: opened,
                temp_parent: temp_parent.to_path_buf(),
            })),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(err) => Err(refuse(temp_parent, &format!("{}: {err}", folder.display()))),
        }
    }

    /// The plain file at `relative`. None when nothing is there, when the last name is a link (a
    /// link a repository tracks is no plain file) or a folder, or when it is larger than `largest`.
    pub fn read(&self, relative: &str, largest: u64) -> Result<Option<PlainFile>, String> {
        let names = self.names(relative)?;
        self.folder
            .read(&names, largest)
            .map_err(|err| self.refused(relative, &err))
    }

    /// Writes `file` at `relative` as a new file, making the folders on the way; whatever had the
    /// name goes first, so nothing is written through it.
    pub fn write(&self, relative: &str, file: &PlainFile) -> Result<(), String> {
        let names = self.names(relative)?;
        self.folder
            .write(&names, file)
            .map_err(|err| self.refused(relative, &err))
    }

    /// Removes every link beneath this folder, the link itself and never what it leads to;
    /// answers how many went.
    pub fn remove_links(&self) -> Result<usize, String> {
        self.folder
            .remove_links()
            .map_err(|err| self.refused("the walk", &err))
    }

    /// `relative` as names, each a plain one: no root, no `..`.
    fn names<'a>(&self, relative: &'a str) -> Result<Vec<&'a OsStr>, String> {
        let names: Vec<&OsStr> = Path::new(relative)
            .components()
            .map(|part| match part {
                Component::Normal(name) => Some(name),
                _ => None,
            })
            .collect::<Option<_>>()
            .unwrap_or_default();
        if names.is_empty() {
            return Err(refuse(
                &self.temp_parent,
                &format!("{relative}: not a plain path"),
            ));
        }
        Ok(names)
    }

    fn refused(&self, what: &str, err: &std::io::Error) -> String {
        refuse(&self.temp_parent, &format!("{what}: {err}"))
    }
}

/// Marks the fix untrusted with `why`; the line Atlas says from then on.
fn refuse(temp_parent: &Path, why: &str) -> String {
    let _ = std::fs::create_dir_all(temp_parent);
    let _ = std::fs::write(temp_parent.join(UNTRUSTED_RECORD), why);
    UNTRUSTED_LINE.to_string()
}

/// Why the fix whose temporary folders sit in `temp_parent` is no longer trusted, if it is not.
pub fn untrusted(temp_parent: &Path) -> Option<String> {
    let record = temp_parent.join(UNTRUSTED_RECORD);
    std::fs::symlink_metadata(&record)
        .is_ok()
        .then(|| std::fs::read_to_string(&record).unwrap_or_default())
}

/// Removes `path` and everything beneath it without following a link.
pub fn remove_tree(path: &Path) -> std::io::Result<()> {
    std::fs::remove_dir_all(path)
}

#[cfg(unix)]
#[cfg(test)]
mod tests;

#[cfg(unix)]
mod sys {
    use std::ffi::OsStr;
    use std::io::{Error, Read as _, Write as _};
    use std::os::fd::OwnedFd;
    use std::path::Path;

    use rustix::fs::{AtFlags, Dir, FileType, Mode, OFlags, RawMode};
    use rustix::io::Errno;

    use super::PlainFile;

    /// Deeper than any of Git's own folders go (`logs/refs/heads/atlas/<fix>` is five).
    pub(super) const DEEPEST: usize = 16;

    const FOLDER: OFlags = OFlags::RDONLY
        .union(OFlags::DIRECTORY)
        .union(OFlags::NOFOLLOW)
        .union(OFlags::CLOEXEC);

    fn odd(what: &str) -> Error {
        Error::other(what.to_string())
    }

    pub(super) struct Folder(OwnedFd);

    impl Folder {
        pub(super) fn open(path: &Path) -> std::io::Result<Self> {
            Ok(Self(rustix::fs::open(path, FOLDER, Mode::empty())?))
        }

        /// The folder `parents` lead to, each opened from the one before; `make` makes a missing
        /// one. None when one is missing or is not a folder and `make` is off.
        fn walk(&self, parents: &[&OsStr], make: bool) -> std::io::Result<Option<OwnedFd>> {
            let mut here = self.0.try_clone()?;
            for name in parents {
                here = match rustix::fs::openat(&here, *name, FOLDER, Mode::empty()) {
                    Ok(next) => next,
                    Err(Errno::NOENT) if make => {
                        rustix::fs::mkdirat(&here, *name, Mode::from_raw_mode(0o755))?;
                        rustix::fs::openat(&here, *name, FOLDER, Mode::empty())?
                    }
                    Err(Errno::NOENT) if !make => return Ok(None),
                    // macOS answers a link met with `O_DIRECTORY` so too: only a file is no way.
                    Err(Errno::NOTDIR) if !make && !is_link(&here, name)? => return Ok(None),
                    Err(err) => return Err(err.into()),
                };
            }
            Ok(Some(here))
        }

        pub(super) fn read(
            &self,
            names: &[&OsStr],
            largest: u64,
        ) -> std::io::Result<Option<PlainFile>> {
            let Some((last, parents)) = names.split_last() else {
                return Ok(None);
            };
            let Some(here) = self.walk(parents, false)? else {
                return Ok(None);
            };
            let flags = OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC;
            let file = match rustix::fs::openat(&here, *last, flags, Mode::empty()) {
                Ok(file) => file,
                // `ELOOP`: the last name is a link.
                Err(Errno::NOENT | Errno::LOOP) => return Ok(None),
                Err(err) => return Err(err.into()),
            };
            let stat = rustix::fs::fstat(&file)?;
            match FileType::from_raw_mode(stat.st_mode) {
                FileType::Directory => return Ok(None),
                FileType::RegularFile => {}
                _ => return Err(odd("not a file or folder")),
            }
            if stat.st_nlink > 1 {
                return Err(odd("a file with a second name"));
            }
            let mut bytes = Vec::new();
            std::fs::File::from(file)
                .take(largest + 1)
                .read_to_end(&mut bytes)?;
            if bytes.len() as u64 > largest {
                return Ok(None);
            }
            let mode = u32::from(stat.st_mode) & 0o777;
            Ok(Some(PlainFile { bytes, mode }))
        }

        pub(super) fn write(&self, names: &[&OsStr], file: &PlainFile) -> std::io::Result<()> {
            let Some((last, parents)) = names.split_last() else {
                return Err(odd("no name"));
            };
            let here = self
                .walk(parents, true)?
                .ok_or_else(|| odd("not a folder"))?;
            match rustix::fs::unlinkat(&here, *last, AtFlags::empty()) {
                Ok(()) | Err(Errno::NOENT) => {}
                Err(err) => return Err(err.into()),
            }
            let mode = Mode::from_raw_mode((file.mode & 0o777) as RawMode);
            let flags =
                OFlags::WRONLY | OFlags::CREATE | OFlags::EXCL | OFlags::NOFOLLOW | OFlags::CLOEXEC;
            let made = rustix::fs::openat(&here, *last, flags, mode)?;
            rustix::fs::fchmod(&made, mode)?;
            std::fs::File::from(made).write_all(&file.bytes)
        }

        pub(super) fn remove_links(&self) -> std::io::Result<usize> {
            remove_links_in(self.0.try_clone()?, 0)
        }
    }

    fn is_link(folder: &OwnedFd, name: &OsStr) -> std::io::Result<bool> {
        let stat = rustix::fs::statat(folder, name, AtFlags::SYMLINK_NOFOLLOW)?;
        Ok(FileType::from_raw_mode(stat.st_mode) == FileType::Symlink)
    }

    /// Links go only once the folder is listed: what was listed as a folder is opened from this
    /// handle refusing a link, so one swapped in since refuses rather than leads out.
    fn remove_links_in(folder: OwnedFd, depth: usize) -> std::io::Result<usize> {
        if depth > DEEPEST {
            return Err(odd("deeper than Git's folders go"));
        }
        let mut listing = Dir::new(folder)?;
        let mut entries = Vec::new();
        for entry in &mut listing {
            let entry = entry?;
            let name = entry.file_name();
            if name != c"." && name != c".." {
                entries.push((name.to_owned(), entry.file_type()));
            }
        }
        let folder = listing.fd()?;
        let (mut links, mut folders) = (Vec::new(), Vec::new());
        for (name, kind) in entries {
            let kind = match kind {
                FileType::Unknown => FileType::from_raw_mode(
                    rustix::fs::statat(folder, &name, AtFlags::SYMLINK_NOFOLLOW)?.st_mode,
                ),
                kind => kind,
            };
            match kind {
                FileType::Symlink => links.push(name),
                FileType::Directory => folders.push(name),
                FileType::RegularFile => {}
                _ => return Err(odd("not a file or folder")),
            }
        }
        for link in &links {
            rustix::fs::unlinkat(folder, link.as_c_str(), AtFlags::empty())?;
        }
        let mut removed = links.len();
        for name in &folders {
            let inner = rustix::fs::openat(folder, name.as_c_str(), FOLDER, Mode::empty())?;
            removed += remove_links_in(inner, depth + 1)?;
        }
        Ok(removed)
    }
}

/// No fix command runs on this system (they run only on macOS), so nothing sandboxed writes here:
/// a path walk that refuses links keeps the same answers, and there is no residue to walk.
#[cfg(not(unix))]
mod sys {
    use std::ffi::OsStr;
    use std::io::Error;
    use std::path::{Path, PathBuf};

    use super::PlainFile;

    pub(super) struct Folder(PathBuf);

    impl Folder {
        pub(super) fn open(path: &Path) -> std::io::Result<Self> {
            let meta = std::fs::symlink_metadata(path)?;
            if !meta.is_dir() {
                return Err(Error::other("not a folder"));
            }
            Ok(Self(path.to_path_buf()))
        }

        /// The folder `parents` lead to; a link on the way refuses.
        fn walk(&self, parents: &[&OsStr], make: bool) -> std::io::Result<Option<PathBuf>> {
            let mut here = self.0.clone();
            for name in parents {
                here.push(name);
                match std::fs::symlink_metadata(&here) {
                    Ok(meta) if meta.is_symlink() => return Err(Error::other("a link")),
                    Ok(meta) if meta.is_dir() => {}
                    Err(_) if make => std::fs::create_dir(&here)?,
                    _ if make => return Err(Error::other("not a folder")),
                    _ => return Ok(None),
                }
            }
            Ok(Some(here))
        }

        pub(super) fn read(
            &self,
            names: &[&OsStr],
            largest: u64,
        ) -> std::io::Result<Option<PlainFile>> {
            let Some((last, parents)) = names.split_last() else {
                return Ok(None);
            };
            let Some(here) = self.walk(parents, false)? else {
                return Ok(None);
            };
            let path = here.join(last);
            match std::fs::symlink_metadata(&path) {
                Ok(meta) if meta.is_file() && meta.len() <= largest => {
                    let bytes = std::fs::read(&path)?;
                    Ok(Some(PlainFile { bytes, mode: 0o644 }))
                }
                _ => Ok(None),
            }
        }

        pub(super) fn write(&self, names: &[&OsStr], file: &PlainFile) -> std::io::Result<()> {
            let Some((last, parents)) = names.split_last() else {
                return Err(Error::other("no name"));
            };
            let here = self
                .walk(parents, true)?
                .ok_or_else(|| Error::other("not a folder"))?;
            let path = here.join(last);
            if std::fs::symlink_metadata(&path).is_ok() {
                std::fs::remove_file(&path)?;
            }
            std::fs::write(path, &file.bytes)
        }

        pub(super) fn remove_links(&self) -> std::io::Result<usize> {
            Ok(0)
        }
    }
}
