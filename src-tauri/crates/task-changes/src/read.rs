use std::collections::{HashMap, HashSet};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use atlas_contract::Count;
use confined_files::{FileStamp, is_same_folder, real_path};
use hardened_git::OperationInProgress;

use crate::answer::{Extent, How, Kind, Landed, Lines, NotCounted, NotRead, Total};
use crate::attributes::Attributes;
use crate::base::{BaseKey, Bases};
use crate::differences::{
    Difference, Differences, difference_of_untracked, differences, not_counted, unchanged,
};
use crate::filters::Filters;
use crate::git::{Git, Limits, NoAnswer};
use crate::kinds::kind_of;
use crate::listing::{Listing, Nests, NewNames};
use crate::new_files::NewFiles;
use crate::unchanged::{Proof, State};

/// The most files compared one by one: those taken out of Git that still stand on disk.
const ONE_BY_ONE: usize = 20;

pub struct Request<'a> {
    /// What Git starts from.
    pub environment: Vec<(OsString, OsString)>,
    /// The Git folder that all worktrees of the repository share.
    pub shared: &'a Path,
    /// The full names the main branch has: here, and as last fetched.
    pub main_line: &'a [String],
    pub tasks: &'a [Asked],
    /// Whether a path names a file that may hold a secret.
    pub holds_secret: &'a dyn Fn(&str) -> bool,
    pub limits: Limits,
}

#[derive(Debug, Clone)]
pub struct Asked {
    pub task: String,
    pub worktree: Result<Worktree, NotRead>,
}

#[derive(Debug, Clone)]
pub struct Worktree {
    pub folder: PathBuf,
    /// The commit the branch was made at, where that is known.
    pub began_at: Option<String>,
    /// The commit the changes are counted from, where that is known for sure. The log of a folder somebody
    /// always works in does not tell where one work of many began.
    pub counted_from: Option<String>,
}

impl Worktree {
    /// One of which nothing but its folder is known.
    pub fn at(folder: PathBuf) -> Self {
        Self {
            folder,
            began_at: None,
            counted_from: None,
        }
    }
}

pub struct Outcome {
    /// In the order they were asked.
    pub tasks: Vec<(String, Result<Arc<Changes>, NotRead>)>,
    /// How often Git was started for this question, beside what `hardened-git` asks first.
    pub git_runs: usize,
}

/// What one task changed. No text of a file is in it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Changes {
    pub since: String,
    pub total: Total,
    /// `None` where Git did not list every one of them.
    pub uncommitted: Option<Count>,
    pub landed: Landed,
    /// `AtLeast` where the task may have changed files that `files` does not name.
    pub names: Extent,
    /// The one last changed on disk first, those gone from it at the end.
    pub files: Vec<FileChange>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileChange {
    pub path: String,
    pub how: How,
    pub lines: Lines,
    pub kind: Kind,
    /// Milliseconds since 1970.
    pub changed_at: Option<i64>,
    /// The last commit has it as it is on disk.
    pub is_committed: bool,
}

impl Changes {
    /// Whether time ran out over some of it.
    fn is_late(&self, names: NewNames) -> bool {
        let late = not_counted(NotCounted::Late);
        names == NewNames::LeftOut || self.files.iter().any(|file| file.lines == late)
    }
}

impl FileChange {
    /// The name it has, then the one it had.
    pub fn names(&self) -> impl Iterator<Item = &str> {
        std::iter::once(self.path.as_str()).chain(name_before(&self.how))
    }
}

fn name_before(how: &How) -> Option<&str> {
    match how {
        How::Renamed { before } => Some(before),
        How::New | How::Edited | How::Deleted => None,
    }
}

/// What the last questions found, for the worktrees that are still as they were.
#[derive(Default)]
pub struct Kept {
    worktrees: HashMap<String, KeptWorktree>,
    questions: u64,
}

#[derive(Default)]
struct KeptWorktree {
    /// The question that last read it; 0 for none.
    read_by: u64,
    bases: Option<(BaseKey, Bases)>,
    read: Option<KeptRead>,
}

struct KeptRead {
    bases: Bases,
    state: State,
    proof: Proof,
    changes: Arc<Changes>,
}

/// Reads each task, the one that waited longest first, so that one out of time comes first next time.
pub fn read(request: &Request<'_>, kept: &mut Kept) -> Outcome {
    let git = Git::new(request.environment.clone(), request.limits);
    let is_asked = |task: &String| request.tasks.iter().any(|asked| asked.task == *task);
    kept.worktrees.retain(|task, _| is_asked(task));
    kept.questions += 1;
    let question = kept.questions;
    let read_by = |asked: &Asked| {
        let worktree = kept.worktrees.get(&asked.task);
        worktree.map_or(0, |worktree| worktree.read_by)
    };
    let mut order: Vec<usize> = (0..request.tasks.len()).collect();
    order.sort_by_cached_key(|at| request.tasks.get(*at).map(read_by));
    let mut main_tips = None;
    let mut found: Vec<Option<Result<Arc<Changes>, NotRead>>> = vec![None; request.tasks.len()];
    for at in order {
        let (Some(asked), Some(place)) = (request.tasks.get(at), found.get_mut(at)) else {
            continue;
        };
        let worktree = match &asked.worktree {
            Ok(worktree) => worktree,
            Err(why) => {
                *place = Some(Err(*why));
                continue;
            }
        };
        if git.is_out_of_time() {
            *place = Some(Err(NotRead::Late));
            continue;
        }
        let kept = kept.worktrees.entry(asked.task.clone()).or_default();
        kept.read_by = question;
        let one = Reading {
            request,
            git: &git,
            worktree,
        };
        *place = Some(one.changes(kept, &mut main_tips));
    }
    let tasks = request.tasks.iter().zip(found);
    let tasks = tasks.map(|(asked, found)| {
        let found = found.unwrap_or(Err(NotRead::Unreadable));
        (asked.task.clone(), found)
    });
    Outcome {
        tasks: tasks.collect(),
        git_runs: git.runs(),
    }
}

impl From<NoAnswer> for NotRead {
    fn from(why: NoAnswer) -> Self {
        match why {
            NoAnswer::TooMuch => Self::Late,
            NoAnswer::Refused => Self::Unreadable,
        }
    }
}

struct Reading<'a> {
    request: &'a Request<'a>,
    git: &'a Git,
    worktree: &'a Worktree,
}

impl Reading<'_> {
    fn changes(
        &self,
        kept: &mut KeptWorktree,
        main_tips: &mut Option<Vec<String>>,
    ) -> Result<Arc<Changes>, NotRead> {
        let (git, folder) = (self.git, self.worktree.folder.as_path());
        let own = self.own_git_folder()?;
        refuse_in_the_middle(&own)?;
        let filters = Filters::named_in(git, folder)?;
        let listing = Listing::of(git, folder, &filters)?;
        let bases = self.bases(kept, &listing, main_tips)?;
        if bases.commits.is_empty() {
            return Err(NotRead::NoStart);
        }
        let (state, proof) = State::now(folder, &listing, self.request.limits.files);
        if let Some(read) = &kept.read
            && read.state == state
            && read.proof == Proof::Proves
            && read.bases == bases
        {
            return Ok(Arc::clone(&read.changes));
        }
        let changes = Arc::new(self.compared(&bases, &listing, &filters)?);
        // A rebase or a merge that began meanwhile put other files there.
        refuse_in_the_middle(&own)?;
        // One that ran out of time is not what an unchanged worktree has.
        kept.read = (!changes.is_late(listing.names)).then(|| KeptRead {
            bases,
            state,
            proof,
            changes: Arc::clone(&changes),
        });
        Ok(changes)
    }

    fn bases(
        &self,
        kept: &mut KeptWorktree,
        listing: &Listing,
        main_tips: &mut Option<Vec<String>>,
    ) -> Result<Bases, NotRead> {
        if let Some(commit) = &self.worktree.counted_from {
            return Ok(Bases {
                commits: vec![commit.clone()],
                may_hide_own_work: false,
                landed: Landed::NotSeen,
            });
        }
        let main_tips = match main_tips {
            Some(tips) => tips,
            None => main_tips.insert(self.main_tips()?),
        };
        let key = BaseKey {
            head: listing.head.clone().ok_or(NotRead::NoStart)?,
            branch: listing.branch.clone(),
            began_at: self.worktree.began_at.clone(),
            main_tips: main_tips.clone(),
        };
        if let Some((known, bases)) = &kept.bases
            && *known == key
        {
            return Ok(bases.clone());
        }
        let bases = key.bases(self.git, &self.worktree.folder)?;
        kept.bases = Some((key, bases.clone()));
        Ok(bases)
    }

    /// The worktree's own Git folder. Git run in a folder that another repository took over would
    /// answer for that one, and where the `.git` file names a Git folder of other settings, for
    /// whatever folder `core.worktree` says there.
    fn own_git_folder(&self) -> Result<PathBuf, NotRead> {
        let asked = [
            "rev-parse",
            "--path-format=absolute",
            "--git-dir",
            "--git-common-dir",
            "--show-toplevel",
        ];
        let folders = self.git.lines(&self.worktree.folder, &asked)?;
        let [own, shared, top] = folders.as_slice() else {
            return Err(NotRead::Unreadable);
        };
        let is_of_the_repository = real_path(Path::new(shared))
            .and_then(|shared| Ok(shared == real_path(self.request.shared)?))
            .unwrap_or(false);
        let is_the_tasks = is_same_folder(Path::new(top), &self.worktree.folder);
        if !is_of_the_repository || !is_the_tasks {
            return Err(NotRead::Unreadable);
        }
        Ok(PathBuf::from(own))
    }

    fn main_tips(&self) -> Result<Vec<String>, NoAnswer> {
        if self.request.main_line.is_empty() {
            return Ok(Vec::new());
        }
        let mut asked = vec!["for-each-ref", "--format=%(refname) %(objectname)"];
        asked.extend(self.request.main_line.iter().map(String::as_str));
        let listed = self.git.lines(&self.worktree.folder, &asked)?;
        let tip_of = |name: &String| {
            let mut rows = listed.iter().filter_map(|row| row.split_once(' '));
            rows.find(|(listed, _)| listed == name)
                .map(|(_, tip)| tip.to_string())
        };
        let mut tips: Vec<String> = Vec::new();
        for tip in self.request.main_line.iter().filter_map(tip_of) {
            if !tips.contains(&tip) {
                tips.push(tip);
            }
        }
        Ok(tips)
    }

    fn compared(
        &self,
        bases: &Bases,
        listing: &Listing,
        filters: &Filters,
    ) -> Result<Changes, NotRead> {
        let (base, others) = bases.commits.split_first().ok_or(NotRead::NoStart)?;
        let (git, folder, limits) = (self.git, &*self.worktree.folder, self.request.limits);
        let mut found = differences(git, folder, base, filters)?;
        let from_others = others
            .iter()
            .map(|other| differences(git, folder, other, filters));
        let from_others: Vec<Differences> = from_others.collect::<Result<_, _>>()?;
        found.retain(|path, _| from_others.iter().all(|other| other.contains_key(path)));
        let names = found.keys().chain(&listing.new).map(String::as_str);
        let attributes = Attributes::of(git, folder, names.take(limits.files), filters)?;
        let staged = listing.staged_blobs();
        let found_before = found.len();
        found.retain(|path, difference| {
            let is_known = |difference: &Difference| difference.is_known(staged.get(&**path));
            !attributes.filtered.contains(path)
                || (is_known(difference)
                    && from_others
                        .iter()
                        .filter_map(|other| other.get(path))
                        .all(is_known))
        });
        let mut left_out = found_before - found.len();
        let mut new_files =
            NewFiles::below(folder, limits.bytes_of_new_files).map_err(|_| NotRead::Unreadable)?;
        let mut one_by_one = 0;
        for path in listing.new.iter().take(limits.files) {
            // `git rm --cached` leaves the file: it is edited then, and not gone.
            let was_there = found
                .get(path)
                .is_some_and(|difference| difference.how == How::Deleted);
            if was_there && attributes.filtered.contains(path) {
                found.remove(path);
                left_out += 1;
                continue;
            }
            let lines = if let Some(why) = self.kept_from_reading(path, None, &attributes) {
                not_counted(why)
            } else if attributes.never_compared.contains(path) {
                Lines::Binary
            } else if git.is_out_of_time() {
                not_counted(NotCounted::Late)
            } else if !was_there {
                new_files.lines_of(path)
            } else if one_by_one < ONE_BY_ONE {
                one_by_one += 1;
                difference_of_untracked(git, folder, base, path, filters)
            } else {
                not_counted(NotCounted::TooLarge)
            };
            if was_there && lines == unchanged() {
                found.remove(path);
                continue;
            }
            let how = if was_there { How::Edited } else { How::New };
            let difference = Difference {
                how,
                lines,
                base_blob: None,
                staged_blob: None,
            };
            found.insert(path.clone(), difference);
        }
        let past = listing.new.len().saturating_sub(limits.files)
            + found.len().saturating_sub(limits.files);
        let uncommitted = listing.uncommitted.iter().map(|file| &file.path);
        let uncommitted: HashSet<&String> = uncommitted.chain(&listing.new).collect();
        let files = found.into_iter().take(limits.files);
        let files = files.map(|(path, Difference { how, lines, .. })| {
            let withheld = self.kept_from_reading(&path, name_before(&how), &attributes);
            let stamp = match how {
                How::Deleted => None,
                _ => FileStamp::of_name(&folder.join(&path)).ok(),
            };
            FileChange {
                kind: kind_of(&path),
                lines: withheld.map_or(lines, not_counted),
                changed_at: stamp.map(FileStamp::modified_whole_milliseconds),
                is_committed: !uncommitted.contains(&path),
                path,
                how,
            }
        });
        let mut files: Vec<FileChange> = files.collect();
        files.sort_by(|one, other| {
            let by_time = other.changed_at.cmp(&one.changed_at);
            by_time.then_with(|| one.path.cmp(&other.path))
        });
        let names_all = past == 0
            && left_out == 0
            && !bases.may_hide_own_work
            && listing.names == NewNames::Listed;
        let is_whole = names_all && listing.nests == Nests::Nothing;
        Ok(Changes {
            since: base.clone(),
            total: total_of(&files, past, is_whole),
            uncommitted: how_many(folder, &uncommitted, listing, &attributes),
            landed: bases.landed,
            names: extent_of(names_all),
            files,
        })
    }

    fn kept_from_reading(
        &self,
        path: &str,
        before: Option<&str>,
        attributes: &Attributes,
    ) -> Option<NotCounted> {
        if [Some(path), before]
            .into_iter()
            .flatten()
            .any(self.request.holds_secret)
        {
            return Some(NotCounted::SecretName);
        }
        let is_filtered = attributes.filtered.contains(path);
        is_filtered.then_some(NotCounted::Filter)
    }
}

/// `None` where the listing may lack some of them, or name one that only a filter could tell to be unchanged.
fn how_many(
    folder: &Path,
    uncommitted: &HashSet<&String>,
    listing: &Listing,
    attributes: &Attributes,
) -> Option<Count> {
    let is_filtered = |path: &&String| attributes.filtered.contains(*path);
    let has_submodules = FileStamp::of_name(&folder.join(".gitmodules")).is_ok();
    let is_whole = listing.names == NewNames::Listed
        && listing.nests == Nests::Nothing
        && !has_submodules
        && !uncommitted.iter().any(is_filtered);
    is_whole.then(|| Count::of(uncommitted.len() as u64))
}

const fn extent_of(is_whole: bool) -> Extent {
    if is_whole {
        Extent::Whole
    } else {
        Extent::AtLeast
    }
}

/// `past` files are known by name alone.
fn total_of(files: &[FileChange], past: usize, is_whole: bool) -> Total {
    let (mut all_added, mut all_removed) = (0u64, 0u64);
    for file in files {
        if let Lines::Counted { added, removed } = file.lines {
            all_added += added.get();
            all_removed += removed.get();
        }
    }
    let count = u64::try_from(files.len() + past).unwrap_or(u64::MAX);
    Total {
        files: Count::of(count),
        added: Count::of(all_added),
        removed: Count::of(all_removed),
        extent: extent_of(is_whole),
    }
}

/// A pick, a revert and mailed patches add to the branch as it stands, so they count as any edit.
fn refuse_in_the_middle(own_git_folder: &Path) -> Result<(), NotRead> {
    match OperationInProgress::in_git_dir(own_git_folder) {
        Some(OperationInProgress::Rebase) => Err(NotRead::Rebasing),
        Some(OperationInProgress::Merge) => Err(NotRead::Merging),
        Some(OperationInProgress::Bisect) => Err(NotRead::Bisecting),
        Some(
            OperationInProgress::CherryPick
            | OperationInProgress::Revert
            | OperationInProgress::Patches,
        )
        | None => Ok(()),
    }
}
