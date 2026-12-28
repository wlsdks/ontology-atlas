//! Edits `git status` does not show, because Git was told to assume the file unchanged
//! (`git update-index --assume-unchanged`). It does not look at such a file to compare, and still
//! stores it in a commit and writes over it in a reset.

use std::collections::BTreeSet;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, SystemTime};

use super::classify::first_nonempty_line;
use super::held_files::{folders_of, path_of, readable};
use super::runner::{file_names, run_git, run_git_on_index};
use atlas_contract::coded_error::coded;

/// The files below `pathspec` that Git assumes unchanged and that are not what the index has, one
/// that is gone included. A file left out of the checkout (`--skip-worktree`) is not one: no command
/// here reads or writes it.
///
/// Asked of Git with a copy of the index in which these files have no mark, so that a filter, a link
/// or a mode counts as it does for a commit, and the person's marks stay. The question is a `diff`:
/// it stores nothing, so no file that only the repository filters stops it.
pub fn unseen_edits(repo_root: &Path, pathspec: &str) -> Result<Vec<Vec<u8>>, String> {
    unseen_among(repo_root, pathspec, &marked_names(repo_root, pathspec)?)
}

/// Where the texts of the [`unseen_edits`] lie that Git would take away by putting the committed files
/// back. A folder in a file's place ends in `/`. Left out are one that is gone, and another repository,
/// which Git leaves alone.
pub fn unseen_texts(top: &Path) -> Result<Vec<Vec<u8>>, String> {
    let mut texts = BTreeSet::new();
    let mut folders = Vec::new();
    for name in unseen_edits(top, ".")? {
        match fs::symlink_metadata(top.join(path_of(&name))) {
            Ok(stands) if stands.is_dir() => folders.push(name),
            Ok(_) => {
                texts.insert(name);
            }
            Err(error) if error.kind() == ErrorKind::NotFound => {}
            // A file stands where one of its folders was.
            Err(error) if error.kind() == ErrorKind::NotADirectory => {
                let is_file = |above: &&[u8]| {
                    fs::symlink_metadata(top.join(path_of(above))).is_ok_and(|it| !it.is_dir())
                };
                texts.extend(folders_of(&name).find(is_file).map(<[u8]>::to_vec));
            }
            Err(error) => {
                let name = readable(&name);
                return Err(coded("git-command-failed", format!("{name}: {error}")));
            }
        }
    }
    if !folders.is_empty() {
        // `<mode> <id> <stage>`, a tab, and the name.
        let held = file_names(top, &["ls-files", "-s", "-z"])?;
        let repositories: BTreeSet<_> = held
            .iter()
            .filter(|entry| entry.starts_with(b"160000 "))
            .filter_map(|entry| entry.splitn(2, |byte| *byte == b'\t').nth(1))
            .collect();
        folders.retain(|name| !repositories.contains(&name[..]));
        texts.extend(folders.iter().map(|name| [name, &b"/"[..]].concat()));
    }
    Ok(texts.into_iter().collect())
}

/// Each name of the index below `pathspec`, behind the letter Git marks it with and a space.
pub fn marked_names(repo_root: &Path, pathspec: &str) -> Result<Vec<Vec<u8>>, String> {
    file_names(repo_root, &["ls-files", "-v", "-z", "--", pathspec])
}

/// As [`unseen_edits`], where the [`marked_names`] are read already.
pub fn unseen_among(
    repo_root: &Path,
    pathspec: &str,
    marked_names: &[Vec<u8>],
) -> Result<Vec<Vec<u8>>, String> {
    let mut assumed = assumed(marked_names);
    if assumed.is_empty() {
        return Ok(assumed);
    }
    let copy = IndexCopy::of(repo_root)?;
    let names = assumed.iter().flat_map(|name| [name, &b"\0"[..]].concat());
    let names: Vec<u8> = names.collect();
    let unmark = ["update-index", "--no-assume-unchanged", "-z", "--stdin"];
    // Git reads the content of each file as new as the index: of none here, since it would stop at
    // one that only the repository filters, and of all of them below, as it does for a commit.
    copy.set_time(SystemTime::now() + YEAR)?;
    copy.answer(repo_root, &unmark, &names)?;
    copy.set_time(copy.time)?;
    let compare = ["diff", "--name-only", "--no-renames"];
    let each = ["--ignore-submodules=dirty"];
    let below = ["-z", "--", pathspec];
    let differ = copy.answer(repo_root, &[&compare[..], &each, &below].concat(), &[])?;
    let differ: BTreeSet<_> = differ.split(|byte| *byte == 0).collect();
    assumed.retain(|name| differ.contains(name.as_slice()));
    Ok(assumed)
}

/// The names that are assumed unchanged and in the checkout.
fn assumed(marked_names: &[Vec<u8>]) -> Vec<Vec<u8>> {
    marked_names
        .iter()
        .filter_map(|name| name.strip_prefix(b"h "))
        .map(<[u8]>::to_vec)
        .collect()
}

const YEAR: Duration = Duration::from_hours(365 * 24);

/// The repository's index in a file of its own beside it, taken away when dropped.
struct IndexCopy {
    path: PathBuf,
    /// As Git spells it from the top of the repository: it cannot read Windows' long `\\?\C:\…`,
    /// and would take the copy for an empty index.
    for_git: PathBuf,
    /// When the index itself was written.
    time: SystemTime,
}

impl IndexCopy {
    fn of(repo_root: &Path) -> Result<Self, String> {
        static MADE: AtomicU32 = AtomicU32::new(0);
        let index = run_git(repo_root, &["rev-parse", "--git-path", "index"])?;
        let index = PathBuf::from(index.stdout.trim());
        let made = MADE.fetch_add(1, Ordering::Relaxed);
        let name = format!("index.atlas-{}-{made}", std::process::id());
        let for_git = index.with_file_name(name);
        let index = repo_root.join(index);
        let time = fs::metadata(&index).and_then(|index| index.modified());
        let copy = Self {
            path: repo_root.join(&for_git),
            for_git,
            time: time.map_err(|error| not_copied(&error))?,
        };
        fs::copy(&index, &copy.path).map_err(|error| not_copied(&error))?;
        Ok(copy)
    }

    fn set_time(&self, time: SystemTime) -> Result<(), String> {
        let copy = fs::File::options().write(true).open(&self.path);
        copy.and_then(|copy| copy.set_modified(time))
            .map_err(|error| not_copied(&error))
    }

    /// What `git` prints when it takes this for the index and reads `stdin`.
    fn answer(&self, repo_root: &Path, args: &[&str], stdin: &[u8]) -> Result<Vec<u8>, String> {
        let output = run_git_on_index(repo_root, args, &self.for_git, stdin)?;
        if output.success() {
            return Ok(output.stdout);
        }
        let said = first_nonempty_line(&output.stderr_text());
        Err(coded("git-command-failed", said.unwrap_or_default()))
    }
}

impl Drop for IndexCopy {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

fn not_copied(error: &std::io::Error) -> String {
    coded("git-command-failed", format!("index: {error}"))
}
