//! Taking a file out of its place and putting one in, so that what is replaced is exactly what was
//! looked at: a rename takes the file whole, whatever was written to it until then, and what Atlas
//! puts in is never written over a file that appeared in the meantime. Git is not so careful where
//! it still writes itself: a link that Discard brings back, a chosen side and an abort.

use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use act_door::Turn;
use confined_files::next_unguessable_temporary_name;

use super::{Act, Left, Standing};
use atlas_contract::coded_error::coded;
use shown_changes::held_files::bytes_of;

mod found;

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

/// The start of a folder's name in the Git folder while a file is aside, and at no other time. The act
/// and an id follow, so that a later run of Atlas knows what the file was taken for.
const FOLDER: &str = "atlas-aside-";
/// Locked for as long as the process that made the folder is at it. It holds the place of the
/// worktree, since another folder can name the same Git folder.
const IN_USE: &str = "in-use";
/// Below it the file has its own path, so that a rule about names holds for it and a later run of
/// Atlas knows where it was.
const FILES: &str = "file";

/// What the act put in the file's place, as [`Left::Something`] tells it. It is on the disk before
/// the act writes, so nothing else that a later run of Atlas finds there is taken for it.
const WRITTEN: &str = "written";
/// No telling is longer.
const LONGEST_TELLING: u64 = 256;

/// A file out of its place, in the Git folder of its worktree: a rename, so a Git folder on another
/// disk is an error and nothing changed. Dropped before the act is over, it goes back. Should Atlas
/// end first, [`Aside::unfinished`] finds it whole.
pub(in super::super) struct Aside {
    repo_root: PathBuf,
    /// Where it was, from the top of the repository.
    was_at: String,
    folder: PathBuf,
    /// Stands for the top of the repository: the file has its path below it.
    top: PathBuf,
    act: Act,
    in_use: Option<fs::File>,
    is_over: bool,
}

impl Aside {
    /// Takes the file at `path` out of its place for `act`.
    pub(in super::super) fn take(
        _turn: &Turn,
        repo_root: &Path,
        path: &str,
        act: Act,
    ) -> io::Result<Self> {
        let id = uuid::Uuid::new_v4().simple();
        let folder = found::git_dir(repo_root)?.join(format!("{FOLDER}{}-{id}", act.mark()));
        fs::create_dir(&folder)?;
        let moved = lock_folder(&folder, repo_root).and_then(|in_use| {
            let file = folder.join(FILES).join(path);
            if let Some(parent) = file.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::rename(repo_root.join(path), &file)?;
            let was_at = path.to_string();
            Ok(Self::in_folder(
                repo_root,
                folder.clone(),
                was_at,
                act,
                in_use,
            ))
        });
        if moved.is_err() {
            let _ = fs::remove_dir_all(&folder);
        }
        moved
    }

    fn in_folder(
        repo_root: &Path,
        folder: PathBuf,
        was_at: String,
        act: Act,
        in_use: fs::File,
    ) -> Self {
        Self {
            repo_root: repo_root.to_path_buf(),
            top: folder.join(FILES),
            folder,
            was_at,
            act,
            in_use: Some(in_use),
            is_over: false,
        }
    }

    /// The files that a run of Atlas left aside when it ended in the middle of an act.
    pub(in super::super) fn unfinished(repo_root: &Path) -> Vec<Self> {
        found::unfinished(repo_root)
    }

    fn place(&self) -> PathBuf {
        self.repo_root.join(&self.was_at)
    }

    fn file(&self) -> PathBuf {
        self.top.join(&self.was_at)
    }

    /// The folder in which the file has the path it had in the repository.
    pub(in super::super) fn top(&self) -> &Path {
        &self.top
    }

    /// What it is, by its content, as [`Left::read`] tells it of a file in its place.
    pub(in super::super) fn standing(&self) -> Left {
        Left::read(&self.top, &self.was_at)
    }

    /// Where it was.
    pub(in super::super) fn was_at(&self) -> &str {
        &self.was_at
    }

    /// The act it was taken for.
    pub(in super::super) fn act(&self) -> Act {
        self.act
    }

    pub(super) fn note_written(&self, written: &Left) -> io::Result<()> {
        let Left::Something(told) = written else {
            return Ok(());
        };
        let mut note = fs::File::create_new(self.folder.join(WRITTEN))?;
        note.write_all(told.as_bytes())?;
        note.sync_all()?;
        #[cfg(unix)]
        fs::File::open(&self.folder)?.sync_all()?;
        Ok(())
    }

    /// What Atlas noted that it was about to write; [`Left::Unknown`] where Git wrote it, or an
    /// Atlas that kept no note.
    pub(in super::super) fn written(&self) -> Left {
        let place = self.folder.join(WRITTEN);
        let is_file = fs::symlink_metadata(&place).is_ok_and(|found| found.is_file());
        let told = is_file.then(|| {
            let mut told = String::new();
            let note = fs::File::open(&place)?;
            note.take(LONGEST_TELLING).read_to_string(&mut told)?;
            io::Result::Ok(told)
        });
        told.and_then(Result::ok)
            .map_or(Left::Unknown, Left::Something)
    }

    pub(in super::super) fn taken_at(&self) -> SystemTime {
        let about = self.in_use.as_ref().and_then(|file| file.metadata().ok());
        let written = about.and_then(|about| about.modified().ok());
        written.unwrap_or_else(SystemTime::now)
    }

    /// Back to its place. When something stands there by now the file stays aside, for
    /// [`Aside::unfinished`] to find.
    pub(in super::super) fn give_back(mut self) -> Result<(), String> {
        self.is_over = true;
        self.move_back()
            .map_err(|error| coded("git-file-aside", format!("{error}: {}", self.was_at)))
    }

    fn move_back(&mut self) -> io::Result<()> {
        // A folder on the way that became a link leads out of the repository.
        if !is_free(&self.repo_root, &self.was_at) {
            return Err(io::ErrorKind::AlreadyExists.into());
        }
        let place = self.place();
        if let Some(parent) = place.parent() {
            fs::create_dir_all(parent)?;
        }
        move_exclusively(&self.file(), &place)?;
        self.remove_folder();
        Ok(())
    }

    /// The file is out of it. Windows removes no folder with an open file in it.
    fn remove_folder(&mut self) {
        self.in_use = None;
        if matches!(found::files_in(&self.folder), found::Holds::Nothing) {
            let _ = fs::remove_dir_all(&self.folder);
        }
    }

    /// The act is done and the file is needed no more.
    pub(in super::super) fn throw_away(mut self) {
        self.is_over = true;
        match fs::remove_file(self.file()) {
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

/// The failure of a repository whose files lie on another disk than its Git folder, when `error` is
/// that: no rename takes a file from one to the other whole.
pub(in super::super) fn on_another_disk(error: &io::Error) -> Option<String> {
    (error.kind() == io::ErrorKind::CrossesDevices).then(|| coded("git-other-disk", ""))
}

/// Whether the files of the repository lie on the disk of its Git folder, where [`Aside::take`] can
/// move them.
pub(in super::super) fn is_on_the_disk_of_git(repo_root: &Path) -> bool {
    let Ok(git_dir) = found::git_dir(repo_root) else {
        return true;
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let disk = |folder: &Path| fs::metadata(folder).map(|about| about.dev()).ok();
        disk(&git_dir) == disk(repo_root)
    }
    #[cfg(not(unix))]
    {
        let disk = |folder: &Path| {
            let real = confined_files::verbatim::canonicalize(folder).ok()?;
            real.components()
                .next()
                .map(|part| part.as_os_str().to_owned())
        };
        disk(&git_dir) == disk(repo_root)
    }
}

fn lock_folder(folder: &Path, repo_root: &Path) -> io::Result<fs::File> {
    let mut in_use = fs::File::create_new(folder.join(IN_USE))?;
    in_use.write_all(&bytes_of(repo_root.as_os_str()))?;
    // On a disk without locks nobody can say later that this run has ended, and the file stays.
    let _ = in_use.try_lock();
    Ok(in_use)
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

    /// Holds `bytes`, with the permissions that a new file gets here, as Git gives them.
    pub(super) fn with_text(place: &Path, bytes: &[u8], can_run: bool) -> io::Result<Self> {
        let name = place.file_name().unwrap_or_default().to_string_lossy();
        let ready = Self {
            file: place.with_file_name(next_unguessable_temporary_name(&name)),
            is_placed: false,
        };
        if let Some(folder) = place.parent() {
            fs::create_dir_all(folder)?;
        }
        let mut options = fs::File::options();
        options.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, if can_run { 0o777 } else { 0o666 });
        #[cfg(not(unix))]
        let _ = can_run;
        let mut file = options.open(&ready.file)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        Ok(ready)
    }

    /// What it will be in its place.
    pub(super) fn left(&self, repo_root: &Path) -> Left {
        let path = self.file.strip_prefix(repo_root).ok();
        path.and_then(Path::to_str)
            .map_or(Left::Unknown, |path| Left::read(repo_root, path))
    }

    /// Over the file that stands there, in one step.
    pub(super) fn replace(mut self, place: &Path) -> io::Result<()> {
        fs::rename(&self.file, place)?;
        self.is_placed = true;
        Ok(())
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
