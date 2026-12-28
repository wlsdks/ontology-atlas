//! The stashes, which all worktrees of a repository share.

use super::{Asked, Stash, moment_of};

/// `refs/stash` has to exist.
pub(super) fn listed(git: &Asked<'_>) -> Result<Vec<Stash>, String> {
    let listed = git.printed(&[
        "log",
        "--walk-reflogs",
        "--encoding=UTF-8",
        "--format=%H%x00%ct%x00%gs",
        "refs/stash",
        "--",
    ])?;
    Ok(listed.lines().filter_map(stash).collect())
}

fn stash(row: &str) -> Option<Stash> {
    let (hash, rest) = row.split_once('\0')?;
    let (made_at, said) = rest.split_once('\0')?;
    let Said {
        branch,
        message,
        is_named,
    } = Said::read(said);
    Some(Stash {
        hash: hash.to_string(),
        message: message.to_string(),
        is_named,
        branch: branch.map(str::to_string),
        made_at: moment_of(made_at),
    })
}

/// What a line of `git stash list` says after its position.
#[derive(Debug, PartialEq, Eq)]
struct Said<'a> {
    branch: Option<&'a str>,
    message: &'a str,
    is_named: bool,
}

impl<'a> Said<'a> {
    /// `WIP on <branch>: <short hash> <subject>` as Git writes it by itself, `On <branch>: <message>`
    /// with a person's words; `git stash store` and an autostash write neither. No branch has a `:`.
    fn read(said: &'a str) -> Self {
        let whole = Self {
            branch: None,
            message: said,
            is_named: true,
        };
        let (made_on, is_named) = match (said.strip_prefix("WIP on "), said.strip_prefix("On ")) {
            (Some(made_on), _) => (made_on, false),
            (None, Some(made_on)) => (made_on, true),
            (None, None) => return whole,
        };
        let Some((branch, message)) = made_on.split_once(": ") else {
            return whole;
        };
        let message = match message.split_once(' ') {
            Some((_hash, subject)) if !is_named => subject,
            _ => message,
        };
        Self {
            branch: Some(branch).filter(|branch| *branch != "(no branch)"),
            message,
            is_named,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_stash_says_its_branch_and_whose_words_it_has() {
        let read = |said| {
            let Said {
                branch,
                message,
                is_named,
            } = Said::read(said);
            (branch, message, is_named)
        };
        let named = read("On feat/x: before: the move");
        assert_eq!(named, (Some("feat/x"), "before: the move", true));
        let by_git = read("WIP on main: 1a2b3c4 Hold: the stock");
        assert_eq!(by_git, (Some("main"), "Hold: the stock", false));
        let detached = read("WIP on (no branch): 1a2b3c4 first");
        assert_eq!(detached, (None, "first", false));
        for whole in ["autostash", "On the way", ""] {
            assert_eq!(read(whole), (None, whole, true));
        }
    }
}
