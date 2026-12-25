//! The index a comparison with the files on disk reads in place of the repository's own.
//!
//! `git diff` leaves a file out that was only touched, and then writes the index, to look at that
//! file no more. It takes the lock for that whatever `GIT_OPTIONAL_LOCKS` says, and a `git add` that
//! an agent makes meanwhile fails. One setting turns off both (`crate::argv`), so the question is
//! asked of a copy. The lock of the copy is taken already: `git` then passes the refresh over, which
//! would compare every touched file a second time for an index nobody reads again.

use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::Once;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, SystemTime};

use crate::argv::{subcommand_at, subcommand_of};
use crate::git_folder::git_folder;
use crate::named_programs::ReadRepository;
use crate::pre_read::{Environment, Place, read_up_to};
use crate::repository_files::INDEX_LIMIT;

/// A copy of an index in a folder of its own, which goes with it.
#[derive(Debug)]
pub(crate) struct IndexCopy {
    folder: PathBuf,
}

impl IndexCopy {
    /// The copy for the run `args` in `cwd`. `None` where the run compares no file on disk, and
    /// where there is no index or none that can be copied: such a run reads the repository's own,
    /// leaves it alone all the same, and lists a file that was only touched.
    pub(crate) fn for_run<S: AsRef<str>>(
        cwd: &Path,
        args: &[S],
        environment: &Environment,
    ) -> Option<Self> {
        if !compares_the_disk(args) {
            return None;
        }
        // What is wrong here the run itself is refused for.
        let read = ReadRepository::at(&Place::of(cwd, args), environment).ok()?;
        let index = read.files?.git_dir().join("index");
        // `git` would look for a relative one from another folder.
        let temporary = std::path::absolute(std::env::temp_dir()).ok()?;
        SWEPT.call_once(|| sweep(&temporary, SystemTime::now()));
        Self::of(&index, &temporary).ok().flatten()
    }

    fn of(index: &Path, within: &Path) -> io::Result<Option<Self>> {
        let Some(open) = open_index(index, INDEX_LIMIT)? else {
            return Ok(None);
        };
        let copy = Self {
            folder: new_folder(within)?,
        };
        open.write_to(&copy.file())?;
        File::create_new(copy.folder.join("index.lock"))?;
        Ok(Some(copy))
    }

    /// One that `git` may write, of a file [`OpenIndex::write_to`] or `git` made here. A disk that can
    /// lets the two share their content.
    pub(crate) fn to_be_written(index: &Path, within: &Path) -> io::Result<Self> {
        let copy = Self {
            folder: new_folder(within)?,
        };
        let written = fs::metadata(index)?.modified()?;
        fs::copy(index, copy.file())?;
        let file = File::options().write(true).open(copy.file())?;
        file.set_modified(written)?;
        Ok(copy)
    }

    pub(crate) fn file(&self) -> PathBuf {
        self.folder.join("index")
    }

    /// The copy as `git` takes it.
    pub(crate) fn for_git(&self) -> PathBuf {
        git_folder(&self.file()).into_owned()
    }
}

impl Drop for IndexCopy {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.folder);
    }
}

/// The bytes of an index, and when it was written.
pub(crate) struct OpenIndex {
    pub(crate) bytes: Vec<u8>,
    written: SystemTime,
}

/// `None` for what is no index: opening a pipe waits for ever, and a copy of a file without end fills
/// the disk.
pub(crate) fn open_index(index: &Path, limit: u64) -> io::Result<Option<OpenIndex>> {
    let index = open_now(index)?;
    let found = index.metadata()?;
    if !found.is_file() || found.len() > limit {
        return Ok(None);
    }
    let (bytes, is_over) = read_up_to(index, limit);
    let written = found.modified()?;
    Ok((!is_over).then_some(OpenIndex { bytes, written }))
}

impl OpenIndex {
    /// Written, not cloned: a clone keeps a mark that lets nobody delete it.
    pub(crate) fn write_to(&self, file: &Path) -> io::Result<()> {
        let mut file = File::create_new(file)?;
        file.write_all(&self.bytes)?;
        // `git` reads the content of a file as new as the index.
        file.set_modified(self.written)
    }
}

/// Waits for nobody to write into a pipe.
#[cfg(unix)]
fn open_now(index: &Path) -> io::Result<File> {
    use rustix::fs::{Mode, OFlags};
    let flags = OFlags::RDONLY | OFlags::NONBLOCK | OFlags::CLOEXEC;
    Ok(rustix::fs::open(index, flags, Mode::empty())?.into())
}

#[cfg(windows)]
fn open_now(index: &Path) -> io::Result<File> {
    File::open(index)
}

const NAME: &str = "atlas-git-index-";

/// Before the first copy of this process.
static SWEPT: Once = Once::new();

/// Longer than any run, whose deadlines are minutes.
const OF_NO_RUN: Duration = Duration::from_hours(24);

/// Removes what a process that was killed left `within` the folder of the copies.
fn sweep(within: &Path, now: SystemTime) {
    for entry in fs::read_dir(within).into_iter().flatten().flatten() {
        let name = entry.file_name();
        let numbers = name.to_str().and_then(|name| name.strip_prefix(NAME));
        let is_ours = numbers
            .and_then(|numbers| numbers.split_once('-'))
            .is_some_and(|(process, made)| {
                process.parse::<u32>().is_ok() && made.parse::<u32>().is_ok()
            });
        // Of the name itself, whatever a link leads to.
        let is_old = || {
            let found = entry.metadata().ok()?;
            let age = now.duration_since(found.modified().ok()?).ok()?;
            Some(found.is_dir() && is_own(&found) && age > OF_NO_RUN)
        };
        if is_ours && is_old() == Some(true) {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}

#[cfg(unix)]
fn is_own(found: &fs::Metadata) -> bool {
    std::os::unix::fs::MetadataExt::uid(found) == rustix::process::getuid().as_raw()
}

/// The temporary folder of Windows is the person's own.
#[cfg(windows)]
fn is_own(_: &fs::Metadata) -> bool {
    true
}

/// A new folder that nobody else on the computer may look into: an index names every file.
fn new_folder(within: &Path) -> io::Result<PathBuf> {
    static MADE: AtomicU32 = AtomicU32::new(0);
    loop {
        let made = MADE.fetch_add(1, Ordering::Relaxed);
        let folder = within.join(format!("{NAME}{}-{made}", std::process::id()));
        match create_private(&folder) {
            // Of an earlier process with this number, which was ended in the middle of a run.
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            made => return made.map(|()| folder),
        }
    }
}

#[cfg(unix)]
fn create_private(folder: &Path) -> io::Result<()> {
    use std::os::unix::fs::DirBuilderExt;
    fs::DirBuilder::new().mode(0o700).create(folder)
}

/// A Windows folder takes the access list of the folder above it, which is the person's own.
#[cfg(windows)]
fn create_private(folder: &Path) -> io::Result<()> {
    fs::create_dir(folder)
}

/// Whether the run may look at files on disk and then write the index: a `diff`, unless its words
/// show that it compares the index or two commits. A copy made for nothing costs less than a wrong
/// answer.
pub(crate) fn compares_the_disk<S: AsRef<str>>(args: &[S]) -> bool {
    if subcommand_of(args) != Some("diff") {
        return false;
    }
    let words = args.iter().skip(subcommand_at(args).unwrap_or_default());
    let words = words.map(AsRef::as_ref).take_while(|word| *word != "--");
    let mut objects = 0;
    for word in words {
        let is_range = !word.starts_with('-') && word.contains("..");
        if is_range || ["--cached", "--staged", "--no-index"].contains(&word) {
            return false;
        }
        objects += usize::from(names_an_object(word));
    }
    objects < 2
}

/// The whole id of a commit, or a file in that commit. No option has such a value, so two of them
/// are the two ends.
fn names_an_object(word: &str) -> bool {
    let id = word.split(':').next().unwrap_or_default();
    [40, 64].contains(&id.len()) && id.bytes().all(|digit| digit.is_ascii_hexdigit())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_diff_that_may_look_at_the_disk_gets_a_copy() {
        let [one, two] = ["1", "2"].map(|digit| digit.repeat(40));
        let [old, new] = [&one, &two].map(|commit| format!("{commit}:a file"));
        for args in [
            &["diff"][..],
            &["diff", "HEAD"],
            &["diff", &one],
            &["diff", &old, "--", "a file"],
            &["diff", "-S", "text", "HEAD"],
            &["diff", "--name-only", "HEAD", "--", "--cached", "a..b"],
            &["--git-dir=/a", "-c", "a=b", "diff", "--numstat"],
        ] {
            assert!(compares_the_disk(args), "{args:?}");
        }
        for args in [
            &["status"][..],
            &["log", "-p"],
            &["diff", "--cached", "--quiet"],
            &["diff", "--no-index", "--", "/dev/null", "a"],
            &["diff", "main...HEAD"],
            &["diff", "-w", &one, &two, "--", "a"],
            &["diff", &old, &new],
        ] {
            assert!(!compares_the_disk(args), "{args:?}");
        }
    }

    #[test]
    fn a_copy_is_as_old_as_the_index_locked_to_git_private_and_gone_after_the_run() {
        let base = tempfile::tempdir().expect("a folder");
        let index = base.path().join("index");
        fs::write(&index, "entries").expect("an index");
        let hour_ago = SystemTime::now() - Duration::from_hours(1);
        let open = File::options().write(true).open(&index).expect("an index");
        open.set_modified(hour_ago).expect("a time");
        let within = base.path().join("temporary");
        fs::create_dir(&within).expect("a folder");

        let copy = IndexCopy::of(&index, &within)
            .expect("a copy")
            .expect("one");
        assert_eq!(fs::read(copy.file()).expect("the copy"), b"entries");
        let time = |file: &Path| fs::metadata(file).and_then(|file| file.modified());
        assert_eq!(time(&copy.file()).ok(), time(&index).ok());
        assert!(copy.folder.join("index.lock").exists());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(&copy.folder)
                .expect("the folder")
                .permissions();
            assert_eq!(mode.mode() & 0o777, 0o700);
        }
        drop(copy);
        assert_eq!(fs::read_dir(&within).expect("the folder").count(), 0);
    }

    /// An archive can unpack a repository whose index nobody may write or delete.
    #[cfg(unix)]
    #[test]
    fn a_copy_of_an_index_that_nobody_may_change_is_made_and_taken_away() {
        use std::os::unix::fs::PermissionsExt;
        let base = tempfile::tempdir().expect("a folder");
        let index = base.path().join("index");
        fs::write(&index, "entries").expect("an index");
        fs::set_permissions(&index, fs::Permissions::from_mode(0o444)).expect("a mode");
        let mark = |flag: &str| {
            let mut marks = std::process::Command::new("chflags");
            marks.arg(flag).arg(&index);
            assert!(!cfg!(target_os = "macos") || marks.status().expect("chflags").success());
        };
        mark("uchg");
        let within = base.path().join("temporary");
        fs::create_dir(&within).expect("a folder");
        let copy = IndexCopy::of(&index, &within);
        mark("nouchg");
        let copy = copy.expect("a copy").expect("one");
        assert_eq!(fs::read(copy.file()).expect("the copy"), b"entries");
        drop(copy);
        assert_eq!(fs::read_dir(&within).expect("the folder").count(), 0);
    }

    #[test]
    fn only_an_old_folder_of_a_copy_is_swept() {
        let base = tempfile::tempdir().expect("a folder");
        let place = |name: &str| base.path().join(name);
        let elsewhere = place("elsewhere");
        for folder in ["atlas-git-index-1-0", "atlas-git-index-1-mine", "elsewhere"] {
            fs::create_dir(place(folder)).expect("a folder");
            fs::write(place(folder).join("index"), "entries").expect("an index");
        }
        fs::write(place("atlas-git-index-2-0"), "a file").expect("a file");
        #[cfg(unix)]
        std::os::unix::fs::symlink(&elsewhere, place("atlas-git-index-3-0")).expect("a link");
        let names = || {
            let entries = fs::read_dir(base.path()).expect("the folder").flatten();
            let names = entries.map(|entry| entry.file_name().into_string().expect("a name"));
            names.collect::<std::collections::BTreeSet<_>>()
        };
        let mut expected = names();
        sweep(base.path(), SystemTime::now() + OF_NO_RUN / 2);
        assert_eq!(names(), expected);
        sweep(base.path(), SystemTime::now() + OF_NO_RUN * 2);
        assert!(expected.remove("atlas-git-index-1-0"));
        assert_eq!(names(), expected);
        assert!(elsewhere.join("index").exists());
    }

    /// A folder received with its `.git` could hold either in the place of the index.
    #[cfg(unix)]
    #[test]
    fn a_pipe_and_a_file_without_end_are_not_copied() {
        let base = tempfile::tempdir().expect("a folder");
        let pipe = base.path().join("pipe");
        let made = std::process::Command::new("mkfifo").arg(&pipe).status();
        assert!(made.expect("mkfifo runs").success());
        assert!(IndexCopy::of(&pipe, base.path()).expect("a look").is_none());

        let huge = base.path().join("huge");
        let file = File::create(&huge).expect("a file");
        file.set_len(INDEX_LIMIT + 1).expect("a length");
        assert!(IndexCopy::of(&huge, base.path()).expect("a look").is_none());
        let absent = base.path().join("absent");
        assert!(IndexCopy::of(&absent, base.path()).is_err());
        assert_eq!(fs::read_dir(base.path()).expect("the folder").count(), 2);
    }
}
