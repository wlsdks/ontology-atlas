//! The index a comparison with the files on disk reads in place of the repository's own.
//!
//! `git diff` leaves a file out that was only touched, and then writes the index, to look at that
//! file no more. It takes the lock for that whatever `GIT_OPTIONAL_LOCKS` says, and a `git add` that
//! an agent makes meanwhile fails. One setting turns off both (`crate::argv`), so the question is
//! asked of a copy. The lock of the copy is taken already: `git` then passes the refresh over, which
//! would compare every touched file a second time for an index nobody reads again.

use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

use crate::argv::{subcommand_at, subcommand_of};
use crate::git_folder::git_folder;
use crate::named_programs::ReadRepository;
use crate::pre_read::{Environment, Place};
use crate::repository_files::INDEX_LIMIT;

/// A copy of a repository's index in a folder of its own, which goes with it.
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
        Self::of(&index, &temporary).ok().flatten()
    }

    /// `None` for what is no index: opening a pipe waits for ever, and a copy of a file without end
    /// fills the disk.
    fn of(index: &Path, within: &Path) -> io::Result<Option<Self>> {
        let found = fs::metadata(index)?;
        if !found.is_file() || found.len() > INDEX_LIMIT {
            return Ok(None);
        }
        let copy = Self {
            folder: new_folder(within)?,
        };
        fs::copy(index, copy.file())?;
        // `git` reads the content of a file as new as the index. An index written since the look
        // above only makes it read more.
        let file = File::options().write(true).open(copy.file())?;
        file.set_modified(found.modified()?)?;
        File::create_new(copy.folder.join("index.lock"))?;
        Ok(Some(copy))
    }

    fn file(&self) -> PathBuf {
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

/// A new folder that nobody else on the computer may look into: an index names every file.
fn new_folder(within: &Path) -> io::Result<PathBuf> {
    static MADE: AtomicU32 = AtomicU32::new(0);
    loop {
        let made = MADE.fetch_add(1, Ordering::Relaxed);
        let folder = within.join(format!("atlas-git-index-{}-{made}", std::process::id()));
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
fn compares_the_disk<S: AsRef<str>>(args: &[S]) -> bool {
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
    use std::time::{Duration, SystemTime};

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
