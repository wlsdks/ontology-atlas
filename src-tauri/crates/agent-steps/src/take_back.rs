//! Taking steps back: worked out first, shown, written down, and then written where nothing moved since.
//!
//! What was taken back is known by the files of the folder, and not by the note of it alone: whoever has Git
//! bring a file back as it was before has the change stand there again.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::SystemTime;

use confined_files::{Durable, FileStamp, remove_left_temporaries};
use hardened_git::{OperationInProgress, each_at_once};

use crate::desk::{Folder, StepDesk, hash_of, locked};
use crate::files::{
    Around, FileKind, Stands, folder_missing, is_spelled_otherwise, is_there, put, rights, stamp,
    stands,
};
use crate::merge::{Merged, merged};
use crate::step::{FileCopy, OfRequest, Step, StepFile, StepId, Untold, What};
use crate::step_log::{MERGES, StepLog, now_ms};

/// Files that are merged or written at the same time.
const AT_ONCE: usize = 4;

/// What of the steps is taken back in one worktree at the moment, file by file.
#[derive(Debug, Default)]
pub struct Standing(BTreeSet<(StepId, String)>);

impl Standing {
    pub const fn nothing() -> Self {
        Self(BTreeSet::new())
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
    /// It holds the text of a file whose name says that it is secret, of which no copy is made. So nobody could
    /// bring it back.
    HoldsASecret,
    /// The disk has one file for this name and another, so taking the one away would take both.
    HasAnotherName,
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
    around: Around,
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
    /// Those that a commit made now would write as they were before, since that is staged.
    pub staged_apart: Vec<String>,
}

impl StepDesk {
    /// What is taken back in the worktree `top`, as its files say. `steps` are all of its repository, the
    /// oldest first.
    pub fn standing(&self, top: &Path, steps: &[Step]) -> Standing {
        let Some(folder) = self.folder(top) else {
            return Standing::default();
        };
        let (top, log) = {
            let folder = locked(&folder);
            (folder.top.clone(), Arc::clone(&folder.log))
        };
        let log = locked(&log);
        self.standing_in(&top, &log, steps)
    }

    fn standing_in(&self, top: &Path, log: &StepLog, steps: &[Step]) -> Standing {
        let mut standing = Standing::default();
        // What was taken back in a worktree that is gone came here with its commits, or never did.
        let mut is_gone: HashMap<&Path, bool> = HashMap::new();
        let concerns = |folder: &Path| folder == top || !is_there(folder);
        let taken: Vec<&Step> = steps
            .iter()
            .filter(|step| matches!(step.what, What::TakenBack { .. }))
            .collect();
        let taken: Vec<&Step> = taken
            .into_iter()
            .filter(|step| {
                *is_gone
                    .entry(&step.folder)
                    .or_insert_with(|| concerns(&step.folder))
            })
            .collect();
        for step in &taken {
            let What::TakenBack { steps: under } = &step.what else {
                continue;
            };
            for file in &step.files {
                for one in under {
                    standing.set(steps, *one, &file.path, true);
                }
            }
        }
        for step in taken.iter().rev() {
            for file in &step.files {
                if !standing.is_taken_back(step.id, &file.path) && !self.is_in_place(top, log, file)
                {
                    standing.set(steps, step.id, &file.path, true);
                }
            }
        }
        standing
    }

    /// Whether what a taking back did to a file still stands in it. Where that cannot be told, it does.
    fn is_in_place(&self, top: &Path, log: &StepLog, file: &StepFile) -> bool {
        let held = |copy: &Option<FileCopy>| log.held(copy.as_ref());
        let (Ok(before), Ok(after)) = (held(&file.before), held(&file.after)) else {
            return true;
        };
        let now = stands(top, &file.path);
        if now == after || now == before {
            return now == after;
        }
        !matches!(self.without(&now, &before, &after), Ok(Without::Stands(next)) if next == now)
    }

    /// What happens in the worktree `top` where the steps `picked` of its repository are taken back there.
    pub fn plan(&self, top: &Path, picked: &HashSet<StepId>) -> Result<Plan, NoPlan> {
        let folder = self.folder(top).ok_or(NoPlan::NoFolder)?;
        let (top, log) = {
            let mut folder = locked(&folder);
            // Somebody may have dropped a stash or deleted a branch since the last call.
            let homes = self.git(&folder.top).homes();
            homes
                .and_then(|homes| self.names_what_went(&mut folder, &homes))
                .map_err(|_| NoPlan::NotRead)?;
            (folder.top.clone(), Arc::clone(&folder.log))
        };
        let log = locked(&log);
        let standing = self.standing_in(&top, &log, &log.steps);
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
        let of_files: Vec<(&str, Vec<_>)> = of_files.into_iter().collect();
        let files = each_at_once(AT_ONCE, &of_files, |(path, steps)| {
            self.of_file(&top, &log, &standing, picked, path, steps)
        });
        let mut files: Vec<PlannedFile> = files.into_iter().collect::<Result<_, _>>()?;
        leaves_files_of_two_names(&top, &mut files);
        drop(log);
        self.leaves_secret_text(&mut locked(&folder), &mut files)?;
        Ok(Plan { files, folder: top })
    }

    /// What an undo changes is copied as it stands, so that it can be brought back.
    fn leaves_secret_text(
        &self,
        folder: &mut Folder,
        files: &mut [PlannedFile],
    ) -> Result<(), NoPlan> {
        let changes = |file: &PlannedFile| file.becomes == Becomes::TakenBack;
        if !files.iter().any(changes) {
            return Ok(());
        }
        let git = self.git(&folder.top);
        let (differs, hidden) = git.shown_and_hidden().map_err(|_| NoPlan::NotRead)?;
        let head = differs.head.as_deref();
        let names = differs.names.iter().cloned();
        let secrets = &mut folder.known.secrets;
        secrets
            .gather(
                &git,
                &self.settings.is_withheld,
                head,
                names,
                &hidden.ignored,
            )
            .map_err(|_| NoPlan::NotRead)?;
        for file in files.iter_mut().filter(|file| changes(file)) {
            let texts = file.texts();
            let texts = [texts.0, texts.1].into_iter().flatten();
            if texts.into_iter().any(|text| secrets.holds(text)) {
                file.next.clone_from(&file.now);
                file.becomes = Becomes::Left(WhyLeft::HoldsASecret);
            }
        }
        Ok(())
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
                    let mut by = Vec::new();
                    for one in later {
                        let wrote = one.files.iter().find(|file| file.path == path);
                        let Some(wrote) = wrote.filter(|_| {
                            !picked.contains(&one.id) && !standing.is_taken_back(one.id, path)
                        }) else {
                            continue;
                        };
                        let (from, to) = (held(&wrote.before)?, held(&wrote.after)?);
                        // From a worktree that is still there it may never have come here.
                        let is_here = one.folder == top
                            || !is_there(&one.folder)
                            || matches!(
                                self.without(&now, &from, &to)?,
                                Without::Stands(next) if next != now
                            );
                        if is_here && self.is_in_the_way((&before, &after), (&from, &to))? {
                            by.push(one.id);
                        }
                    }
                    left = Some(WhyLeft::ChangedSince { by });
                }
            }
            if left.is_some() {
                break;
            }
        }
        if left.is_none() && next != now {
            let by = self.others_who_wrote_it(top, log, standing, picked, steps);
            left = (!by.is_empty()).then_some(WhyLeft::ChangedSince { by });
        }
        if left.is_some() {
            next.clone_from(&now);
        }
        let oldest = steps.last().map(|(_, file)| *file);
        Ok(PlannedFile {
            around: Around {
                rights: oldest.and_then(|file| file.rights),
                made_folder: oldest.and_then(|file| file.made_folder.clone()),
            },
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

    /// The steps of others that left the very text of `steps` in another worktree, where the work of both may
    /// have come to `top`. To take the one out there would take out the other.
    fn others_who_wrote_it(
        &self,
        top: &Path,
        log: &StepLog,
        standing: &Standing,
        picked: &HashSet<StepId>,
        steps: &[(&Step, &StepFile)],
    ) -> Vec<StepId> {
        let mut others = BTreeSet::new();
        for (step, file) in steps {
            let (hash, whose) = (
                hash_of(file.after.as_ref()),
                step.of().map(OfRequest::whose),
            );
            let is_same = |one: &&StepFile| one.path == file.path;
            let is_told_twice = || {
                let own = log.steps.iter().filter(|one| {
                    one.folder == step.folder && one.of().map(OfRequest::whose) == whose
                });
                let mut own = own.flat_map(|one| one.files.iter().filter(is_same));
                own.any(|one| one.is_elsewhere_too && hash_of(one.after.as_ref()) == hash)
            };
            if step.folder == top || hash.is_none() || !is_told_twice() {
                continue;
            }
            let is_other = |one: &&Step| {
                let holds_it = |file: &StepFile| {
                    hash_of(file.after.as_ref()) == hash || hash_of(file.before.as_ref()) == hash
                };
                one.folder != step.folder
                    && one.of().is_some_and(|of| Some(of.whose()) != whose)
                    && !picked.contains(&one.id)
                    && !standing.is_taken_back(one.id, &file.path)
                    && one.files.iter().filter(is_same).any(holds_it)
            };
            for other in log.steps.iter().filter(is_other) {
                let is_out = is_there(&other.folder)
                    && self
                        .standing_in(&other.folder, log, &log.steps)
                        .is_taken_back(other.id, &file.path);
                if !is_out {
                    others.insert(other.id);
                }
            }
        }
        others.into_iter().collect()
    }

    /// Whether the change `other` is why `step` cannot be taken back: that would have gone before it, and does
    /// not after.
    fn is_in_the_way(
        &self,
        step: (&Stands, &Stands),
        other: (&Stands, &Stands),
    ) -> Result<bool, NoPlan> {
        let goes_from = |text: &Stands| -> Result<bool, NoPlan> {
            Ok(matches!(
                self.without(text, step.0, step.1)?,
                Without::Stands(_)
            ))
        };
        Ok(goes_from(other.0)? && !goes_from(other.1)?)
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
        let mut taken = write(&folder, plan, branch).map_err(|_| WhyNotTaken::NotKept)?;
        if let Ok(differs) = self.git(&folder.top).differs() {
            let written = taken.files.iter().filter(|file| !file.has_moved);
            let staged = written.filter(|file| differs.staged_apart.contains(&file.path));
            taken.staged_apart = staged.map(|file| file.path.clone()).collect();
        }
        let paths = plan.files.iter().map(|file| folder.top.join(&file.path));
        let folders: BTreeSet<PathBuf> = paths
            .filter_map(|path| path.parent().map(Path::to_path_buf))
            .collect();
        for folder in folders {
            remove_left_temporaries(&folder, SystemTime::now());
        }
        Ok(taken)
    }
}

/// Leaves each file whose name is not the only one the disk has for it.
fn leaves_files_of_two_names(top: &Path, files: &mut [PlannedFile]) {
    let mut names: HashMap<(u64, u64), usize> = HashMap::new();
    let identity = |file: &PlannedFile| stamp(top, &file.path).map(FileStamp::identity);
    for identity in files.iter().filter_map(identity) {
        *names.entry(identity).or_default() += 1;
    }
    for file in files.iter_mut() {
        let is_shared = identity(file).is_some_and(|file| names.get(&file) > Some(&1));
        let changes = file.becomes == Becomes::TakenBack;
        if changes && (is_shared || is_spelled_otherwise(top, &file.path)) {
            file.next.clone_from(&file.now);
            file.becomes = Becomes::Left(WhyLeft::HasAnotherName);
        }
    }
}

/// The step is on the disk before the first file is written. Where Atlas ends in between, it names files that
/// it did not come to, and [`StepDesk::standing`] finds them as they stood.
fn write(folder: &Folder, plan: &Plan, branch: Option<String>) -> io::Result<TakenBack> {
    let mut log = locked(&folder.log);
    let planned = plan.files.iter();
    let planned: Vec<&PlannedFile> = planned
        .filter(|file| file.becomes == Becomes::TakenBack)
        .collect();
    if planned.is_empty() {
        return Ok(TakenBack {
            step: None,
            files: Vec::new(),
            staged_apart: Vec::new(),
        });
    }
    let mut files = Vec::new();
    for file in &planned {
        let copy = |stands: &Stands| -> io::Result<Option<FileCopy>> {
            let Some((kind, bytes)) = stands.file() else {
                return Ok(None);
            };
            let hash = Some(log.copies.keep(bytes)?);
            Ok(Some(FileCopy { kind, hash }))
        };
        files.push(StepFile {
            path: file.path.clone(),
            before: copy(&file.now)?,
            after: copy(&file.next)?,
            rights: rights(&folder.top, &file.path),
            made_folder: folder_missing(&folder.top, &file.path),
            is_elsewhere_too: false,
        });
    }
    let of = |files: &[&PlannedFile]| {
        let mut known = HashSet::new();
        let steps = files.iter().flat_map(|file| &file.steps).copied();
        steps.filter(|step| known.insert(*step)).collect()
    };
    let mut step = Step {
        id: StepId::new(),
        what: What::TakenBack {
            steps: of(&planned),
        },
        folder: folder.top.clone(),
        branch,
        ended_at: now_ms(),
        files,
        untold: Untold::default(),
    };
    log.add(step.clone(), Durable::Yes)?;
    let puts = |file: &&PlannedFile| {
        let is_put = put(&folder.top, &file.path, &file.now, &file.next, &file.around).is_ok();
        (file.path.clone(), is_put)
    };
    // A file that goes may take its folder along, so those go once every other is there.
    let (go, stay): (Vec<&PlannedFile>, Vec<&PlannedFile>) =
        planned.iter().partition(|file| file.is_removed());
    let is_put: HashMap<String, bool> = each_at_once(AT_ONCE, &stay, puts)
        .into_iter()
        .chain(go.iter().map(puts))
        .collect();
    let (written, moved): (Vec<&PlannedFile>, Vec<&PlannedFile>) = planned
        .iter()
        .partition(|file| is_put.get(&file.path) == Some(&true));
    if !moved.is_empty() {
        step.files
            .retain(|file| written.iter().any(|one| one.path == file.path));
        step.what = What::TakenBack {
            steps: of(&written),
        };
        // Without this line the files themselves say which of them were written.
        let _ = log.add(step.clone(), Durable::No);
    }
    let files = planned.iter().map(|file| TakenFile {
        path: file.path.clone(),
        has_moved: moved.iter().any(|one| one.path == file.path),
    });
    Ok(TakenBack {
        step: (!written.is_empty()).then_some(step.id),
        files: files.collect(),
        staged_apart: Vec::new(),
    })
}

enum Without {
    Stands(Stands),
    ChangedSince,
    NotCopied,
}
