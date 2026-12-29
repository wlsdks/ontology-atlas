//! What the panel of one repository shows.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use act_door::Made;
use atlas_contract::Moment;
use confined_files::{real_path, repository_folder};
use git_calls::repo::{find_repo_root, valid_hash};
use git_calls::runner::run_git;
use granted_vault::AskedVault;

use crate::AutoPull;
use crate::act_failure::AutoPullFailure;
use crate::looking::{Found, Lack, Place, as_shown, find_main, is_same};
use crate::operations::MainForward;
use crate::origin::{fetched_by_another, was_reached_after};
use crate::schedule::newer;
use crate::state::{AutoPullMove, AutoPullNow, AutoPullState, MainPlace};

const MOVES_SHOWN: usize = 10;

/// A repository the page may ask of.
pub(crate) struct Asked {
    pub(crate) folder: PathBuf,
    pub(crate) top: PathBuf,
    pub(crate) repository: PathBuf,
}

impl Asked {
    pub(crate) fn of(vault: &AskedVault) -> Result<Self, AutoPullFailure> {
        let granted = vault.granted().map_err(AutoPullFailure::Vault)?;
        let top = find_repo_root(&granted).map_err(|_| AutoPullFailure::GitStopped)?;
        let top = top.ok_or(AutoPullFailure::NoRepository)?;
        Ok(Self {
            // One spelling for a folder: a grant has the long one of Windows, the page and Git have not.
            folder: real_path(&granted).unwrap_or_else(|_| granted.to_path_buf()),
            repository: repository_folder(&top),
            top,
        })
    }
}

impl AutoPull {
    pub(crate) fn read(&self, vault: &AskedVault) -> Result<AutoPullNow, AutoPullFailure> {
        let asked = Asked::of(vault)?;
        let is_named_anew = {
            let mut now = self.standings();
            let named = vault.as_named().to_string();
            let before = now.named.insert(named, asked.repository.clone());
            now.opened
                .insert(asked.repository.clone(), asked.folder.clone());
            before.as_ref() != Some(&asked.repository)
        };
        if is_named_anew {
            // A need names every folder it can be answered in.
            self.tell();
        }
        let agreed = self.agreed(&asked.repository);
        let is_on = agreed.is_some();
        let found = find_main(&asked.top).map_err(|_| AutoPullFailure::GitStopped)?;
        let known = self.standings().of(&asked.repository);
        let (origin_url, branch, place, lacks, of_another) = match found {
            Found::NoOrigin => (None, None, None, Some(AutoPullState::NoOrigin), None),
            Found::Lacks {
                origin_url,
                branch,
                what,
            } => (Some(origin_url), branch, None, Some(lacks(what)), None),
            Found::Main(main) => {
                let is_it = agreed.as_ref().is_none_or(|it| it.branch == main.branch);
                let place = is_it.then(|| place(&main.place, &asked.top));
                let of_another = fetched_by_another(&asked.repository, &main);
                (
                    Some(main.origin_url),
                    Some(main.branch),
                    place,
                    None,
                    of_another,
                )
            }
        };
        // The person's own Fetch went through: no need to wait for the next minute.
        let is_over = |since: Moment| {
            let url = origin_url.as_deref();
            url.is_some_and(|url| was_reached_after(&asked.repository, url, since))
        };
        if is_on && known.sign_in_since.is_some_and(is_over) {
            self.looks_now(vault.as_named());
        }
        let state = if is_on {
            known.state()
        } else {
            lacks.unwrap_or(AutoPullState::Off)
        };
        Ok(AutoPullNow {
            is_on,
            // The branch it was switched on for, also where origin has another default one by now.
            branch: agreed.map(|agreed| agreed.branch).or(branch),
            place,
            state,
            asked_at: newer(known.asked_at, of_another),
            waits_since_at: known.waits_since(),
            moves: self.moves(&asked.top),
        })
    }

    /// From the act log and Git. A log another Atlas holds shows none.
    fn moves(&self, top: &Path) -> Vec<AutoPullMove> {
        let made = self.0.door.made::<MainForward>(top, MOVES_SHOWN);
        let mut moves: Vec<_> = made
            .unwrap_or_default()
            .iter()
            .filter_map(as_move)
            .collect();
        let titles = titles(top, &moves);
        for one in &mut moves {
            one.title = titles.get(&one.after).cloned();
        }
        moves
    }
}

fn as_move(made: &Made) -> Option<AutoPullMove> {
    let word = |key: &str| Some(made.will.get(key)?.as_str()?.to_string());
    let commit = |key: &str| word(key).filter(|commit| valid_hash(commit));
    let commits = made.will.get("commits")?.as_u64()?;
    Some(AutoPullMove {
        at: Moment::at_epoch_ms(made.at)?,
        before: commit("before")?,
        after: commit("after")?,
        commits: u32::try_from(commits).ok()?,
        title: None,
    })
}

fn titles(top: &Path, moves: &[AutoPullMove]) -> HashMap<String, String> {
    if moves.is_empty() {
        return HashMap::new();
    }
    let mut args = vec!["log", "--no-walk", "--ignore-missing", "--format=%H %s"];
    args.extend(moves.iter().map(|one| one.after.as_str()));
    args.push("--");
    let printed = run_git(top, &args).map(|out| out.stdout);
    let printed = printed.unwrap_or_default();
    let titled = printed.lines().filter_map(|line| line.split_once(' '));
    titled
        .map(|(commit, title)| (commit.to_string(), title.to_string()))
        .collect()
}

/// While the switch is off.
fn lacks(what: Lack) -> AutoPullState {
    match what {
        Lack::Local => AutoPullState::NoBranch,
        Lack::Following => AutoPullState::NotFollowing,
        Lack::Origins => AutoPullState::NoOriginBranch,
    }
}

fn place(of: &Place, top: &Path) -> MainPlace {
    let is_here = |folder: &Path| is_same(folder, top);
    match of {
        Place::Nowhere => MainPlace::Nowhere,
        Place::Several(folders) if folders.iter().any(|folder| is_here(folder)) => MainPlace::Here,
        Place::In(folder) | Place::Gone(folder) | Place::OtherCase { folder, .. }
            if !is_here(folder) =>
        {
            MainPlace::Elsewhere {
                folder: as_shown(folder),
            }
        }
        Place::In(_) | Place::Gone(_) | Place::OtherCase { .. } => MainPlace::Here,
        Place::Several(folders) => MainPlace::Elsewhere {
            folder: folders.first().map_or_default(|folder| as_shown(folder)),
        },
    }
}
