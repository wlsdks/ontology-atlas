//! Taking steps back: worked out first, shown, and then written where nothing moved since.

use std::collections::{BTreeMap, HashSet};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use hardened_git::OperationInProgress;

use crate::desk::{Folder, StepDesk, locked};
use crate::files::{FileKind, Stands, put, stands};
use crate::merge::{Merged, merged};
use crate::step::{FileCopy, Step, StepFile, StepId, Untold, What};
use crate::step_log::{MERGES, StepLog, now_ms};

/// What of the steps is taken back at the moment, file by file.
#[derive(Debug, Default)]
pub struct Standing(HashSet<(StepId, String)>);

impl Standing {
    /// `steps` are all of a repository, the oldest first.
    pub fn of(steps: &[Step]) -> Self {
        let mut standing = Self::default();
        for step in steps {
            for file in &step.files {
                if let What::TakenBack { steps: taken } = &step.what {
                    for one in taken {
                        standing.set(steps, *one, &file.path, true);
                    }
                }
            }
        }
        standing
    }

    /// Whoever takes back a taking back brings the step under it here again.
    fn set(&mut self, steps: &[Step], id: StepId, path: &str, is_taken: bool) {
        let Some(step) = steps.iter().find(|step| step.id == id) else {
            return;
        };
        if !step.files.iter().any(|file| file.path == path) {
            return;
        }
        let one = (id, path.to_owned());
        if is_taken {
            self.0.insert(one);
        } else {
            self.0.remove(&one);
        }
        if let What::TakenBack { steps: under } = &step.what {
            for one in under {
                self.set(steps, *one, path, !is_taken);
            }
        }
    }

    pub fn is_taken_back(&self, id: StepId, path: &str) -> bool {
        self.0.contains(&(id, path.to_owned()))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NoPlan {
    /// The folder is gone, or in no repository.
    NoFolder,
    /// A copy could not be read, or a text not be merged.
    NotRead,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WhyLeft {
    /// The same lines, or a binary file, were changed again. By these steps as far as that is known; where
    /// there is none, by the person or by another program.
    ChangedSince { by: Vec<StepId> },
    /// It was too large, or could not be read then.
    NotCopied,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Becomes {
    TakenBack,
    /// Nothing of the steps stands in it any more, or it never came to this folder.
    AsItIs,
    Left(WhyLeft),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlannedFile {
    pub path: String,
    pub becomes: Becomes,
    steps: Vec<StepId>,
    now: Stands,
    next: Stands,
}

impl PlannedFile {
    /// What stands in it and what will. `None` for no file, and for one that is not read.
    pub fn texts(&self) -> (Option<&[u8]>, Option<&[u8]>) {
        (self.now.bytes(), self.next.bytes())
    }

    pub fn is_removed(&self) -> bool {
        self.next == Stands::NoFile
    }

    pub fn is_made_again(&self) -> bool {
        self.now == Stands::NoFile
    }
}

/// What taking steps back does in one worktree. It holds as long as no file of it changes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Plan {
    pub folder: PathBuf,
    /// Sorted by their names.
    pub files: Vec<PlannedFile>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WhyNotTaken {
    NoFolder,
    /// An agent's call may write there at the moment.
    AgentWorks,
    /// A merge, a rebase or their like is not finished there.
    GitIsAtWork,
    /// Nothing could be written down, so nothing was changed.
    NotKept,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TakenFile {
    pub path: String,
    /// It changed, or could not be written, after it was shown. It stands as it stood.
    pub has_moved: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TakenBack {
    /// By which this is taken back in turn. `None` where no file changed, or that was not written down.
    pub step: Option<StepId>,
    pub files: Vec<TakenFile>,
}

impl StepDesk {
    /// What happens in the worktree `top` where the steps `picked` of its repository are taken back there.
    pub fn plan(&self, top: &Path, picked: &HashSet<StepId>) -> Result<Plan, NoPlan> {
        let folder = self.folder(top).ok_or(NoPlan::NoFolder)?;
        let (top, log) = {
            let folder = locked(&folder);
            (folder.top.clone(), Arc::clone(&folder.log))
        };
        let log = locked(&log);
        let standing = Standing::of(&log.steps);
        let mut of_files: BTreeMap<&str, Vec<(&Step, &StepFile)>> = BTreeMap::new();
        for step in log
            .steps
            .iter()
            .rev()
            .filter(|step| picked.contains(&step.id))
        {
            for file in &step.files {
                if !standing.is_taken_back(step.id, &file.path) {
                    let of_file = of_files.entry(&file.path).or_default();
                    of_file.push((step, file));
                }
            }
        }
        let works_out = |(path, steps): (&str, Vec<_>)| {
            self.of_file(&top, &log, &standing, picked, path, &steps)
        };
        let files = of_files.into_iter().map(works_out);
        Ok(Plan {
            files: files.collect::<Result<_, _>>()?,
            folder: top,
        })
    }

    /// `steps` come the newest first.
    fn of_file(
        &self,
        top: &Path,
        log: &StepLog,
        standing: &Standing,
        picked: &HashSet<StepId>,
        path: &str,
        steps: &[(&Step, &StepFile)],
    ) -> Result<PlannedFile, NoPlan> {
        let now = stands(top, path);
        let mut next = now.clone();
        let mut left = None;
        for (step, file) in steps {
            let held =
                |copy: &Option<FileCopy>| log.held(copy.as_ref()).map_err(|_| NoPlan::NotRead);
            let (before, after) = (held(&file.before)?, held(&file.after)?);
            match self.without(&next, &before, &after)? {
                Without::Stands(stands) => next = stands,
                Without::NotCopied => left = Some(WhyLeft::NotCopied),
                Without::ChangedSince => {
                    let later = log.steps.iter().skip_while(|one| one.id != step.id).skip(1);
                    let wrote_too = |one: &&Step| {
                        !picked.contains(&one.id)
                            && one.files.iter().any(|file| file.path == path)
                            && !standing.is_taken_back(one.id, path)
                    };
                    left = Some(WhyLeft::ChangedSince {
                        by: later.filter(wrote_too).map(|one| one.id).collect(),
                    });
                }
            }
            if left.is_some() {
                next.clone_from(&now);
                break;
            }
        }
        Ok(PlannedFile {
            path: path.to_owned(),
            becomes: match left {
                Some(why) => Becomes::Left(why),
                None if next == now => Becomes::AsItIs,
                None => Becomes::TakenBack,
            },
            steps: steps.iter().map(|(step, _)| step.id).collect(),
            now,
            next,
        })
    }

    /// `now` as it would be had the step that led from `before` to `after` not been.
    fn without(&self, now: &Stands, before: &Stands, after: &Stands) -> Result<Without, NoPlan> {
        let is_read = |stands: &&Stands| !matches!(stands, Stands::NotRead { .. });
        if ![now, before, after].iter().all(is_read) {
            return Ok(Without::NotCopied);
        }
        if now == after || now == before {
            return Ok(Without::Stands(before.clone()));
        }
        let (Some((kind, text)), Some((kind_before, old)), Some((kind_after, new))) =
            (now.file(), before.file(), after.file())
        else {
            return Ok(Without::ChangedSince);
        };
        if [kind, kind_before, kind_after].contains(&FileKind::Link) {
            return Ok(Without::ChangedSince);
        }
        let beside = self.settings.folder.join(MERGES);
        let merged = merged(&beside, &(self.settings.environment)(), text, new, old);
        Ok(match merged.map_err(|_| NoPlan::NotRead)? {
            Merged::Whole(bytes) => Without::Stands(Stands::File {
                kind: if kind == kind_after {
                    kind_before
                } else {
                    kind
                },
                bytes,
            }),
            Merged::Conflicts | Merged::NoText => Without::ChangedSince,
        })
    }

    /// Writes what `plan` worked out. A file that changed since then is left as it stands.
    pub fn take_back(&self, plan: &Plan) -> Result<TakenBack, WhyNotTaken> {
        let folder = self.folder(&plan.folder).ok_or(WhyNotTaken::NoFolder)?;
        // Held to the end, so that a call of an agent waits.
        let folder = locked(&folder);
        if folder.is_worked_in() {
            return Err(WhyNotTaken::AgentWorks);
        }
        if OperationInProgress::in_git_dir(&folder.own_git).is_some() {
            return Err(WhyNotTaken::GitIsAtWork);
        }
        let branch = self
            .git(&folder.top)
            .differs()
            .map_err(|_| WhyNotTaken::NoFolder)?
            .branch;
        write(&folder, plan, branch).map_err(|_| WhyNotTaken::NotKept)
    }
}

fn write(folder: &Folder, plan: &Plan, branch: Option<String>) -> io::Result<TakenBack> {
    let mut log = locked(&folder.log);
    let planned = plan
        .files
        .iter()
        .filter(|file| file.becomes == Becomes::TakenBack);
    let mut copied = Vec::new();
    for file in planned {
        let copy = |stands: &Stands| -> io::Result<Option<FileCopy>> {
            let Some((kind, bytes)) = stands.file() else {
                return Ok(None);
            };
            let hash = Some(log.copies.keep(bytes)?);
            Ok(Some(FileCopy { kind, hash }))
        };
        let step_file = StepFile {
            path: file.path.clone(),
            before: copy(&file.now)?,
            after: copy(&file.next)?,
        };
        copied.push((file, step_file));
    }
    log.copies.flush()?;
    let mut written = Vec::new();
    let mut steps = Vec::new();
    let mut files = Vec::new();
    for (file, step_file) in copied {
        let is_written = put(&folder.top, &file.path, &file.now, &file.next).is_ok();
        files.push(TakenFile {
            path: file.path.clone(),
            has_moved: !is_written,
        });
        if is_written {
            written.push(step_file);
            steps.extend(
                file.steps
                    .iter()
                    .filter(|step| !steps.contains(*step))
                    .copied()
                    .collect::<Vec<_>>(),
            );
        }
    }
    if written.is_empty() {
        return Ok(TakenBack { step: None, files });
    }
    let id = StepId::new();
    let added = log.add(Step {
        id,
        what: What::TakenBack { steps },
        folder: folder.top.clone(),
        branch,
        ended_at: now_ms(),
        files: written,
        untold: Untold::default(),
    });
    Ok(TakenBack {
        step: added.is_ok().then_some(id),
        files,
    })
}

enum Without {
    Stands(Stands),
    ChangedSince,
    NotCopied,
}
