//! Taking a file out of its place and putting one in, so that what is replaced is exactly what was
//! looked at: a rename takes the file whole, whatever was written to it until then, and nothing is
//! ever written over a file that appeared in the meantime.

use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use confined_files::next_unguessable_temporary_name;

use super::Standing;
use crate::coded_error::coded;

/// Whether nothing stands at `path` of the repository and nothing on the way to it but folders.
/// Git, told to write a file there, first deletes what does: a folder with all it holds, or a file
/// where it needs a folder.
pub(in super::super) fn is_free(repo_root: &Path, path: &str) -> bool {
    let mut place = repo_root.to_path_buf();
    for part in path.split('/') {
        place.push(part);
        match fs::symlink_metadata(&place) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return true,
            Ok(found) if found.is_dir() => {}
            _ => return false,
        }
    }
    false
}

/// A file out of its place, in a hidden folder beside it under its own name, so that a rule about
/// names still holds for it. Dropped before the act is over, it goes back. Should Atlas end first,
/// the file stands there: no sweep of Atlas's own temporary files takes this name.
pub(in super::super) struct Aside {
    place: PathBuf,
    folder: PathBuf,
    file: PathBuf,
    /// The file from the top of the repository.
    path: String,
    is_over: bool,
}

impl Aside {
    pub(in super::super) fn take(repo_root: &Path, path: &str) -> io::Result<Self> {
        let unique = uuid::Uuid::new_v4().simple().to_string();
        let folder_name = format!(".atlas-aside-{unique}");
        let (folder, name) = match path.rsplit_once('/') {
            Some((parent, name)) => (format!("{parent}/{folder_name}"), name),
            None => (folder_name, path),
        };
        let aside = Self {
            place: repo_root.join(path),
            file: repo_root.join(&folder).join(name),
            path: format!("{folder}/{name}"),
            folder: repo_root.join(folder),
            is_over: false,
        };
        fs::create_dir(&aside.folder)?;
        match fs::rename(&aside.place, &aside.file) {
            Ok(()) => Ok(aside),
            Err(error) => {
                aside.over();
                Err(error)
            }
        }
    }

    /// Where the file is now, from the top of the repository.
    pub(in super::super) fn path(&self) -> &str {
        &self.path
    }

    /// Back to its place. When something stands there by now the file stays aside, and the error
    /// says where.
    pub(in super::super) fn give_back(self) -> Result<(), String> {
        let back = move_exclusively(&self.file, &self.place);
        let path = self.path.clone();
        self.over();
        back.map_err(|error| coded("git-file-aside", format!("{error}: {path}")))
    }

    /// The act is done and the file is needed no more.
    pub(in super::super) fn throw_away(self) {
        if let Err(error) = fs::remove_file(&self.file) {
            log::warn!("git: a replaced file could not be removed: {error}");
        }
        self.over();
    }

    /// The folder goes only while it is empty.
    fn over(mut self) {
        self.is_over = true;
        let _ = fs::remove_dir(&self.folder);
    }
}

impl Drop for Aside {
    fn drop(&mut self) {
        if !self.is_over && move_exclusively(&self.file, &self.place).is_ok() {
            let _ = fs::remove_dir(&self.folder);
        }
    }
}

/// A file ready to take its place, under a name that Atlas's sweep of temporary files knows.
/// Dropped before it has, it is removed.
pub(super) struct Ready {
    file: PathBuf,
    is_placed: bool,
}

impl Ready {
    /// Writes `standing` beside `place`, whose folder is made when it is gone. `None` when nothing
    /// is to stand there.
    pub(super) fn beside(place: &Path, standing: &Standing) -> io::Result<Option<Self>> {
        let name = place.file_name().unwrap_or_default().to_string_lossy();
        let ready = Self {
            file: place.with_file_name(next_unguessable_temporary_name(&name)),
            is_placed: false,
        };
        if let Some(folder) = place.parent()
            && !matches!(standing, Standing::Nothing)
        {
            fs::create_dir_all(folder)?;
        }
        match standing {
            Standing::Nothing => return Ok(None),
            Standing::Link(target) => make_link(target, &ready.file)?,
            Standing::File { bytes, permissions } => {
                let mut options = fs::File::options();
                options.write(true).create_new(true);
                #[cfg(unix)]
                std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
                let mut file = options.open(&ready.file)?;
                file.write_all(bytes)?;
                file.sync_all()?;
                fs::set_permissions(&ready.file, permissions.clone())?;
            }
        }
        Ok(Some(ready))
    }

    pub(super) fn place(mut self, place: &Path) -> io::Result<()> {
        move_exclusively(&self.file, place)?;
        self.is_placed = true;
        #[cfg(unix)]
        if let Some(folder) = place.parent() {
            // It stands there already; a power cut before the disk wrote it is all this is against.
            let _ = fs::File::open(folder).and_then(|folder| folder.sync_all());
        }
        Ok(())
    }
}

impl Drop for Ready {
    fn drop(&mut self) {
        if !self.is_placed {
            let _ = fs::remove_file(&self.file);
        }
    }
}

#[cfg(unix)]
fn make_link(target: &Path, at: &Path) -> io::Result<()> {
    std::os::unix::fs::symlink(target, at)
}

#[cfg(windows)]
fn make_link(target: &Path, at: &Path) -> io::Result<()> {
    std::os::windows::fs::symlink_file(target, at)
}

/// Renames `from` to `to`, and refuses when anything stands there.
#[cfg(unix)]
pub(in super::super) fn move_exclusively(from: &Path, to: &Path) -> io::Result<()> {
    use rustix::fs::{CWD, RenameFlags, renameat_with};
    use rustix::io::Errno;
    match renameat_with(CWD, from, CWD, to, RenameFlags::NOREPLACE) {
        Ok(()) => Ok(()),
        // A disk with no such rename, as an external one formatted for Windows.
        Err(error)
            if [Errno::INVAL, Errno::NOSYS, Errno::NOTSUP, Errno::OPNOTSUPP].contains(&error) =>
        {
            move_where_nothing_stands(from, to)
        }
        Err(error) => Err(error.into()),
    }
}

/// A second name is refused where one stands, which Windows' own rename is not.
#[cfg(windows)]
pub(in super::super) fn move_exclusively(from: &Path, to: &Path) -> io::Result<()> {
    match fs::hard_link(from, to) {
        Ok(()) => fs::remove_file(from),
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => Err(error),
        Err(_) => move_where_nothing_stands(from, to),
    }
}

fn move_where_nothing_stands(from: &Path, to: &Path) -> io::Result<()> {
    if fs::symlink_metadata(to).is_ok() {
        return Err(io::ErrorKind::AlreadyExists.into());
    }
    fs::rename(from, to)
}
