//! The files a switch of branches or a returning stash writes, and what stands in their way. All of it
//! is asked of this computer alone: neither act has a remote to reach.

use super::{
    BTreeSet, Changes, HeldFiles, Kind, Path, RAW, REPOSITORY, changes_in, keep_what_is_laid_out,
    look_above, look_at, not_held_in, readable, refusal, run_git_with_input, stands_at,
    unseen_edits,
};
use crate::runner::{LocalRun, run_local};
use shown_changes::held_files::alike;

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
    /// It leaves a file alone that is staged as the other branch has it.
    Switch,
    Stash,
}

/// What differs between two trees, as an act that goes from the one to the other writes it.
pub struct Arriving {
    files: Changes,
    by: ArrivesBy,
}

impl Arriving {
    pub fn between(repo_root: &Path, from: &str, to: &str, by: ArrivesBy) -> Result<Self, String> {
        let mut files = local_changes(repo_root, &[from, to])?;
        keep_what_is_laid_out(repo_root, &mut files)?;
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
        // Only a file that is staged away has nothing to lose to a neighbour.
        let is_kept = |name: &Vec<u8>| staged.get(name).is_none_or(|it| it.kind != Kind::Gone);
        let coming: BTreeSet<Vec<u8>> = self.files.keys().map(|name| alike(name)).collect();
        found.retain(|name| {
            if self.files.contains_key(name) {
                !is_there_already(name)
            } else {
                is_kept(name) && meets(&coming, &alike(name))
            }
        });
        Ok(named(&found))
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

fn local_changes(repo_root: &Path, between: &[&str]) -> Result<Changes, String> {
    let args = [&["diff"], &RAW[..], between, &["--"]].concat();
    changes_in(run_local(repo_root, LocalRun::Read, &args)?)
}

fn named(names: &BTreeSet<Vec<u8>>) -> Vec<String> {
    names.iter().map(|name| readable(name)).collect()
}
