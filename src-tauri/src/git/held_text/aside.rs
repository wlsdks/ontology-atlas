//! Taking a file out of its place and putting one in, so that what is replaced is exactly what was
//! looked at: a rename takes the file whole, whatever was written to it until then, and nothing is
//! ever written over a file that appeared in the meantime.

use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use confined_files::next_unguessable_temporary_name;

use super::{Act, Standing};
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

/// What stands at the top of the repository while a file is aside, and at no other time.
const FOLDER: &str = ".atlas-aside-";
/// Git looks at nothing in the folder, so no `git add` of another program takes the file with it.
const OUT_OF_GIT: &str = ".gitignore";
/// Below it the file has its own path, so that a rule about names holds for it and a later run of
/// Atlas knows where it was.
const FILES: &str = "file";

/// A file out of its place. Dropped before the act is over, it goes back. Should Atlas end first,
/// [`Aside::unfinished`] finds it whole.
pub(in super::super) struct Aside {
    place: PathBuf,
    /// Where it was, from the top of the repository.
    was_at: String,
    folder: PathBuf,
    file: PathBuf,
    /// Where it is, from the top of the repository.
    path: String,
    act: Act,
    /// Locked for as long as this process is at it.
    mark: Option<fs::File>,
    is_over: bool,
}

impl Aside {
    /// Takes the file at `path` out of its place for `act`.
    pub(in super::super) fn take(repo_root: &Path, path: &str, act: Act) -> io::Result<Self> {
        let folder_name = format!("{FOLDER}{}", uuid::Uuid::new_v4().simple());
        let folder = repo_root.join(&folder_name);
        fs::create_dir(&folder)?;
        let moved = mark_folder(&folder, act).and_then(|mark| {
            let aside = Self::in_folder(repo_root, &folder_name, path.to_string(), act, mark);
            if let Some(parent) = aside.file.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::rename(&aside.place, &aside.file)?;
            Ok(aside)
        });
        if moved.is_err() {
            // The file is not in it.
            let _ = fs::remove_dir_all(&folder);
        }
        moved
    }

    fn in_folder(
        repo_root: &Path,
        folder_name: &str,
        was_at: String,
        act: Act,
        mark: fs::File,
    ) -> Self {
        let path = format!("{folder_name}/{FILES}/{was_at}");
        Self {
            place: repo_root.join(&was_at),
            folder: repo_root.join(folder_name),
            file: repo_root.join(&path),
            was_at,
            path,
            act,
            mark: Some(mark),
            is_over: false,
        }
    }

    /// The files that a run of Atlas left aside when it ended in the middle of an act. One that a
    /// running Atlas is at is none of them.
    pub(in super::super) fn unfinished(repo_root: &Path) -> Vec<Self> {
        let entries = fs::read_dir(repo_root).into_iter().flatten().flatten();
        let names = entries.filter_map(|entry| entry.file_name().into_string().ok());
        names
            .filter(|name| name.starts_with(FOLDER))
            .filter_map(|name| {
                let folder = repo_root.join(&name);
                let mark = fs::File::open(folder.join(OUT_OF_GIT)).ok()?;
                mark.try_lock().ok()?;
                let Some(was_at) = only_file(&folder.join(FILES)) else {
                    drop(mark);
                    // It ended before the file was in it, or after it was out.
                    remove_without_file(&folder);
                    return None;
                };
                let act = act_of(&mark);
                Some(Self::in_folder(repo_root, &name, was_at, act, mark))
            })
            .collect()
    }

    /// Where the file is now, from the top of the repository.
    pub(in super::super) fn path(&self) -> &str {
        &self.path
    }

    /// Where it was.
    pub(in super::super) fn was_at(&self) -> &str {
        &self.was_at
    }

    /// The act it was taken for.
    pub(in super::super) fn act(&self) -> Act {
        self.act
    }

    pub(in super::super) fn taken_at(&self) -> SystemTime {
        let about = self.mark.as_ref().and_then(|mark| mark.metadata().ok());
        let written = about.and_then(|about| about.modified().ok());
        written.unwrap_or_else(SystemTime::now)
    }

    /// Back to its place. When something stands there by now the file stays aside, for
    /// [`Aside::unfinished`] to find.
    pub(in super::super) fn give_back(mut self) -> Result<(), String> {
        self.is_over = true;
        self.move_back()
            .map_err(|error| coded("git-file-aside", format!("{error}: {}", self.path)))
    }

    fn move_back(&mut self) -> io::Result<()> {
        if let Some(parent) = self.place.parent() {
            fs::create_dir_all(parent)?;
        }
        move_exclusively(&self.file, &self.place)?;
        self.remove_folder();
        Ok(())
    }

    /// The file is out of it. Windows removes no folder with an open file in it.
    fn remove_folder(&mut self) {
        self.mark = None;
        remove_without_file(&self.folder);
    }

    /// The act is done and the file is needed no more.
    pub(in super::super) fn throw_away(mut self) {
        self.is_over = true;
        match fs::remove_file(&self.file) {
            Ok(()) => self.remove_folder(),
            Err(error) => log::warn!("git: a replaced file could not be removed: {error}"),
        }
    }
}

impl Drop for Aside {
    fn drop(&mut self) {
        if !self.is_over
            && let Err(error) = self.move_back()
        {
            log::warn!("git: a file stays aside: {error}");
        }
    }
}

fn mark_folder(folder: &Path, act: Act) -> io::Result<fs::File> {
    let mut mark = fs::File::create_new(folder.join(OUT_OF_GIT))?;
    mark.write_all(format!("*\n# {}\n", act.mark()).as_bytes())?;
    // On a disk without locks nobody can say later that this run has ended, and the file stays.
    let _ = mark.try_lock();
    Ok(mark)
}

/// The act that [`mark_folder`] noted.
fn act_of(mut mark: &fs::File) -> Act {
    let mut said = String::new();
    let _ = mark.read_to_string(&mut said);
    let noted = said.lines().find_map(|line| line.strip_prefix("# "));
    noted.and_then(Act::of_mark).unwrap_or(Act::Discard)
}

/// The path of the one file below `folder`.
fn only_file(folder: &Path) -> Option<String> {
    let mut path: Vec<String> = Vec::new();
    let mut at = folder.to_path_buf();
    loop {
        let entry = fs::read_dir(&at).ok()?.next()?.ok()?;
        path.push(entry.file_name().into_string().ok()?);
        at = entry.path();
        if !entry.file_type().ok()?.is_dir() {
            return Some(path.join("/"));
        }
    }
}

/// Removes what is left of `folder` once its file is out: Git's rule and empty folders.
fn remove_without_file(folder: &Path) {
    if only_file(&folder.join(FILES)).is_none() {
        let _ = fs::remove_dir_all(folder);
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
