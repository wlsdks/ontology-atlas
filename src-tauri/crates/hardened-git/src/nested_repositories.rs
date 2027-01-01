//! The repositories inside a repository, and the programs their own configs name.
//!
//! `git status` runs `git` inside every checked-out submodule, a pull may run it inside any, and each
//! reads its own config. `git` hands the `-c` values of the outer run on to those runs, so one set
//! of overrides turns off what every repository in reach names.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use crate::HardeningError;
use crate::direct_read::is_repository_mode;
use crate::named_programs::{InsideRepository, NamedPrograms, ReadRepository};
use crate::pre_read::{Environment, Place, pre_read, printed_path};
use crate::repository_files::{Watched, rev_parse_path};

/// Past these a run is refused, so that a folder made for it cannot hold the app for good. A
/// submodule costs a few small reads, and `git status` itself starts a `git` in each, so a
/// repository people work in stays far below.
pub(crate) const NESTED_LIMIT: usize = 100_000;
/// Folders looked through below `.git/modules`.
const MODULE_FOLDER_LIMIT: usize = 8 * NESTED_LIMIT;
const NESTED_TIMEOUT: Duration = Duration::from_secs(120);

/// Whose programs a run may start.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Reach {
    /// This repository's alone.
    Own,
    /// And those of every submodule that is checked out, and of theirs.
    CheckedOut,
    /// And those of every submodule kept below `.git/modules`, which may be checked out on the way.
    Kept,
}

/// These read this repository's objects, names and settings and start no `git` in a submodule.
/// `log` and `show` would for `diff.submodule=diff`, which the diff guard turns off (`crate::argv`).
const OWN: [&str; 13] = [
    "cat-file",
    "check-ignore",
    "config",
    "for-each-ref",
    "hash-object",
    "log",
    "ls-files",
    "ls-tree",
    "merge-base",
    "rev-list",
    "rev-parse",
    "show",
    "symbolic-ref",
];

/// These look into the submodules that are checked out, and change none.
const CHECKED_OUT: [&str; 3] = ["add", "diff", "status"];

/// A verb on neither list is taken to reach everything.
pub(crate) fn reach_of(subcommand: Option<&str>) -> Reach {
    match subcommand {
        Some(name) if OWN.contains(&name) => Reach::Own,
        Some(name) if CHECKED_OUT.contains(&name) => Reach::CheckedOut,
        _ => Reach::Kept,
    }
}

/// What is left of the bounds. Past either, the run is refused.
struct Budget {
    repositories: usize,
    module_folders: usize,
    until: Instant,
}

impl Budget {
    fn new(repositories: usize) -> Self {
        Self {
            repositories,
            module_folders: MODULE_FOLDER_LIMIT,
            until: Instant::now() + NESTED_TIMEOUT,
        }
    }

    fn take(left: &mut usize, until: Instant) -> Result<(), HardeningError> {
        *left = left
            .checked_sub(1)
            .filter(|_| Instant::now() < until)
            .ok_or(HardeningError::NestedRepositoriesUnread)?;
        Ok(())
    }
}

/// The programs named by the repository at `outer` and by those inside it that `reach` covers.
pub(crate) fn programs_in_reach(
    outer: Place,
    environment: &Environment,
    reach: Reach,
    limit: usize,
) -> Result<NamedPrograms, HardeningError> {
    let first = ReadRepository::at(&outer, environment)?;
    let mut walk = Walk {
        cwd: outer.path().to_path_buf(),
        environment,
        budget: Budget::new(limit),
        programs: NamedPrograms::clone(&first.programs),
        seen: HashSet::new(),
        module_folders: Vec::new(),
        named_git_dirs: Vec::new(),
    };
    if reach != Reach::Own {
        walk.read_checked_out(outer, first, reach)?;
    }
    if reach == Reach::Kept {
        walk.read_kept()?;
    }
    Ok(walk.programs)
}

struct Walk<'a> {
    cwd: PathBuf,
    environment: &'a Environment,
    budget: Budget,
    programs: NamedPrograms,
    /// Where a repository was read, by its real path.
    seen: HashSet<PathBuf>,
    /// Folders `git` keeps submodules' repositories in.
    module_folders: Vec<PathBuf>,
    /// Folders a config says one submodule's repository is in.
    named_git_dirs: Vec<PathBuf>,
}

fn real(path: &Path) -> PathBuf {
    fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

impl Walk<'_> {
    /// Reads the repository at `place`, inside the outer one.
    fn read(&mut self, place: &Place) -> Result<Option<ReadRepository>, HardeningError> {
        Budget::take(&mut self.budget.repositories, self.budget.until)?;
        let Some(nested) = ReadRepository::inside(place, self.environment)? else {
            return Ok(None);
        };
        let git_folder = nested
            .files
            .as_ref()
            .map(|files| files.common_dir().to_path_buf());
        let inside = InsideRepository {
            shown: shown_below(&self.cwd, place.path()),
            git_folder: git_folder.unwrap_or_else(|| place.path().to_path_buf()),
        };
        self.programs.merge(&nested.programs);
        self.programs.name_those_inside(&nested.programs, &inside);
        Ok(Some(nested))
    }

    /// The repositories checked out in the working tree, and in theirs.
    fn read_checked_out(
        &mut self,
        outer: Place,
        first: ReadRepository,
        reach: Reach,
    ) -> Result<(), HardeningError> {
        let mut waiting = vec![(outer, first)];
        while let Some((place, repository)) = waiting.pop() {
            for folder in checked_out_in(&place, &repository, self.environment)? {
                // `core.worktree` can make a repository record the folder it lies in.
                if !self.seen.insert(real(&folder)) {
                    continue;
                }
                let place = Place::CheckedOut(folder);
                if let Some(nested) = self.read(&place)? {
                    waiting.push((place, nested));
                }
            }
            if reach == Reach::Kept {
                self.note_kept_by(&place, &repository)?;
            }
        }
        Ok(())
    }

    /// Notes where `repository` keeps the repositories of its submodules.
    fn note_kept_by(
        &mut self,
        place: &Place,
        repository: &ReadRepository,
    ) -> Result<(), HardeningError> {
        if let Some(files) = &repository.files {
            self.seen.insert(real(files.git_dir()));
            self.module_folders.extend(files.module_folders());
        }
        for value in &repository.programs.module_git_dirs {
            let mut git_dir =
                printed_path(value).ok_or(HardeningError::NestedRepositoriesUnread)?;
            if git_dir.is_relative() {
                // `git` takes it from the top of the working tree, which a kept repository has not.
                let top = match place {
                    Place::GitDir(_) => None,
                    _ => rev_parse_path(place, self.environment, &["--show-toplevel"])?,
                };
                git_dir = top
                    .ok_or(HardeningError::NestedRepositoriesUnread)?
                    .join(git_dir);
            }
            self.named_git_dirs.push(git_dir);
        }
        Ok(())
    }

    /// The repositories kept for submodules, at any depth, as a submodule's name may hold `/`.
    fn read_kept(&mut self) -> Result<(), HardeningError> {
        let mut walked = HashSet::new();
        loop {
            if let Some(git_dir) = self.named_git_dirs.pop() {
                self.read_kept_repository(&git_dir)?;
            } else if let Some(folder) = self.module_folders.pop() {
                let listing = match fs::read_dir(&folder) {
                    Ok(listing) => listing,
                    Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
                    Err(_) => return Err(HardeningError::NestedRepositoriesUnread),
                };
                Budget::take(&mut self.budget.module_folders, self.budget.until)?;
                if !walked.insert(real(&folder)) {
                    continue;
                }
                for entry in listing {
                    let path = entry
                        .map_err(|_| HardeningError::NestedRepositoriesUnread)?
                        .path();
                    // `git` refuses a submodule kept inside another one's repository, so only the
                    // folder where that one keeps its own is looked through.
                    if path.is_dir() && !self.read_kept_repository(&path)? {
                        self.module_folders.push(path);
                    }
                }
            } else {
                return Ok(());
            }
        }
    }

    /// Whether `git_dir` is a repository, which is then read unless it was already.
    fn read_kept_repository(&mut self, git_dir: &Path) -> Result<bool, HardeningError> {
        if fs::symlink_metadata(git_dir.join("HEAD")).is_err() {
            return Ok(false);
        }
        if !self.seen.insert(real(git_dir)) {
            return Ok(true);
        }
        let place = Place::GitDir(git_dir.to_path_buf());
        let Some(kept) = self.read(&place)? else {
            return Ok(false);
        };
        self.note_kept_by(&place, &kept)?;
        Ok(true)
    }
}

/// The folder as a person would look for it from `cwd`.
fn shown_below(cwd: &Path, folder: &Path) -> String {
    let (cwd, folder) = (real(cwd), real(folder));
    folder
        .strip_prefix(&cwd)
        .unwrap_or(&folder)
        .to_string_lossy()
        .replace('\\', "/")
}

/// The folders of `place` that hold a checked-out repository recorded in its index, which are the
/// ones `git` enters. `git submodule` is not asked: a repository recorded without it is entered
/// too, and that command runs programs of its own.
fn checked_out_in(
    place: &Place,
    repository: &ReadRepository,
    environment: &Environment,
) -> Result<Vec<PathBuf>, HardeningError> {
    if repository.files.is_none() {
        return Ok(Vec::new());
    }
    let recorded = recorded_in(place, repository, environment)?;
    Ok(recorded
        .iter()
        .filter(|folder| {
            let is_folder = fs::symlink_metadata(folder).is_ok_and(|found| found.is_dir());
            is_folder && fs::symlink_metadata(folder.join(".git")).is_ok()
        })
        .cloned()
        .collect())
}

type Recorded = HashMap<Place, (Watched, Arc<Vec<PathBuf>>)>;

fn kept() -> &'static Mutex<Recorded> {
    static KEPT: OnceLock<Mutex<Recorded>> = OnceLock::new();
    KEPT.get_or_init(Mutex::default)
}

/// Every folder the index of `place` records as a repository, from the last read when the index and
/// the config, which may move the working tree, are as they were then.
fn recorded_in(
    place: &Place,
    repository: &ReadRepository,
    environment: &Environment,
) -> Result<Arc<Vec<PathBuf>>, HardeningError> {
    let stamps = repository
        .lasting_files()
        .map(|files| files.config_and_index_stamps());
    if let (Some(now), Ok(all)) = (&stamps, kept().lock())
        && let Some((_, folders)) = all.get(place).filter(|(then, _)| then == now)
    {
        return Ok(Arc::clone(folders));
    }
    let records_none = repository
        .lasting_files()
        .is_some_and(|files| files.index_records_no_repository());
    let read = if records_none {
        Some(Vec::new())
    } else {
        read_recorded(place, environment)?
    };
    let Some(folders) = read.map(Arc::new) else {
        return Ok(Arc::default());
    };
    if let (Some(stamps), Ok(mut all)) = (stamps, kept().lock())
        && stamps.is_settled()
    {
        all.insert(place.clone(), (stamps, Arc::clone(&folders)));
    }
    Ok(folders)
}

/// `None` when there was no `git` to say so.
fn read_recorded(
    place: &Place,
    environment: &Environment,
) -> Result<Option<Vec<PathBuf>>, HardeningError> {
    // The whole index from a folder anywhere below the top, named from the top. The one pathspec
    // is this crate's own, so it runs without the literal-pathspecs flag.
    let args = ["ls-files", "--stage", "-z", "--full-name", "--", ":/"];
    let read = pre_read(place, environment, &args, |stdout| {
        recorded_repositories(stdout, NESTED_LIMIT)
    })?;
    let Some(read) = read else {
        return Ok(None);
    };
    if read.code != 0 {
        return Err(HardeningError::NestedRepositoriesUnread);
    }
    if read.output.is_empty() {
        return Ok(Some(Vec::new()));
    }
    let top = rev_parse_path(place, environment, &["--show-toplevel"])?
        .ok_or(HardeningError::NestedRepositoriesUnread)?;
    read.output
        .iter()
        .map(|path| {
            printed_path(path)
                .map(|path| top.join(path))
                .ok_or(HardeningError::NestedRepositoriesUnread)
        })
        .collect::<Result<_, _>>()
        .map(Some)
}

/// The paths `git ls-files --stage -z` prints with the mode of a recorded repository, and whether
/// there are more than `limit`. A large index passes through without being held.
fn recorded_repositories(printed: impl Read, limit: usize) -> (Vec<Vec<u8>>, bool) {
    let mut printed = BufReader::new(printed);
    let mut paths: Vec<Vec<u8>> = Vec::new();
    let mut entry = Vec::new();
    loop {
        entry.clear();
        match printed.read_until(0, &mut entry) {
            Ok(0) | Err(_) => return (paths, false),
            Ok(_) => {}
        }
        // `<mode> <object> <stage> TAB <path> NUL`.
        let entry = entry.strip_suffix(&[0]).unwrap_or(&entry);
        let mut parts = entry.splitn(2, |byte| *byte == b' ');
        let mode = parts
            .next()
            .and_then(|mode| std::str::from_utf8(mode).ok())
            .and_then(|mode| u32::from_str_radix(mode, 8).ok());
        let rest = parts.next().unwrap_or_default();
        let Some(tab) = rest.iter().position(|byte| *byte == b'\t') else {
            continue;
        };
        if !mode.is_some_and(is_repository_mode) {
            continue;
        }
        let path = rest.get(tab + 1..).unwrap_or_default();
        // An unmerged entry is printed once per side.
        if paths.last().is_some_and(|last| last == path) {
            continue;
        }
        if paths.len() == limit {
            return (paths, true);
        }
        paths.push(path.to_vec());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const OBJECT: &str = "0123456789012345678901234567890123456789";

    /// As for a config: two writes can share a stamp, so an index written just now is read again.
    #[test]
    fn what_an_index_written_just_now_records_is_not_kept() {
        let folder = tempfile::tempdir().expect("folder");
        let repo = folder.path();
        for args in [
            vec!["init", "-q"],
            vec!["update-index", "--force-write-index"],
        ] {
            let done = std::process::Command::new("git")
                .args(&args)
                .current_dir(repo)
                .status();
            assert!(done.expect("git").success(), "{args:?}");
        }
        let settle = |file: &str| {
            let long_ago = std::time::SystemTime::now() - Duration::from_secs(60);
            std::fs::File::options()
                .append(true)
                .open(repo.join(file))
                .and_then(|file| file.set_modified(long_ago))
                .expect("old file");
        };
        settle(".git/config");
        let environment: Vec<_> = std::env::vars_os().collect();
        let place = Place::Around(repo.to_path_buf());
        let is_kept = || {
            let repository = ReadRepository::at(&place, &environment).expect("config");
            recorded_in(&place, &repository, &environment).expect("index");
            kept().lock().expect("lock").contains_key(&place)
        };
        assert!(!is_kept());
        settle(".git/index");
        assert!(is_kept());
    }

    #[test]
    fn only_entries_with_the_mode_of_a_repository_are_paths() {
        let printed = format!(
            "100644 {OBJECT} 0\t160000 a\0360755 {OBJECT} 0\tvendor/a b\0160000 {OBJECT} 1\tc\0160000 {OBJECT} 2\tc\0"
        );
        let (paths, over) = recorded_repositories(printed.as_bytes(), 2);
        assert_eq!(paths, [b"vendor/a b".to_vec(), b"c".to_vec()]);
        assert!(!over);
        assert!(recorded_repositories(printed.as_bytes(), 1).1);
    }
}
