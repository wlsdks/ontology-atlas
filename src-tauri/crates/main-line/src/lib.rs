//! Which branch of a repository is main, and whether it has the work of a commit. It runs no Git: a caller
//! hands it what Git said.

mod in_main;
mod trial;

pub use in_main::{InMain, OfMain, Question, as_other_commits, in_main};

pub const HEADS: &str = "refs/heads/";
pub const ORIGIN: &str = "refs/remotes/origin/";

/// Tried in this order after the branch `origin/HEAD` names.
pub const USUAL_NAMES: [&str; 2] = ["main", "master"];

/// The branch `origin/HEAD` names. `read` answers `None` where Git exits with an error.
pub fn named_by_origin<E>(
    read: impl Fn(&[&str]) -> Result<Option<String>, E>,
) -> Result<Option<String>, E> {
    let head = format!("{ORIGIN}HEAD");
    let named = read(&["symbolic-ref", "--quiet", &head])?;
    Ok(named.and_then(|name| {
        let branch = name.trim().strip_prefix(ORIGIN)?;
        (!branch.is_empty()).then(|| branch.to_string())
    }))
}

/// A branch that is here, on origin as last fetched, or both, with its newest commit at each.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MainLine {
    pub branch: String,
    pub here: Option<String>,
    pub on_origin: Option<String>,
}

impl MainLine {
    /// The first of `named` and the usual names that is anywhere. `tip_of` answers the commit a full
    /// reference name stands at.
    pub fn first_there(
        named: Option<String>,
        tip_of: impl Fn(&str) -> Option<String>,
    ) -> Option<Self> {
        named
            .into_iter()
            .chain(USUAL_NAMES.map(str::to_string))
            .find_map(|branch| Self::of_branch(branch, &tip_of))
    }

    /// `None` where neither side has the branch.
    pub fn of_branch(branch: String, tip_of: impl Fn(&str) -> Option<String>) -> Option<Self> {
        let here = tip_of(&format!("{HEADS}{branch}"));
        let on_origin = tip_of(&format!("{ORIGIN}{branch}"));
        (here.is_some() || on_origin.is_some()).then_some(Self {
            branch,
            here,
            on_origin,
        })
    }

    pub fn name_here(&self) -> Option<String> {
        self.here
            .as_ref()
            .map(|_| format!("{HEADS}{}", self.branch))
    }

    pub fn name_on_origin(&self) -> Option<String> {
        let is_there = self.on_origin.as_ref();
        is_there.map(|_| format!("{ORIGIN}{}", self.branch))
    }

    /// Its full names, the one here first.
    pub fn names(&self) -> Vec<String> {
        let both = [self.name_here(), self.name_on_origin()];
        both.into_iter().flatten().collect()
    }

    /// The commits it stands at, the one here first; one where both sides stand at the same.
    pub fn tips(&self) -> Vec<String> {
        let on_origin = self.on_origin.iter();
        let apart = on_origin.filter(|tip| self.here.as_ref() != Some(*tip));
        self.here.iter().chain(apart).cloned().collect()
    }
}

#[cfg(test)]
mod tests;
