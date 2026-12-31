//! Where the text that an agent fetched stands too. A command that applies a stash or checks files out of a
//! branch writes what somebody else may have written. While the stash or the branch is there nobody's work is
//! lost with an undo. Once it is gone the file is the last place, so the steps that came after it name what
//! they have of its files, and have no way back for it.

use std::collections::{BTreeMap, BTreeSet};

use confined_files::Durable;

use crate::desk::{Folder, StepDesk, locked};
use crate::git::{Answer, Git};
use crate::step::{Step, StepFile, What};

#[derive(Debug, Clone, Default, PartialEq, Eq)]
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
    files: BTreeSet<String>,
}

impl Git<'_> {
    fn gone(&self, before: &Homes, now: &Homes) -> Answer<Vec<Gone>> {
        let mut gone = Vec::new();
        for stash in before.stashes.difference(&now.stashes) {
            gone.push(Gone {
                made_at: self.made_at(stash)? * 1_000,
                files: self.files_of_stash(stash)?,
            });
        }
        for (name, tip) in &before.branches {
            if !now.branches.contains_key(name) && !self.leads_to(tip)? {
                gone.push(Gone {
                    made_at: self.made_at(tip)? * 1_000,
                    files: self.files_of_branch(tip)?,
                });
            }
        }
        Ok(gone)
    }
}

impl StepDesk {
    pub(crate) fn names_what_went(&self, folder: &mut Folder, now: &Homes) {
        let before = folder.homes.replace(now.clone());
        let Some(before) = before.filter(|before| before != now) else {
            return;
        };
        let Ok(gone) = self.git(&folder.top).gone(&before, now) else {
            // Asked again with the next look.
            folder.homes = Some(before);
            return;
        };
        let mut log = locked(&folder.log);
        for one in gone {
            folder
                .waiting
                .retain(|waits| !one.files.contains(waits.path()));
            let has_of_it = |step: &&Step| {
                let is_work = matches!(step.what, What::Work { .. });
                is_work
                    && step.ended_at >= one.made_at
                    && step.files.iter().any(|file| one.files.contains(&file.path))
            };
            let steps: Vec<Step> = log.steps.iter().filter(has_of_it).cloned().collect();
            for mut step in steps {
                let files = std::mem::take(&mut step.files).into_iter();
                let (went, stay): (Vec<StepFile>, Vec<StepFile>) =
                    files.partition(|file| one.files.contains(&file.path));
                step.files = stay;
                let went = went.into_iter().map(|file| file.path);
                step.untold.unsure.extend(went);
                if log.add(step.clone(), Durable::No).is_err()
                    && let Some(known) = log.steps.iter_mut().find(|known| known.id == step.id)
                {
                    *known = step;
                }
            }
        }
    }
}
