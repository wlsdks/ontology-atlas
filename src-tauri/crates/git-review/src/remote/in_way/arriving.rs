//! The files a switch of branches or a returning stash writes, and what stands in their way. All of it
//! is asked of this computer alone: neither act has a remote to reach.

use super::{
    BTreeSet, Changes, HeldFiles, Kind, Path, RAW, REPOSITORY, changes_in, keep_laid_out_or,
    look_above, look_at, not_held_in, readable, refusal, run_git, run_git_with_input, stands_at,
    unseen_edits,
};
use super::{LINK, Met, already_there};
use crate::runner::{LocalRun, run_local};
use shown_changes::held_files::alike;
use shown_changes::unseen_edits::marked_names;

/// What stands where a file would be written.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Standing {
    /// Files Git holds.
    pub held: BTreeSet<Vec<u8>>,
    /// What Git holds no copy of; a folder ends in `/`.
    pub loose: BTreeSet<Vec<u8>>,
}

/// Which act writes the files.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ArrivesBy {
    /// It leaves a file alone that is staged as the other branch has it. So does a branch that only
    /// moves on.
    Switch,
    Stash,
    /// Of two sides: Git makes none while anything is staged.
    Merge,
}

/// What differs between two trees, as an act that goes from the one to the other writes it.
pub struct Arriving {
    files: Changes,
    by: ArrivesBy,
}

impl Arriving {
    pub fn between(repo_root: &Path, from: &str, to: &str, by: ArrivesBy) -> Result<Self, String> {
        Self::of(repo_root, local_changes(repo_root, &[from, to])?, by)
    }

    pub(super) fn of(repo_root: &Path, mut files: Changes, by: ArrivesBy) -> Result<Self, String> {
        let held = HeldFiles::of(repo_root);
        // Git takes a file outside the sparse patterns for one it laid out where it stands all the same.
        // One that cannot be looked at may stand there.
        let stands = |name: &[u8]| !matches!(stands_at(&held, name), Ok(None));
        keep_laid_out_or(repo_root, &mut files, stands)?;
        Ok(Self { files, by })
    }

    /// The files with uncommitted changes that would be written over, an edit Git was told not to show
    /// among them.
    pub fn over_changes(&self, repo_root: &Path) -> Result<Vec<String>, String> {
        let staged = local_changes(repo_root, &["--cached", "HEAD"])?;
        let on_disk = local_changes(repo_root, &["--ignore-submodules=all", "HEAD"])?;
        let is_there_already = |name: &Vec<u8>| {
            let (Some(comes), Some(has)) = (self.files.get(name), staged.get(name)) else {
                return false;
            };
            self.by == ArrivesBy::Switch && (&comes.id, &comes.mode) == (&has.id, &has.mode)
        };
        // A file that is only missing is written again.
        let edited = on_disk.iter().filter(|(_, it)| it.kind != Kind::Gone);
        let mut found: BTreeSet<Vec<u8>> = staged.keys().cloned().collect();
        found.extend(edited.map(|(name, _)| name.clone()));
        found.extend(unseen_edits(repo_root, ".")?);
        found.extend(self.left_out_and_there(repo_root)?);
        // Only a file that is staged away has nothing to lose to a neighbour.
        let is_kept = |name: &Vec<u8>| staged.get(name).is_none_or(|it| it.kind != Kind::Gone);
        let coming: BTreeSet<Vec<u8>> = self.files.keys().map(|name| alike(name)).collect();
        found.retain(|name| {
            if self.by == ArrivesBy::Merge && staged.contains_key(name) {
                true
            } else if self.files.contains_key(name) {
                !is_there_already(name)
            } else {
                is_kept(name) && meets(&coming, &alike(name))
            }
        });
        Ok(named(&found))
    }

    /// The files with an edit Git was told not to show that would be written over: no stash has it.
    pub fn over_hidden_edits(&self, repo_root: &Path) -> Result<Vec<String>, String> {
        let mut found: BTreeSet<_> = unseen_edits(repo_root, ".")?.into_iter().collect();
        found.extend(self.left_out_and_there(repo_root)?);
        found.retain(|name| self.files.contains_key(name));
        Ok(named(&found))
    }

    /// The files Git was told to leave out of the checkout (`--skip-worktree`) that stand on disk with
    /// another text than the index has: Git shows no change of them.
    fn left_out_and_there(&self, repo_root: &Path) -> Result<Vec<Vec<u8>>, String> {
        let held = HeldFiles::of(repo_root);
        let mut found = Vec::new();
        for name in self.marked(repo_root, |mark| mark.eq_ignore_ascii_case(&b'S'))? {
            let is_file = stands_at(&held, &name)?.is_some_and(|stands| !stands.is_dir());
            if is_file && !has_text_of_index(repo_root, &name)? {
                found.push(name);
            }
        }
        Ok(found)
    }

    /// The files Git was told to pass over (`--assume-unchanged`, `--skip-worktree`).
    pub fn passed_over(&self, repo_root: &Path) -> Result<Vec<String>, String> {
        let marked = self.marked(repo_root, is_passed_over)?;
        Ok(marked.iter().map(|name| readable(name)).collect())
    }

    fn marked(
        &self,
        repo_root: &Path,
        is_meant: impl Fn(u8) -> bool,
    ) -> Result<Vec<Vec<u8>>, String> {
        let mut found = marked(repo_root, is_meant)?;
        found.retain(|name| self.files.contains_key(name));
        Ok(found)
    }

    /// What Git does not hold and would be written over, ignored or not.
    pub fn standing(&self, repo_root: &Path) -> Result<Vec<String>, String> {
        let held = HeldFiles::of(repo_root);
        let mut found = BTreeSet::new();
        for (name, change) in &self.files {
            if change.kind == Kind::Gone {
                continue;
            }
            // Also in the place of a file that is only edited: it may be out of the index, and ignored.
            if look_at(&held, name, change.mode == REPOSITORY, &mut found)?.is_some() {
                found.insert(held.on_disk(name));
            }
        }
        Ok(named(&found))
    }

    /// Of what [stands](Self::standing) there, the ignored files that are what the act writes.
    pub fn there_already(&self, repo_root: &Path) -> Result<Vec<String>, String> {
        let held = HeldFiles::of(repo_root);
        let mut met = Vec::new();
        for (name, change) in &self.files {
            if change.kind == Kind::Gone {
                continue;
            }
            let is_repository = change.mode == REPOSITORY;
            let stands = look_at(&held, name, is_repository, &mut BTreeSet::new())?;
            met.extend(stands.map(|stands| Met {
                name,
                is_link: stands.is_symlink(),
                id: &change.id,
                writes_a_link: change.mode == LINK,
            }));
        }
        let same = already_there(repo_root, &held, &met);
        Ok(same
            .iter()
            .map(|name| readable(&held.on_disk(name)))
            .collect())
    }

    /// How many files it writes or takes away.
    pub fn count(&self) -> usize {
        self.files.len()
    }

    /// The files whose text is not on this computer, as in a clone without all its content. Git would
    /// stop on the way there.
    pub fn not_here(&self, repo_root: &Path) -> Result<Vec<String>, String> {
        let is_written =
            |change: &super::Change| change.kind != Kind::Gone && change.mode != REPOSITORY;
        let written: Vec<_> = self.files.iter().filter(|(_, it)| is_written(it)).collect();
        if written.is_empty() {
            return Ok(Vec::new());
        }
        let ids: String = written
            .iter()
            .flat_map(|(_, it)| [it.id.as_str(), "\n"])
            .collect();
        let asked = run_git_with_input(repo_root, &["cat-file", "--batch-check"], ids.as_bytes())?;
        if !asked.success() {
            return Err(refusal(asked));
        }
        let answers = asked.stdout.split(|byte| *byte == b'\n');
        let missing = written
            .iter()
            .zip(answers)
            .filter(|(_, answer)| answer.ends_with(b" missing"));
        Ok(missing.map(|((name, _), _)| readable(name)).collect())
    }
}

/// The files of the index that Git was told to pass over.
pub fn passed_over(repo_root: &Path) -> Result<BTreeSet<String>, String> {
    let marked = marked(repo_root, is_passed_over)?;
    Ok(marked.iter().map(|name| readable(name)).collect())
}

/// `ls-files -v` writes a small letter for `--assume-unchanged` and an `S` for `--skip-worktree`.
fn is_passed_over(mark: u8) -> bool {
    mark.is_ascii_lowercase() || mark == b'S'
}

fn marked(repo_root: &Path, is_meant: impl Fn(u8) -> bool) -> Result<Vec<Vec<u8>>, String> {
    let names = marked_names(repo_root, ".")?;
    let parted = names
        .iter()
        .filter_map(|line| line.split_first_chunk::<2>());
    let meant = parted.filter(|([mark, _], _)| is_meant(*mark));
    Ok(meant.map(|(_, name)| name.to_vec()).collect())
}

/// Whether the file on disk is what the index has of it.
fn has_text_of_index(repo_root: &Path, name: &[u8]) -> Result<bool, String> {
    let name = readable(name);
    let id = |args: &[&str]| {
        let out = run_git(repo_root, args)?;
        let id = out.stdout.split_whitespace().next().map(String::from);
        Ok::<_, String>(id.filter(|_| out.success))
    };
    let on_disk = id(&["hash-object", "--", &name])?;
    let staged = id(&["ls-files", "--format=%(objectname)", "--", &name])?;
    Ok(on_disk.is_some() && on_disk == staged)
}

/// Whether `name` is one of `coming`, a folder of one, or below one: Git takes a staged file away for
/// any of them without a word. All of them as [`alike`] writes them, since a disk may.
fn meets(coming: &BTreeSet<Vec<u8>>, name: &[u8]) -> bool {
    let ends = name.iter().enumerate().filter(|(_, byte)| **byte == b'/');
    let mut above = ends.filter_map(|(end, _)| name.get(..end));
    let below = [name, b"/"].concat();
    let next = coming.range(below.clone()..).next();
    coming.contains(name)
        || above.any(|folder| coming.contains(folder))
        || next.is_some_and(|first| first.starts_with(&below))
}

/// What is there already of the new files `names`, whoever holds it: `git stash` writes none of them
/// over a file, and the others all the same.
pub fn standing_at(repo_root: &Path, names: &[Vec<u8>]) -> Result<Standing, String> {
    let held = HeldFiles::of(repo_root);
    let mut standing = Standing::default();
    for name in names {
        let mut above = BTreeSet::new();
        if !look_above(&held, name, &mut above)? {
            if above.is_empty() {
                standing.held.insert(name.clone());
            }
            standing.loose.append(&mut above);
            continue;
        }
        match stands_at(&held, name)? {
            None => {}
            Some(stands) if stands.is_dir() => {
                let folder = [held.on_disk(name).as_slice(), b"/"].concat();
                standing.loose.insert(folder);
            }
            Some(_) if held.holds(name)? => {
                standing.held.insert(name.clone());
            }
            Some(_) => {
                standing.loose.insert(held.on_disk(name));
            }
        }
    }
    Ok(standing)
}

/// What stands, held by no index, where the last commit has something else: a folder in the place of a
/// file, a file or a link in the place of a folder, or a file taken out of the index and still there.
/// Git's stash puts the committed file back over it, and either loses it or cannot return it.
pub fn in_place_of_committed(repo_root: &Path) -> Result<Vec<String>, String> {
    let held = HeldFiles::of(repo_root);
    let mut found = BTreeSet::new();
    let on_disk = local_changes(repo_root, &["--ignore-submodules=all", "HEAD"])?;
    for (name, _) in on_disk.iter().filter(|(_, it)| it.kind != Kind::Edited) {
        if !look_above(&held, name, &mut found)? {
            continue;
        }
        match stands_at(&held, name)? {
            Some(stands) if stands.is_dir() => {
                not_held_in(&held, held.on_disk(name), &mut found)?;
            }
            Some(_) if !held.holds(name)? => {
                found.insert(held.on_disk(name));
            }
            _ => {}
        }
    }
    Ok(named(&found))
}

/// The files with something staged.
pub fn staged(repo_root: &Path) -> Result<Vec<String>, String> {
    let staged = local_changes(repo_root, &["--cached", "HEAD"])?;
    Ok(staged.keys().map(|name| readable(name)).collect())
}

/// The tracked files that are not on disk as the last commit has them, submodules aside.
pub fn changed_on_disk(repo_root: &Path) -> Result<Vec<String>, String> {
    let on_disk = local_changes(repo_root, &["--ignore-submodules=all", "HEAD"])?;
    Ok(on_disk.keys().map(|name| readable(name)).collect())
}

pub(super) fn local_changes(repo_root: &Path, between: &[&str]) -> Result<Changes, String> {
    let args = [&["diff"], &RAW[..], between, &["--"]].concat();
    changes_in(run_local(repo_root, LocalRun::Read, &args)?)
}

fn named(names: &BTreeSet<Vec<u8>>) -> Vec<String> {
    names.iter().map(|name| readable(name)).collect()
}
