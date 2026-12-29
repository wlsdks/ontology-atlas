//! What the panel of one repository shows.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use act_door::Made;
use atlas_contract::Moment;
use confined_files::repository_folder;
use git_calls::repo::{find_repo_root, valid_hash};
use git_calls::runner::run_git;
use granted_vault::AskedVault;

use crate::AutoPull;
use crate::act_failure::AutoPullFailure;
use crate::looking::{Found, Place, find_main};
use crate::operations::MainForward;
use crate::origin::was_reached_after;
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
            folder: granted.to_path_buf(),
            repository: repository_folder(&top),
            top,
        })
    }
}

impl AutoPull {
    pub(crate) fn read(&self, vault: &AskedVault) -> Result<AutoPullNow, AutoPullFailure> {
        let asked = Asked::of(vault)?;
        {
            let mut now = self.standings();
            let named = vault.as_named().to_string();
            now.named.insert(named, asked.repository.clone());
            now.opened
                .insert(asked.repository.clone(), asked.folder.clone());
        }
        let is_on = self.is_on(&asked.repository);
        let found = find_main(&asked.top).map_err(|_| AutoPullFailure::GitStopped)?;
        let known = self.standings().of(&asked.repository);
        // The person's own Fetch went through: no need to wait for the next minute.
        let is_over = |since: Moment| was_reached_after(&asked.repository, since);
        if is_on && known.sign_in_since.is_some_and(is_over) {
            self.0.wake.notify_one();
        }
        let state = if is_on {
            known.state()
        } else {
            AutoPullState::Off
        };
        let (branch, place, state) = match found {
            Found::NoOrigin => (None, None, AutoPullState::NoOrigin),
            Found::NoBranch { branch } => (branch, None, AutoPullState::NoBranch),
            Found::Main(main) => {
                let place = place(&main.place, &asked.top);
                (Some(main.branch), Some(place), state)
            }
        };
        Ok(AutoPullNow {
            is_on,
            branch,
            place,
            state,
            asked_at: known.asked_at,
            waits_since_at: None,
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

fn place(of: &Place, top: &Path) -> MainPlace {
    let is_here = |folder: &Path| {
        let real = |folder: &Path| confined_files::real_path(folder).ok();
        folder == top || real(folder).is_some_and(|folder| Some(folder) == real(top))
    };
    match of {
        Place::Nowhere => MainPlace::Nowhere,
        Place::Several(folders) if folders.iter().any(|folder| is_here(folder)) => MainPlace::Here,
        Place::In(folder) | Place::Gone(folder) if !is_here(folder) => MainPlace::Elsewhere {
            folder: folder.to_string_lossy().into_owned(),
        },
        Place::In(_) | Place::Gone(_) => MainPlace::Here,
        Place::Several(folders) => MainPlace::Elsewhere {
            folder: folders
                .first()
                .map_or_default(|folder| folder.to_string_lossy().into_owned()),
        },
    }
}
