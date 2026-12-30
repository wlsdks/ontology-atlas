//! The profile folders of a repository, and the checks each must pass.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

use atlas_contract::{Budget, Halt, Late};
use build_output::{Kept, Step};
use confined_files::{is_same_folder, real_path};
use machine_calls::process_key::ProcessKey;
use machine_calls::processes::{Listed, Processes};

use super::computer::Computer;
use super::counted::FolderIdentity;
use agents_at_work::asked_repository::AskedRepository;
use agents_at_work::git_read::git_read;
use agents_at_work::worktrees_listed::deepest_worktree;
use git_calls::repo::top_without_git;
use git_calls::worktree_places::worktree_folders;

/// How long the build programs of one reading that tell no folder are asked again, all together.
const FOLDERS_WITHIN: Duration = Duration::from_millis(200);
const FOLDER_AGAIN: Duration = Duration::from_millis(20);

/// One profile folder, `target/debug` for example. Every path is real: no part of it is a link.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Place {
    pub(super) worktree: PathBuf,
    /// The folder of the `Cargo.toml` that `target` lies beside.
    pub(super) package: PathBuf,
    pub(super) profile: PathBuf,
}

impl Place {
    /// The folders that go. `confined_files::HeldProfile` alone deletes them.
    pub(super) fn parts(&self, step: Step) -> Vec<PathBuf> {
        let parts: &[&str] = match step {
            Step::Incremental => &["incremental"],
            Step::WholeProfile => &["incremental", ".fingerprint", "build", "deps"],
        };
        parts.iter().map(|part| self.profile.join(part)).collect()
    }

    pub(super) fn target(&self) -> PathBuf {
        self.package.join("target")
    }

    /// `None` where no folder stands there now.
    #[cfg(unix)]
    pub(super) fn identity(&self) -> Option<FolderIdentity> {
        use std::os::unix::fs::MetadataExt;
        let found = fs::symlink_metadata(&self.profile).ok()?;
        found.is_dir().then(|| (found.dev(), found.ino()))
    }

    /// Clearing is offered on macOS alone.
    #[cfg(not(unix))]
    #[expect(clippy::unused_self, reason = "it answers as the one above does")]
    pub(super) fn identity(&self) -> Option<FolderIdentity> {
        None
    }
}

/// What the checks of every folder of `root` share, as read just now.
pub(super) struct Surroundings {
    device: Option<u64>,
    /// Each with its id.
    worktrees: Vec<(PathBuf, String)>,
    /// `None` where the list of programs could not be read.
    programs: Option<Listed<PathBuf>>,
    /// The worktrees a build program works in; `None` where one could not be told.
    builds_in: Option<Vec<PathBuf>>,
}

impl Surroundings {
    pub(super) fn of(root: &Path, computer: &dyn Computer) -> Self {
        let worktrees = worktrees_with(&checkout_around(root));
        let processes = computer.processes();
        let volume = computer.volume(root).ok();
        Self {
            device: volume
                .filter(|volume| volume.is_local_apfs)
                .map(|volume| volume.device),
            programs: processes.programs().ok(),
            builds_in: worktrees_built_in(processes, &worktrees),
            worktrees,
        }
    }

    pub(super) fn worktrees(&self) -> impl Iterator<Item = &Path> {
        self.worktrees.iter().map(|(folder, _)| folder.as_path())
    }

    pub(super) fn worktrees_with_ids(&self) -> &[(PathBuf, String)] {
        &self.worktrees
    }

    /// Whether `path` lies on the repository's own disk, which tells how much a file holds alone.
    pub(super) fn is_on_its_disk(&self, path: &Path, computer: &dyn Computer) -> bool {
        let volume = computer.volume(path).ok();
        self.device.is_some() && volume.map(|volume| volume.device) == self.device
    }

    /// Every check that needs no lock, and when Cargo last compiled in the folder. A profile that is a link
    /// or has no `.cargo-lock` is not found, and `confined_files::HeldProfile` refuses one that became so
    /// since.
    pub(super) fn check(
        &self,
        place: &Place,
        step: Step,
        computer: &dyn Computer,
    ) -> Result<SystemTime, Kept> {
        if !self.worktrees().any(|folder| folder == place.worktree) {
            return Err(Kept::Unlisted);
        }
        if !self.is_on_its_disk(&place.profile, computer) {
            return Err(Kept::OtherVolume);
        }
        let programs = self.programs.as_ref().ok_or(Kept::Untold)?;
        if programs.any_under(&place.profile) {
            return Err(Kept::ProgramRunning);
        }
        let builds_in = self.builds_in.as_ref().ok_or(Kept::Untold)?;
        if builds_in.contains(&place.worktree) {
            return Err(Kept::CargoAtWork);
        }
        let last_used = last_used(&place.profile).ok_or(Kept::Untold)?;
        step.unused(last_used, SystemTime::now())?;
        Ok(last_used)
    }
}

/// Everything a folder must pass before it goes, read now: what [`places_of`] and
/// [`Surroundings::check`] ask when the folders are looked for.
pub(super) fn checked_again(
    root: &Path,
    place: &Place,
    step: Step,
    computer: &dyn Computer,
) -> Result<SystemTime, Kept> {
    const GIT: Duration = Duration::from_secs(15);
    let packages = packages_with_output(&place.worktree, &Budget::of(GIT));
    if !packages.is_ok_and(|packages| packages.contains(&place.package)) {
        return Err(Kept::Tracked);
    }
    Surroundings::of(root, computer).check(place, step, computer)
}

/// The worktrees of the repository `checkout` is one of, by their real paths. None where that repository does
/// not list `checkout` itself: its `.git` file then names a repository nobody granted, as in a copy of a linked
/// worktree or a folder from somebody else.
pub(super) fn worktrees_with(checkout: &Path) -> Vec<(PathBuf, String)> {
    let listed: Vec<_> = worktree_folders(checkout)
        .into_iter()
        .filter_map(|(folder, id)| Some((real_path(&folder).ok()?, id)))
        .collect();
    let is_one =
        real_path(checkout).is_ok_and(|real| listed.iter().any(|(folder, _)| *folder == real));
    if is_one { listed } else { Vec::new() }
}

/// The checkout `root` lies in, as a map is a folder of its repository: Work names that folder until it knows
/// which code the map is of. `root` itself where Atlas may not read what is around it.
pub(super) fn checkout_around(root: &Path) -> PathBuf {
    top_without_git(root)
        .filter(|top| {
            let top = AskedRepository::from(top.to_string_lossy().into_owned());
            top.granted().is_ok()
        })
        .unwrap_or_else(|| root.to_path_buf())
}

/// The folders Cargo built in, in the `worktree` whose path is real.
pub(super) fn places_of(worktree: &Path, budget: &Budget) -> Result<Vec<Place>, Late> {
    let packages = packages_with_output(worktree, budget)?;
    let places = packages.into_iter().flat_map(|package| {
        let target = package.join("target");
        // `target/debug`, and `target/aarch64-apple-darwin/debug` of a build for a named platform.
        let near = folders_in(&target);
        let below = near.iter().flat_map(|folder| folders_in(folder));
        let all: Vec<_> = near.iter().cloned().chain(below).collect();
        all.into_iter().map(move |profile| Place {
            worktree: worktree.to_path_buf(),
            package: package.clone(),
            profile,
        })
    });
    Ok(places
        .filter(|place| has_lock_file(&place.profile))
        .collect())
}

/// The folders of `worktree` with a `Cargo.toml` Git tracks and a `target` beside it that is a folder of
/// its own, in which Git tracks nothing and which it ignores.
fn packages_with_output(worktree: &Path, budget: &Budget) -> Result<Vec<PathBuf>, Late> {
    let ask = |args: &[&str]| match git_read(worktree, args, budget) {
        Ok(answer) => Ok(Some(answer)),
        Err(Halt::Late) => Err(Late),
        // Not a repository any more, or nothing is ignored: either way no folder may go.
        Err(Halt::Refused(_)) => Ok(None),
    };
    // The whole list: the hardened runner takes no pattern.
    let Some(tracked) = ask(&["ls-files", "-z", "--cached"])? else {
        return Ok(Vec::new());
    };
    let holds_tracked = targets_with_tracked(worktree, &tracked);
    let packages = tracked
        .split_terminator('\0')
        .map(Path::new)
        .filter(|file| file.ends_with("Cargo.toml"));
    let targets: Vec<PathBuf> = packages
        .filter_map(|manifest| Some(manifest.parent()?.join("target")))
        .filter(|target| is_own_folder(&worktree.join(target)))
        .filter(|target| {
            let target = worktree.join(target);
            !holds_tracked
                .iter()
                .any(|held| is_same_folder(held, &target))
        })
        // So that no name reads as an option or as Git's `:` words.
        .map(|target| Path::new(".").join(target))
        .collect();
    if targets.is_empty() {
        return Ok(Vec::new());
    }
    let mut args = vec!["-c", "core.quotePath=false", "check-ignore", "--"];
    args.extend(targets.iter().filter_map(|target| target.to_str()));
    let ignored = ask(&args)?.unwrap_or_default();
    Ok(ignored
        .lines()
        .map(Path::new)
        .filter(|line| targets.iter().any(|target| target == line))
        .filter_map(|target| Some(worktree.join(target.strip_prefix(".").ok()?.parent()?)))
        .collect())
}

/// Every folder called `target` that holds something of `tracked`. Git may hold `pkg/target/notes.md`
/// beside `Pkg/Cargo.toml`, and only the disk says which spellings are one folder.
fn targets_with_tracked(worktree: &Path, tracked: &str) -> HashSet<PathBuf> {
    let files = tracked.split_terminator('\0').map(Path::new);
    let folders = files.flat_map(|file| file.ancestors().skip(1));
    folders
        .filter(|folder| {
            let name = folder.file_name();
            name.is_some_and(|name| name.eq_ignore_ascii_case("target"))
        })
        .map(|folder| worktree.join(folder))
        .collect()
}

/// Every worktree with a program of Cargo in it. A build program whose folder the system does not tell
/// could be in any.
fn worktrees_built_in(
    processes: &dyn Processes,
    worktrees: &[(PathBuf, String)],
) -> Option<Vec<PathBuf>> {
    let mut found = Vec::new();
    let mut asked_until = None;
    for process in &processes.own().ok()? {
        let is_a_build = process.name.starts_with("cargo")
            || matches!(process.name.as_str(), "rustc" | "rustdoc" | "clippy-driver");
        if !is_a_build {
            continue;
        }
        let mut folder = processes.working_folder(process.key.pid());
        if folder.is_none() {
            let until = *asked_until.get_or_insert_with(|| Instant::now() + FOLDERS_WITHIN);
            folder = match asked_again(processes, process.key, until) {
                AskedAgain::WorksIn(folder) => Some(folder),
                AskedAgain::Ended => None,
                AskedAgain::Untold => return None,
            };
        }
        let worktree = folder.and_then(|folder| {
            let deepest = deepest_worktree(&folder, worktrees)?;
            Some(deepest.to_path_buf())
        });
        found.extend(worktree);
    }
    Some(found)
}

/// What a listed program that told no folder came to.
enum AskedAgain {
    WorksIn(PathBuf),
    Ended,
    /// It runs and tells none, or no new list came.
    Untold,
}

/// Asks for the folder of `process` until `until`. One that ended has its number until its parent waits for
/// it, a few milliseconds for a `rustc` of Cargo, and only a new list, which leaves it out, tells it from one
/// that runs.
fn asked_again(processes: &dyn Processes, process: ProcessKey, until: Instant) -> AskedAgain {
    loop {
        let Ok(runs) = processes.own() else {
            return AskedAgain::Untold;
        };
        if !runs.iter().any(|row| row.key == process) {
            return AskedAgain::Ended;
        }
        if let Some(folder) = processes.working_folder(process.pid()) {
            return AskedAgain::WorksIn(folder);
        }
        if Instant::now() >= until {
            return AskedAgain::Untold;
        }
        thread::sleep(FOLDER_AGAIN);
    }
}

fn has_lock_file(profile: &Path) -> bool {
    let lock = fs::symlink_metadata(profile.join(".cargo-lock"));
    lock.is_ok_and(|lock| lock.is_file())
}

/// Whether `path` is a folder and no part of it is a link.
fn is_own_folder(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|found| found.is_dir())
        && real_path(path).is_ok_and(|real| real == path)
}

fn folders_in(folder: &Path) -> Vec<PathBuf> {
    let entries = fs::read_dir(folder).into_iter().flatten().flatten();
    entries
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .map(|entry| entry.path())
        .collect()
}

/// When Cargo last compiled here: the newest time of the profile folder and of the folders it writes in.
/// Some builds move one of them alone: with no `incremental`, Cargo 1.95 moves `deps` and 1.100 the
/// `fingerprint` of the piece it compiled. A run that compiles nothing moves none.
fn last_used(profile: &Path) -> Option<SystemTime> {
    let [incremental, fingerprints, build, deps] =
        ["incremental", ".fingerprint", "build", "deps"].map(|part| profile.join(part));
    let pieces = folders_in(&build)
        .into_iter()
        .flat_map(|package| folders_in(&package));
    let notes = pieces.map(|piece| piece.join("fingerprint"));
    let written = folders_in(&incremental)
        .into_iter()
        .chain(folders_in(&fingerprints))
        .chain(notes)
        .chain([incremental, build, deps]);
    let newest = time_of(profile)?;
    Some(
        written
            .filter_map(|folder| time_of(&folder))
            .fold(newest, SystemTime::max),
    )
}

fn time_of(path: &Path) -> Option<SystemTime> {
    fs::symlink_metadata(path).ok()?.modified().ok()
}
