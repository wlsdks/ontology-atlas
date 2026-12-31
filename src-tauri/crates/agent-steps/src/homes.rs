//! Where the text that an agent fetched stands too. A command that applies a stash or checks files out of a
//! branch writes what somebody else may have written. While the stash or the branch is there nobody's work is
//! lost with an undo. Once it is gone the file is the last place, so the steps that came after it name what
//! they have of its files, and have no way back for it.

use std::collections::{BTreeMap, BTreeSet};

use confined_files::Durable;
use serde::{Deserialize, Serialize};

use crate::desk::{Folder, StepDesk, locked, only_takes_out};
use crate::git::{Answer, Git};
use crate::step::{Step, StepFile, What};

/// All worktrees of a repository share them. They are kept on the disk, so that one that goes while Atlas is
/// closed is missed too.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize, Serialize)]
pub(crate) struct Homes {
    /// The commits that hold what was stashed.
    pub(crate) stashes: BTreeSet<String>,
    /// The last commit of each branch by its name.
    pub(crate) branches: BTreeMap<String, String>,
}

/// One that is gone.
struct Gone {
    /// When it was made, in milliseconds since 1970.
    made_at: i64,
    /// `None` where Git has nothing of it any more, and it may have held any.
    files: Option<BTreeSet<String>>,
    branch: Option<String>,
}

impl Gone {
    fn held(&self, path: &str) -> bool {
        self.files.as_ref().is_none_or(|files| files.contains(path))
    }

    /// Whether the step may have fetched from it. What was done on a branch was not fetched from it.
    fn may_be_in(&self, step: &Step) -> bool {
        let is_work = matches!(step.what, What::Work { .. });
        let was_on_it = self.branch.is_some() && self.branch == step.branch;
        is_work && !was_on_it && step.ended_at >= self.made_at
    }
}

impl Git<'_> {
    fn gone(&self, before: &Homes, now: &Homes) -> Answer<Vec<Gone>> {
        let mut gone = Vec::new();
        for stash in before.stashes.difference(&now.stashes) {
            gone.push(self.what_went(stash, None)?);
        }
        for (name, tip) in &before.branches {
            let is_held = || Ok(self.has(tip)? && self.leads_to(tip)?);
            if !now.branches.contains_key(name) && !is_held()? {
                gone.push(self.what_went(tip, Some(name))?);
            }
        }
        Ok(gone)
    }

    /// `branch` is the whole name of the one that led to `commit`. Without it a stash did.
    fn what_went(&self, commit: &str, branch: Option<&str>) -> Answer<Gone> {
        let is_there = self.has(commit)?;
        let files = match branch {
            _ if !is_there => None,
            Some(_) => Some(self.files_of_branch(commit)?),
            None => Some(self.files_of_stash(commit)?),
        };
        Ok(Gone {
            made_at: if is_there {
                self.made_at(commit)? * 1_000
            } else {
                0
            },
            files,
            branch: branch.map(|name| name.trim_start_matches("refs/heads/").to_owned()),
        })
    }
}

impl StepDesk {
    /// Where Git does not answer nothing is settled, and the next look asks again.
    pub(crate) fn names_what_went(&self, folder: &mut Folder, now: &Homes) -> Answer<()> {
        let before = locked(&folder.log).homes.clone();
        let before = before.unwrap_or_else(|| now.clone());
        let gone = self.git(&folder.top).gone(&before, now)?;
        let mut log = locked(&folder.log);
        for one in gone {
            folder.waiting.retain(|waits| !one.held(waits.path()));
            let steps = log.steps.iter().filter(|step| one.may_be_in(step));
            let steps: Vec<Step> = steps.cloned().collect();
            for mut step in steps {
                let files = std::mem::take(&mut step.files).into_iter();
                // An undo that puts lines back alone takes nobody's away.
                let (went, stay): (Vec<StepFile>, Vec<StepFile>) =
                    files.partition(|file| one.held(&file.path) && !only_takes_out(&log, file));
                step.files = stay;
                if went.is_empty() {
                    continue;
                }
                let went = went.into_iter().map(|file| file.path);
                step.untold.unsure.extend(went);
                if log.add(step.clone(), Durable::No).is_err()
                    && let Some(known) = log.steps.iter_mut().find(|known| known.id == step.id)
                {
                    *known = step;
                }
            }
        }
        // After the steps, so that one cut short is done again.
        log.remembers(&before, now);
        Ok(())
    }
}
