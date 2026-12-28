//! What a merge would bring and where it would stop, asked before the press and again at it. Nothing
//! is changed, and no hook and no merge program starts.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use atlas_contract::{Count, Text, wire};
use git_calls::runner::run_git;
use git_review::arriving::Arriving;
use git_review::brought::left_of;
use git_review::merging::{Merging, NotForeseen as Unforeseen, merging};
use git_review::seen_edits::noted_aside;
use granted_vault::AskedVault;
use hardened_git::ending_by;
use shown_changes::held_files::alike;
use shown_changes::second_names::Noted;

use crate::act_failure::BranchActFailure;
use crate::branch_names::require_allowed;
use crate::git_answers::commit_of;
use crate::here::{
    Here, LONGEST_NAME, require_fetched, require_nothing_unfinished, require_plain_index,
    require_unfiltered, taken_by_a_stash, top_of,
};
use crate::refusal::{BranchRefusal, Halted, NotForeseen, unless_empty};
use crate::switching::remote_ref;

/// Counting and trying the merge may each take this long. A page waits for the answer.
const LONGEST_TRIAL: Duration = Duration::from_secs(20);
/// Names sent of files the merge would stop at.
const MOST_NAMED: usize = 200;

/// The branch to merge in. Nothing is fetched for it.
#[wire(input)]
#[derive(Debug)]
pub(crate) enum MergeFrom {
    Local {
        branch: Text<LONGEST_NAME>,
    },
    Remote {
        remote: Text<LONGEST_NAME>,
        branch: Text<LONGEST_NAME>,
    },
}

impl MergeFrom {
    /// As Git's own commands and messages name it.
    pub(super) fn name(&self) -> String {
        match self {
            Self::Local { branch } => branch.as_str().to_string(),
            Self::Remote { remote, branch } => format!("{}/{}", remote.as_str(), branch.as_str()),
        }
    }

    pub(super) const fn is_of_a_remote(&self) -> bool {
        matches!(self, Self::Remote { .. })
    }

    /// The commit the branch is at.
    pub(super) fn tip(&self, top: &Path) -> Result<String, Halted> {
        let gone = || BranchRefusal::BranchGone {
            branch: self.name(),
        };
        let full = match self {
            Self::Local { branch } => {
                require_allowed(branch.as_str())?;
                format!("refs/heads/{}", branch.as_str())
            }
            Self::Remote { remote, branch } => {
                require_allowed(remote.as_str()).map_err(|_| gone())?;
                require_allowed(branch.as_str())?;
                remote_ref(remote.as_str(), branch.as_str())
            }
        };
        Ok(commit_of(top, &full)?.ok_or_else(gone)?)
    }
}

/// Files are named from the top of the repository, a secret's too, and no text of any is here.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct MergeLooked {
    /// The press gives back this and `commit`, and is refused once either is another one.
    pub(crate) here: Here,
    pub(crate) commit: String,
    /// The commits of the branch that the checked-out one lacks. `null` where Git took too long.
    pub(crate) commits: Option<Count>,
    pub(crate) brings: MergeBrings,
    /// Why the press would change nothing now. `null`: Git would merge.
    pub(crate) against: Option<BranchRefusal>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum MergeBrings {
    /// The checked-out branch has every commit of it.
    AlreadyIn,
    /// The checked-out branch only moves on: no merge commit, and no conflict.
    Forward {
        files: Count,
    },
    /// A merge commit.
    Merge {
        files: Count,
        /// Where it would stop.
        conflicts: FilesNamed,
        /// A merge program of the person's own settings decides these, and no look starts one.
        undecided: FilesNamed,
    },
    NotKnown {
        because: NotForeseen,
    },
}

/// The first 200 names, and how many there are.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct FilesNamed {
    pub(crate) total: Count,
    pub(crate) names: Vec<String>,
}

impl FilesNamed {
    fn of(files: &[String]) -> Self {
        Self {
            total: count(files.len()),
            names: files.iter().take(MOST_NAMED).cloned().collect(),
        }
    }
}

pub(super) fn count(number: usize) -> Count {
    Count::of(number as u64)
}

/// What the choice of a merge rests on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Plan {
    pub(crate) top: PathBuf,
    pub(crate) here: Here,
    pub(crate) commit: String,
    /// What the merge makes, as far as no program of the person's decides: a tree, or that commit.
    pub(crate) tree: String,
    /// The branch only moves on.
    pub(crate) forwards: bool,
    /// Ignored files that are what the merge writes. Nothing is lost by it, and they step aside for it.
    pub(crate) there_already: Vec<String>,
    /// Where the merge would or may stop.
    pub(crate) may_stop_at: Vec<String>,
}

/// The two commits and the merge of them, tried.
pub(super) struct Tried {
    pub(super) here: Here,
    pub(super) commit: String,
    merging: Result<Merging, NotForeseen>,
}

/// `None` for a question that took longer than `longest`.
pub(super) fn in_time<T>(
    longest: Duration,
    ask: impl FnOnce() -> Result<T, String>,
) -> Result<Option<T>, String> {
    match ending_by(Instant::now().checked_add(longest), ask) {
        Ok(answer) => Ok(Some(answer)),
        Err(error) if error.starts_with("git-read-timeout") => Ok(None),
        Err(error) => Err(error),
    }
}

impl Tried {
    pub(super) fn new(
        top: &Path,
        here: Here,
        commit: String,
        longest: Duration,
    ) -> Result<Self, Halted> {
        let merging = if here.head.is_none() {
            Err(NotForeseen::NoCommit)
        } else {
            in_time(longest, || merging(top, &commit))?.ok_or(NotForeseen::TooLong)
        };
        Ok(Self {
            here,
            commit,
            merging,
        })
    }

    fn brings(&self) -> MergeBrings {
        match &self.merging {
            Ok(Merging::AlreadyIn) => MergeBrings::AlreadyIn,
            Ok(Merging::Forward(arriving)) => MergeBrings::Forward {
                files: count(arriving.count()),
            },
            Ok(Merging::Merge(sides)) => MergeBrings::Merge {
                files: count(sides.arriving.count()),
                conflicts: FilesNamed::of(&sides.conflicts),
                undecided: FilesNamed::of(&sides.undecided),
            },
            Ok(Merging::NotForeseen(why)) => MergeBrings::NotKnown {
                because: unforeseen(why),
            },
            Err(why) => MergeBrings::NotKnown {
                because: why.clone(),
            },
        }
    }

    /// Refuses for whatever stands against the merge of the branch `name`, but for its conflicts.
    pub(super) fn plan(self, top: &Path, name: &str) -> Result<Plan, Halted> {
        let Self {
            here,
            commit,
            merging,
        } = self;
        here.head.as_ref().ok_or(BranchRefusal::NoCommit)?;
        here.branch.as_ref().ok_or(BranchRefusal::OnNoBranch)?;
        require_nothing_unfinished(top)?;
        let not_foreseen = |because| BranchRefusal::NotForeseen { because };
        let (arriving, tree, may_stop_at) = match merging.map_err(not_foreseen)? {
            Merging::AlreadyIn => {
                let branch = name.to_string();
                return Err(BranchRefusal::AlreadyIn { branch }.into());
            }
            Merging::NotForeseen(why) => {
                return Err(match why {
                    Unforeseen::OnlyForwards => BranchRefusal::OnlyForward,
                    Unforeseen::Unrelated => BranchRefusal::Unrelated,
                    Unforeseen::NotFetched(files) => BranchRefusal::NotFetched { files },
                    why => not_foreseen(unforeseen(&why)),
                }
                .into());
            }
            Merging::Forward(arriving) => (arriving, None, Vec::new()),
            Merging::Merge(sides) => {
                let files = sides.merged_by_repository;
                unless_empty(files, |files| BranchRefusal::OwnMerge { files })?;
                let may_stop_at = [sides.conflicts, sides.undecided].concat();
                (sides.arriving, Some(sides.tree), may_stop_at)
            }
        };
        let forwards = tree.is_none();
        require_unfiltered(top, &["HEAD", &commit], &[])?;
        require_fetched(top, &arriving)?;
        let there_already = arriving.there_already(top)?;
        require_clear(top, &arriving, &there_already)?;
        if !forwards {
            require_plain_index(top)?;
            require_identity(top)?;
        }
        Ok(Plan {
            top: top.to_path_buf(),
            here,
            tree: tree.unwrap_or_else(|| commit.clone()),
            commit,
            forwards,
            there_already,
            may_stop_at,
        })
    }
}

fn unforeseen(why: &Unforeseen) -> NotForeseen {
    match why {
        Unforeseen::Setting(setting) => NotForeseen::Setting {
            setting: setting.clone(),
        },
        Unforeseen::GitTooOld => NotForeseen::GitTooOld,
        Unforeseen::OnlyForwards => NotForeseen::OnlyForward,
        Unforeseen::Unrelated => NotForeseen::Unrelated,
        Unforeseen::NotFetched(files) => NotForeseen::NotFetched {
            files: files.clone(),
        },
    }
}

/// Refuses for uncommitted files that would be written over, but for `there_already`. What an earlier
/// merge left there is no work of the person's, and is told apart.
pub(super) fn require_clear(
    top: &Path,
    arriving: &Arriving,
    there_already: &[String],
) -> Result<(), Halted> {
    let mut standing = arriving.standing(top)?;
    standing.retain(|name| !there_already.contains(name));
    let (mut new, mut ignored) = taken_by_a_stash(top, standing)?;
    let mut changed = arriving.over_changes(top)?;
    if changed.is_empty() && new.is_empty() && ignored.is_empty() {
        return Ok(());
    }
    let left = left_of(top, &Noted::read(top)?.brought)?;
    // The disk may spell a name otherwise than Git.
    let left: Vec<Vec<u8>> = left.iter().map(|name| alike(name.as_bytes())).collect();
    let mut files = Vec::new();
    for names in [&mut changed, &mut new, &mut ignored] {
        files.extend(names.extract_if(.., |name| left.contains(&alike(name.as_bytes()))));
    }
    if changed.is_empty() && new.is_empty() && ignored.is_empty() {
        return Err(BranchRefusal::LeftByMerge { files }.into());
    }
    Err(BranchRefusal::InWay {
        changed,
        new,
        ignored,
    }
    .into())
}

/// Refuses where a press that was cut off left edits which only a commit nobody names has.
pub(super) fn require_no_edits_aside(top: &Path) -> Result<(), Halted> {
    unless_empty(noted_aside(top)?, |commits| BranchRefusal::EditsAside {
        commits,
    })
}

fn require_identity(top: &Path) -> Result<(), Halted> {
    for name in ["GIT_AUTHOR_IDENT", "GIT_COMMITTER_IDENT"] {
        let ask = ["-c", "user.useConfigOnly=true", "var", name];
        if !run_git(top, &ask)?.success {
            return Err(BranchRefusal::NoIdentity.into());
        }
    }
    Ok(())
}

/// The commits that `commit` has and the checked-out one lacks, merges among them; `None` where it took
/// longer than `longest`.
pub(super) fn incoming(
    top: &Path,
    here: &Here,
    commit: &str,
    longest: Duration,
) -> Result<Option<Count>, String> {
    let Some(head) = &here.head else {
        return Ok(None);
    };
    let range = format!("{head}..{commit}");
    let args = ["rev-list", "--count", "--end-of-options", &range, "--"];
    let run = in_time(longest, || run_git(top, &args))?;
    Ok(run
        .and_then(|run| run.stdout.trim().parse().ok())
        .map(Count::of))
}

pub(crate) fn look(vault: &AskedVault, from: &MergeFrom) -> Result<MergeLooked, BranchActFailure> {
    let looked = || -> Result<_, Halted> {
        let top = top_of(vault)?;
        let here = Here::read(&top)?;
        let commit = from.tip(&top)?;
        let commits = incoming(&top, &here, &commit, LONGEST_TRIAL)?;
        let tried = Tried::new(&top, here.clone(), commit.clone(), LONGEST_TRIAL)?;
        let brings = tried.brings();
        // First what the press would do first.
        let planned = require_no_edits_aside(&top);
        let planned = planned.and_then(|()| tried.plan(&top, &from.name()));
        let against = match planned {
            Ok(_) => None,
            Err(Halted::Refused(why)) => Some(why),
            Err(failed) => return Err(failed),
        };
        Ok(MergeLooked {
            here,
            commit,
            commits,
            brings,
            against,
        })
    };
    looked().map_err(|halted| match halted {
        // Of a branch that is not there, nothing can be told.
        Halted::Refused(_) => BranchActFailure::Changed,
        Halted::Failed(failure) => failure,
    })
}

pub(super) const AT_THE_PRESS: Duration = LONGEST_TRIAL;
