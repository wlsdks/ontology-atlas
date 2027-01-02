//! Which branches the default branch has as other commits, as a squash or a rebase on a server leaves them.

use std::time::Duration;

use atlas_contract::{Budget, wire};
use git_calls::in_base::{InMain, work_in_base};
use git_calls::worktree_places::common_dir;
use granted_vault::GrantedVault;

use super::Asked;
use super::past_default::{Measured, default_branch};
use crate::repo::{find_repo_root, valid_hash};

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct LandedTips {
    /// The commit of the default branch they were looked for in: on another one, a tip that had not landed may have.
    base: String,
    /// In the order they were asked. One that Git could not tell, or had no time left for, is left out.
    tips: Vec<LandedTip>,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct LandedTip {
    tip: String,
    /// The commit of the default branch that had all its changes first; `null` where none of the newest has them.
    landed_as: Option<String>,
}

/// `tips` are commits the default branch does not hold, which the caller counted.
pub(crate) fn landed_tips<'a>(
    vault: &GrantedVault,
    tips: impl Iterator<Item = &'a str>,
    budget: &Budget,
    limit: Duration,
) -> Result<Measured<LandedTips>, String> {
    let Some(repo_root) = find_repo_root(vault)? else {
        return Ok(Measured::NoRepository);
    };
    let git = Asked {
        repo_root: &repo_root,
        budget,
    };
    let Some(default) = default_branch(&git) else {
        return Ok(Measured::NoDefaultBranch);
    };
    let (Some(base), Some(common)) = (default.tip(), common_dir(&repo_root)) else {
        return Ok(Measured::NoDefaultBranch);
    };
    let looking = Budget::of(limit.min(budget.left().unwrap_or_default()));
    let landed = |tip: &str| {
        let landed_as = match work_in_base(&repo_root, &common, base, tip, None, &looking) {
            Ok(InMain::AsOtherCommits(of_main)) => Some(of_main.commit),
            Ok(InMain::NotSeen | InMain::NothingOfItsOwn) => None,
            Ok(InMain::Merged(_) | InMain::NotKnown) | Err(_) => return None,
        };
        let tip = tip.to_string();
        Some(LandedTip { tip, landed_as })
    };
    let tips = tips.filter(|tip| valid_hash(tip)).filter_map(landed);
    Ok(Measured::FromDefault(LandedTips {
        tips: tips.collect(),
        base: base.to_string(),
    }))
}
