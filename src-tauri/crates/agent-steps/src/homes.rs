//! Where the text that an agent fetched stands too. A command that applies a stash or checks files out of a
//! branch writes what somebody else may have written. While the stash or the branch is there nobody's work is
//! lost with an undo. Once it is gone the file is the last place, so the steps that came after it name what
//! they have of its files, and have no way back for it.

use std::collections::{BTreeMap, BTreeSet, HashSet};

use confined_files::Durable;
use serde::{Deserialize, Serialize};

use crate::desk::{Folder, StepDesk, locked, only_takes_out};
use crate::git::{Answer, Git};
use crate::step::{Step, StepFile, What};
use crate::waits::Waits;

/// All worktrees of a repository share them. They are kept on the disk, so that one that goes while Atlas is
/// closed is missed too.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize, Serialize)]
pub(crate) struct Homes {
    /// The commits that hold what was stashed.
    pub(crate) stashes: BTreeSet<String>,
    /// The last commit of each branch by its name.
    pub(crate) branches: BTreeMap<String, String>,
}

/// The files of so many that went are asked for within one call of an agent. Of more, each may have held any.
const MOST_ASKED: usize = 6;

/// One that is gone.
struct Gone {
    commit: String,
    /// When it was made, in milliseconds since 1970. `None` where Git has nothing of it any more.
    made_at: Option<i64>,
    /// `None` where nobody can say, and it may have held any.
    files: Option<BTreeSet<String>>,
    branch: Option<String>,
}

impl Gone {
    /// What went while no list of them was kept.
    fn unknown() -> Self {
        Self {
            commit: String::new(),
            made_at: None,
            files: None,
            branch: None,
        }
    }

    fn held(&self, path: &str) -> bool {
        self.files.as_ref().is_none_or(|files| files.contains(path))
    }

    /// Whether the step may have fetched from it. What was done on a branch was not fetched from it.
    fn may_be_in(&self, step: &Step) -> bool {
        let is_work = matches!(step.what, What::Work { .. });
        let was_on_it = self.branch.is_some() && self.branch == step.branch;
        let is_since = self.made_at.is_none_or(|made_at| step.ended_at >= made_at);
        is_work && !was_on_it && is_since
    }
}

impl Git<'_> {
    /// What went and is held by nothing else, without its files. It takes two runs of Git, however many went.
    fn gone(&self, before: &Homes, now: &Homes) -> Answer<Vec<Gone>> {
        let stashes = before.stashes.difference(&now.stashes);
        let mut gone: Vec<(&String, Option<&String>)> = stashes.map(|one| (one, None)).collect();
        let branches = before.branches.iter();
        let branches = branches.filter(|(name, _)| !now.branches.contains_key(*name));
        gone.extend(branches.map(|(name, tip)| (tip, Some(name))));
        if gone.is_empty() {
            return Ok(Vec::new());
        }
        let commits: Vec<&str> = gone.iter().map(|(commit, _)| commit.as_str()).collect();
        let made_at = self.made_at(&commits)?;
        let alone = self.led_to_by_none(&commits);
        let is_held = |commit: &String| {
            let is_there = made_at.contains_key(commit);
            is_there && alone.as_ref().is_ok_and(|alone| !alone.contains(commit))
        };
        gone.retain(|(commit, branch)| branch.is_none() || !is_held(commit));
        let gone = gone.into_iter().map(|(commit, branch)| Gone {
            commit: commit.clone(),
            made_at: made_at.get(commit).map(|seconds| seconds * 1_000),
            files: None,
            branch: branch.map(|name| name.trim_start_matches("refs/heads/").to_owned()),
        });
        Ok(gone.collect())
    }

    fn files_of_gone(&self, one: &Gone) -> Option<BTreeSet<String>> {
        one.made_at?;
        let files = if one.branch.is_some() {
            self.files_of_branch(&one.commit)
        } else {
            self.files_of_stash(&one.commit)
        };
        files.ok()
    }
}

impl StepDesk {
    /// Where Git does not answer nothing is settled, and the next look asks again.
    pub(crate) fn names_what_went(&self, folder: &mut Folder, now: &Homes) -> Answer<()> {
        let before = locked(&folder.log).homes.clone();
        let git = self.git(&folder.top);
        let mut gone = match &before {
            Some(before) => git.gone(before, now)?,
            // Without steps it is the first look at the repository.
            None => vec![Gone::unknown()],
        };
        if !gone.is_empty() {
            let log = locked(&folder.log);
            let matters = |one: &Gone| log.steps.iter().any(|step| one.may_be_in(step));
            gone.retain(|one| !folder.waiting.is_empty() || matters(one));
        }
        if gone.len() <= MOST_ASKED {
            for one in &mut gone {
                one.files = git.files_of_gone(one);
            }
        }
        let mut log = locked(&folder.log);
        for one in gone {
            let waiting = folder.waiting.iter().map(Waits::file);
            let went = waiting.filter(|file| one.held(&file.path));
            let moved: HashSet<String> = went.filter_map(StepFile::text_gone).cloned().collect();
            folder.waiting.retain(|waits| {
                let file = waits.file();
                !one.held(&file.path) && !file.became_one_of(&moved)
            });
            let steps = log.steps.iter().filter(|step| one.may_be_in(step));
            let steps: Vec<Step> = steps.cloned().collect();
            for mut step in steps {
                let files = std::mem::take(&mut step.files).into_iter();
                // An undo that puts lines back alone takes nobody's away.
                let (mut went, stay): (Vec<StepFile>, Vec<StepFile>) =
                    files.partition(|file| one.held(&file.path) && !only_takes_out(&log, file));
                // What moved away from there has no place to go back to.
                let moved = went.iter().filter_map(StepFile::text_gone).cloned();
                let moved: HashSet<String> = moved.collect();
                let (with_it, stay): (Vec<StepFile>, Vec<StepFile>) = stay
                    .into_iter()
                    .partition(|file| file.became_one_of(&moved));
                went.extend(with_it);
                step.files = stay;
                if went.is_empty() {
                    continue;
                }
                for file in &went {
                    step.untold.is_unsure_of(file);
                }
                if log.add(step.clone(), Durable::No).is_err()
                    && let Some(known) = log.steps.iter_mut().find(|known| known.id == step.id)
                {
                    *known = step;
                }
            }
        }
        // After the steps, so that one cut short is done again.
        log.remembers(&before.unwrap_or_default(), now);
        Ok(())
    }
}
