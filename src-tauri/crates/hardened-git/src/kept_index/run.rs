//! One run on a copy of a kept index, and what of it is kept.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::SystemTime;

use super::question::Question;
use super::{Kept, KeptIndex, Worktree, locked};
use crate::direct_read::{IndexRead, read_index, remembered_folders};
use crate::index_copy::{IndexCopy, open_index};
use crate::pre_read::printed_path;
use crate::runner::GitOutput;

/// The `.git` that each folder would hold whose untracked files `git` remembers, while none does.
pub(super) type Remembered = Arc<[PathBuf]>;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Verdict {
    Answered,
    /// `git` may not remember, and does not when asked again.
    AskAgain,
    AskTheRepository,
}

#[derive(Debug)]
pub(crate) struct KeptRun {
    question: Question,
    copy: IndexCopy,
    before: Written,
    /// The second it began in.
    began: u64,
    renewal: u64,
    largest: u64,
    remembered: Option<Remembered>,
    worktree: Arc<Worktree>,
}

impl KeptRun {
    /// A run on a copy, inside `folder`, of the index of `kept`.
    pub(super) fn new(
        question: Question,
        worktree: &Arc<Worktree>,
        renewal: u64,
        index: &KeptIndex,
        folder: &Path,
    ) -> Option<Self> {
        let began = SystemTime::UNIX_EPOCH.elapsed().ok()?.as_secs();
        let copy = IndexCopy::to_be_written(&index.file.path, folder).ok()?;
        let question = match question {
            Question::Status { .. } => Question::Status {
                remembers: index.remembered.is_some(),
            },
            Question::Diff => Question::Diff,
        };
        Some(Self {
            question,
            before: Written::of(&copy.file())?,
            copy,
            began,
            renewal,
            largest: index.file.largest,
            remembered: index.remembered.clone(),
            worktree: Arc::clone(worktree),
        })
    }

    pub(crate) fn question(&self) -> Question {
        self.question
    }

    pub(crate) fn index_for_git(&self) -> PathBuf {
        self.copy.for_git()
    }

    /// Whether `output` is the answer. Keeps what `git` found out for the next question.
    pub(crate) fn end(self, output: &GitOutput) -> Verdict {
        if !output.success() {
            // Of the repository or of what is kept: asked about its own index, `git` says which.
            self.change_kept(|kept| *kept = None);
            return Verdict::AskTheRepository;
        }
        let file = self.copy.file();
        let is_rewritten = Written::of(&file).as_ref() != Some(&self.before);
        // One past the limit is not read either, so it is asked again without that memory.
        let open = is_rewritten.then(|| open_index(&file, self.largest));
        let open = open.and_then(|open| open.ok()?);
        let read = open.as_ref().and_then(|open| read_index(&open.bytes));
        let found = read.as_ref().map(|read| match read.untracked {
            Some(untracked) => remembered_folders(untracked),
            None => Some((Vec::new(), false)),
        });
        let remembered = match &found {
            // Nothing new: what it knew before the run stands.
            None if !is_rewritten => self.remembered.clone(),
            Some(Some((folders, false))) => repositories_in(&self.worktree.root, folders),
            _ => None,
        };
        if self.question == (Question::Status { remembers: true })
            && !remembered.as_deref().is_some_and(hold_none)
        {
            self.change_kept_index(|index| index.remembered = None);
            return Verdict::AskAgain;
        }
        if let (Some(read), Some(Some((folders, _)))) = (read, found)
            && is_past(&self.worktree.root, self.began, &read, &folders)
        {
            self.change_kept_index(|index| {
                if fs::rename(&file, &index.file.path).is_ok() {
                    index.remembered = index.remembered.take().and(remembered);
                    self.worktree.weigh(&index.file);
                }
            });
        }
        Verdict::Answered
    }

    fn change_kept_index(&self, change: impl FnOnce(&mut KeptIndex)) {
        self.change_kept(|kept| {
            if let Some(index) = kept.as_mut().and_then(|kept| kept.index.as_mut()) {
                change(index);
            }
        });
    }

    /// Unless another one was made meanwhile.
    fn change_kept(&self, change: impl FnOnce(&mut Option<Kept>)) {
        let mut kept = locked(&self.worktree.kept);
        if kept
            .as_ref()
            .is_some_and(|kept| kept.renewal == self.renewal)
        {
            change(&mut kept);
        }
    }
}

/// Whether everything `git` wrote down of the working tree `root` had last changed before the second
/// `began`, and lies on the disk of that folder.
#[cfg(unix)]
fn is_past(root: &Path, began: u64, read: &IndexRead<'_>, folders: &[Vec<u8>]) -> bool {
    use rustix::fs::{Access, access};
    use std::os::unix::fs::MetadataExt;
    let is_past = |changed: i64| u64::try_from(changed).is_ok_and(|at| at < began);
    let Ok(device) = fs::symlink_metadata(root).map(|root| root.dev()) else {
        return false;
    };
    // `git` remembers one it may not read as if none were there, and goes on so once it may.
    let is_rule_past = |rule: &Path| {
        fs::symlink_metadata(rule).map_or(true, |found| {
            is_past(found.ctime()) && access(rule, Access::READ_OK).is_ok()
        })
    };
    let is_folder_past = |folder: &Path| {
        fs::symlink_metadata(folder)
            .is_ok_and(|found| found.dev() == device && is_past(found.ctime()))
            && is_rule_past(&folder.join(".gitignore"))
    };
    let is_elsewhere = |folder: &Vec<u8>| {
        let folder = printed_path(folder).map(|folder| fs::symlink_metadata(root.join(folder)));
        folder.is_none_or(|found| found.is_ok_and(|found| found.dev() != device))
    };
    read.last_change < began
        && !read.folders.iter().any(is_elsewhere)
        && is_folder_past(root)
        && folders.iter().all(|folder| {
            printed_path(folder).is_some_and(|folder| is_folder_past(&root.join(folder)))
        })
}

/// Nothing is kept there (`super::rules::keeps_every_change`).
#[cfg(not(unix))]
fn is_past(_: &Path, _: u64, _: &IndexRead<'_>, _: &[Vec<u8>]) -> bool {
    false
}

/// `None` where one of `folders` holds a repository.
fn repositories_in(root: &Path, folders: &[Vec<u8>]) -> Option<Remembered> {
    let at: Option<Remembered> = folders
        .iter()
        .map(|folder| Some(root.join(printed_path(folder)?).join(".git")))
        .collect();
    at.filter(|at| hold_none(at))
}

fn hold_none(at: &[PathBuf]) -> bool {
    at.iter().all(|path| fs::symlink_metadata(path).is_err())
}

/// What moves when `git` writes an index: it puts another file in its place.
#[derive(Debug, PartialEq, Eq)]
struct Written(SystemTime, u64);

impl Written {
    fn of(file: &Path) -> Option<Self> {
        let found = fs::metadata(file).ok()?;
        #[cfg(unix)]
        let identity = std::os::unix::fs::MetadataExt::ino(&found);
        #[cfg(not(unix))]
        let identity = found.len();
        Some(Self(found.modified().ok()?, identity))
    }
}
