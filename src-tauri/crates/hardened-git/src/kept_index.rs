//! A private index for the two questions asked most, `git status` and a `git diff` with the files on
//! disk, kept from one to the next.
//!
//! `git` reads every file again that was only touched, and every folder for new files, until somebody
//! writes down what it found. A question may not write that into the repository's own index
//! (`crate::index_copy`), so it goes into one here. Each run works on a copy of its own, which takes
//! the place of the kept one once `git` has ended well; two runs share no file and wait for no lock.
//!
//! The answer has to be the one `git` gives on the repository's own index. Three things would make
//! it another, all found by comparing the two (`tests/repeated_questions.rs`):
//! - What `git` once took for clean stays clean, though a setting or an attribute has changed what it
//!   would store. So the kept index is made anew when the repository's index or one of those files
//!   moves, or one appears that a setting names and that was not there.
//! - `git` remembers the names in a folder, and does not see one of those folders become a
//!   repository or stop being one. Where one is, it asks without that memory.
//! - `git` tells the times of a change apart by whole seconds. What it looked at in the second of a
//!   change is not kept.

mod question;
mod rules;
mod run;

use std::fs::{self, DirBuilder};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, Once, PoisonError};
use std::time::{Duration, Instant};

pub(crate) use question::Question;
use rules::{Rules, keeps_every_change};
use run::Remembered;
pub(crate) use run::{KeptRun, Verdict};

use crate::direct_read::read_index;
use crate::index_copy::open_index;
use crate::named_programs::ReadRepository;
use crate::pre_read::{Environment, Place, printed_path};
use crate::repository_files::{RepositoryFiles, Watched};

/// Past these the ones asked longest ago go.
const MOST: usize = 32;
const LARGEST_TOGETHER: u64 = 128 * 1024 * 1024;
/// A repository with a larger one is asked itself, and one that `git` made larger is not kept.
const LARGEST: u64 = 64 * 1024 * 1024;

/// None is older, whatever else decides: a file this module does not know of may have a say.
const OLDEST: Duration = Duration::from_mins(10);

/// The kept indexes of one process, in a folder of its own.
#[derive(Debug)]
pub struct KeptIndexes {
    /// Holds the folder of each process of the app.
    all: PathBuf,
    /// [`LARGEST`], but in a test.
    largest: u64,
    swept: Once,
    renewals: AtomicU64,
    /// The one asked last stands last.
    worktrees: Mutex<Vec<Arc<Worktree>>>,
}

#[derive(Debug)]
struct Worktree {
    root: PathBuf,
    git_dir: PathBuf,
    size: AtomicU64,
    kept: Mutex<Option<Kept>>,
}

impl Worktree {
    fn weigh(&self, file: &KeptFile) {
        let size = fs::metadata(&file.path).map_or(0, |file| file.len());
        self.size.store(size, Ordering::Relaxed);
    }
}

#[derive(Debug)]
struct Kept {
    /// Different for each one made.
    renewal: u64,
    since: Instant,
    /// What decided it.
    basis: Vec<Watched>,
    /// `None` where the repository's own has to be asked.
    index: Option<KeptIndex>,
}

#[derive(Debug)]
struct KeptIndex {
    file: KeptFile,
    /// `None` where `git` may not remember.
    remembered: Option<Remembered>,
}

/// Goes when it is dropped.
#[derive(Debug)]
struct KeptFile {
    path: PathBuf,
    /// In bytes.
    largest: u64,
}

impl Drop for KeptFile {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

fn locked<T>(of: &Mutex<T>) -> MutexGuard<'_, T> {
    of.lock().unwrap_or_else(PoisonError::into_inner)
}

impl KeptIndexes {
    /// Keeps them in a folder that it makes inside `all`, which is for nothing else. A process has
    /// one of these for the same `all`. Nothing is made before the first question, and what a killed
    /// process left stays until that or [`Self::sweep`].
    pub fn inside(all: PathBuf) -> Self {
        Self {
            all,
            largest: LARGEST,
            swept: Once::new(),
            renewals: AtomicU64::new(0),
            worktrees: Mutex::default(),
        }
    }

    /// Removes everything, what earlier processes left as well. A run that is still going puts
    /// nothing back.
    pub fn clear(&self) {
        self.sweep();
        self.retain(|_| false);
        let _ = fs::remove_dir(self.own());
    }

    /// The index for the run `args` in `cwd`. `None` where the repository's own is asked.
    pub(crate) fn for_run<S: AsRef<str>>(
        &self,
        cwd: &Path,
        args: &[S],
        environment: &Environment,
    ) -> Option<KeptRun> {
        let question = Question::of(args)?;
        let place = Place::of(cwd, args);
        let files = ReadRepository::at(&place, environment).ok()?.files?;
        self.sweep();
        let worktree = self.worktree(fs::canonicalize(cwd).ok()?, files.git_dir());
        let mut kept = locked(&worktree.kept);
        if !kept.as_ref().is_some_and(Kept::holds) {
            // The old one goes first: the two are never there together.
            *kept = None;
            *kept = Some(self.renewed(&worktree.root, &place, &files, environment));
        }
        let (renewal, index) = kept.as_ref().map(|kept| (kept.renewal, &kept.index))?;
        let index = index.as_ref()?;
        let run = KeptRun::new(question, &worktree, renewal, index, &self.own());
        if run.is_none() {
            // Someone emptied the folder.
            *kept = None;
        } else {
            worktree.weigh(&index.file);
        }
        drop(kept);
        self.make_room();
        run
    }

    fn worktree(&self, root: PathBuf, git_dir: &Path) -> Arc<Worktree> {
        let mut worktrees = locked(&self.worktrees);
        let is_it = |known: &Arc<Worktree>| known.root == root && known.git_dir == git_dir;
        let worktree = match worktrees.iter().position(is_it) {
            Some(at) => worktrees.remove(at),
            None => Arc::new(Worktree {
                root,
                git_dir: git_dir.to_path_buf(),
                size: AtomicU64::new(0),
                kept: Mutex::default(),
            }),
        };
        worktrees.push(Arc::clone(&worktree));
        worktree
    }

    /// Removes those of working trees that are gone, and those past the limits.
    fn make_room(&self) {
        let size = |worktree: &Worktree| worktree.size.load(Ordering::Relaxed);
        let (mut later, mut together) = {
            let worktrees = locked(&self.worktrees);
            let sizes = worktrees.iter().map(|worktree| size(worktree));
            (worktrees.len(), sizes.sum::<u64>())
        };
        self.retain(|worktree| {
            let fits = later <= MOST && together <= LARGEST_TOGETHER;
            later = later.saturating_sub(1);
            together = together.saturating_sub(size(worktree));
            let is_there = fs::symlink_metadata(worktree.root.join(".git")).is_ok()
                && fs::symlink_metadata(&worktree.git_dir).is_ok();
            fits && is_there
        });
    }

    fn retain(&self, mut stays: impl FnMut(&Worktree) -> bool) {
        let mut gone = Vec::new();
        locked(&self.worktrees).retain(|worktree| {
            let stays = stays(worktree);
            if !stays {
                gone.push(Arc::clone(worktree));
            }
            stays
        });
        for worktree in gone {
            *locked(&worktree.kept) = None;
        }
    }

    fn own(&self) -> PathBuf {
        self.all.join(std::process::id().to_string())
    }

    /// Removes, once, the folders of processes that are gone. One whose number another program has by
    /// now stays until a later process looks.
    pub fn sweep(&self) {
        self.swept.call_once(|| {
            for entry in fs::read_dir(&self.all).into_iter().flatten().flatten() {
                let name = entry.file_name();
                let process = name.to_str().and_then(|name| name.parse::<u32>().ok());
                let is_folder = entry.file_type().is_ok_and(|kind| kind.is_dir());
                // An earlier process may have had the number of this one.
                let is_left = process.is_some_and(|it| it == std::process::id() || !is_running(it));
                if is_folder && is_left {
                    let _ = fs::remove_dir_all(entry.path());
                }
            }
        });
    }

    fn renewed(
        &self,
        root: &Path,
        place: &Place,
        files: &RepositoryFiles,
        environment: &Environment,
    ) -> Kept {
        let renewal = self.renewals.fetch_add(1, Ordering::Relaxed);
        let since = Instant::now();
        // Looked at before anything is read: what changes meanwhile is found the next time.
        let mut basis = vec![files.config_and_index_stamps()];
        let file = KeptFile {
            path: self.own().join(format!("{renewal}.index")),
            largest: self.largest,
        };
        let index = make_private_folder(&self.own())
            .ok()
            .and_then(|()| make(root, place, files, environment, &mut basis, file));
        Kept {
            renewal,
            since,
            basis,
            index,
        }
    }
}

impl Kept {
    fn holds(&self) -> bool {
        self.since.elapsed() < OLDEST && self.basis.iter().all(Watched::is_unchanged)
    }
}

/// `None` where the repository's own index has to be asked.
fn make(
    root: &Path,
    place: &Place,
    files: &RepositoryFiles,
    environment: &Environment,
    basis: &mut Vec<Watched>,
    file: KeptFile,
) -> Option<KeptIndex> {
    // A folder further in is another start for the names `git` remembers.
    fs::symlink_metadata(root.join(".git")).ok()?;
    let is_on_a_known_disk = [root, files.git_dir()].into_iter().all(keeps_every_change);
    if !is_on_a_known_disk || !files.config_texts()?.name_sha1() {
        return None;
    }
    let rules = Rules::read(place, files, environment)?;
    let open = open_index(&files.git_dir().join("index"), file.largest).ok()??;
    let read = read_index(&open.bytes)?;
    if read.records_a_repository || read.skips_a_file {
        return None;
    }
    let folders = read.folders.iter().filter_map(|name| printed_path(name));
    let attributes = folders
        .chain([PathBuf::new()])
        .map(|folder| root.join(folder).join(".gitattributes"));
    basis.push(Watched::now(attributes.chain(rules.files)));
    open.write_to(&file.path).ok()?;
    // What `git` remembered for somebody else was not looked at as closely.
    let may_remember = rules.may_remember && read.untracked.is_none();
    Some(KeptIndex {
        file,
        remembered: may_remember.then(Remembered::default),
    })
}

fn make_private_folder(path: &Path) -> io::Result<()> {
    let mut builder = DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.create(path)
}

#[cfg(unix)]
fn is_running(process: u32) -> bool {
    let number = i32::try_from(process).ok();
    let process = number.and_then(rustix::process::Pid::from_raw);
    process.is_some_and(|process| {
        rustix::process::test_kill_process(process) != Err(rustix::io::Errno::SRCH)
    })
}

/// Nothing is kept there ([`keeps_every_change`]).
#[cfg(not(unix))]
fn is_running(_: u32) -> bool {
    false
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use std::process::Command;
    use std::time::SystemTime;

    use super::*;
    use crate::{GitInvocation, run_git};

    /// `git` adds the name of each new file to what it remembers.
    #[test]
    fn what_git_adds_counts_and_does_not_grow_past_the_limit() {
        let base = tempfile::tempdir().expect("a folder");
        let repo = base.path().join("repo");
        test_git_settings::repository(&repo, &test_git_settings::TESTER);
        for number in 0..100 {
            fs::write(repo.join(format!("{number:0100}")), "").expect("a file");
        }
        let mut add = Command::new("git");
        add.args(["add", "--", "*99"]).current_dir(&repo);
        assert!(add.status().expect("git runs").success());
        let second = || SystemTime::UNIX_EPOCH.elapsed().expect("a clock").as_secs();
        let made = second();
        while second() == made {
            std::thread::sleep(Duration::from_millis(5));
        }

        let args = ["status", "--porcelain=v2", "-z", "--untracked-files=all"].map(String::from);
        for (name, largest) in [("few", 4096), ("many", LARGEST)] {
            let kept = KeptIndexes {
                largest,
                ..KeptIndexes::inside(base.path().join(name))
            };
            let mut question = GitInvocation::new(&repo, &args);
            question.kept = Some(&kept);
            let answer = run_git(question).expect("git runs").stdout;
            assert_eq!(answer.split(|byte| *byte == 0).count(), 101);

            let known = locked(&kept.worktrees);
            let [worktree] = known.as_slice() else {
                panic!("one of them");
            };
            let held = locked(&worktree.kept);
            let index = held.as_ref().and_then(|kept| kept.index.as_ref());
            let size = fs::metadata(&index.expect("an index").file.path);
            let size = size.expect("a file").len();
            assert_eq!(size > 10_000, largest == LARGEST, "{size}");
            assert!(size <= largest, "{size}");
            assert_eq!(worktree.size.load(Ordering::Relaxed), size);
        }
    }
}
