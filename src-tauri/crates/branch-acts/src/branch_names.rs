//! Which names a new branch may have. Names in a repository are anyone's: one that Git would read as an
//! option, a commit or a place in a log is never handed to it.

use std::path::Path;

use confined_files::without_invisible_characters;
use git_calls::runner::file_names;
use shown_changes::held_files::alike;

use crate::refusal::{BranchRefusal, Halted};

/// With `.lock` behind it a part is still a file's name on every disk.
const LONGEST_PART_BYTES: usize = 240;

/// The rules of `git check-ref-format --branch`, and no name that shows as another one.
pub(crate) fn is_allowed(name: &str) -> bool {
    let is_bad = |character: char| {
        character.is_control() || character.is_whitespace() || "~^:?*[\\".contains(character)
    };
    let is_bad_part = |part: &str| {
        part.is_empty()
            || part.starts_with('.')
            || part.ends_with(".lock")
            || part.len() > LONGEST_PART_BYTES
    };
    let is_commit =
        matches!(name.len(), 40 | 64) && name.bytes().all(|byte| byte.is_ascii_hexdigit());
    !(name.starts_with('-')
        || name.ends_with('.')
        || name.contains("..")
        || name.contains("@{")
        || name == "@"
        || name == "HEAD"
        || is_commit
        || name.contains(is_bad)
        || without_invisible_characters(name) != name
        || name.split('/').any(is_bad_part))
}

pub(crate) fn require_allowed(name: &str) -> Result<(), Halted> {
    if is_allowed(name) {
        return Ok(());
    }
    let name = without_invisible_characters(name).into_owned();
    Err(BranchRefusal::NameNotAllowed { name }.into())
}

/// Refuses `name` where a branch has it or leaves no room for it.
pub(crate) fn require_free(top: &Path, name: &str) -> Result<(), Halted> {
    match TakenNames::read(top)?.by(name) {
        Some(branch) => {
            let branch = branch.to_string();
            Err(BranchRefusal::NameTaken { branch }.into())
        }
        None => Ok(()),
    }
}

/// The names the branches have now. A disk that looks past letter case keeps two such names in one file.
pub(crate) struct TakenNames {
    folds_case: bool,
    /// Each name with the form it is compared in.
    all: Vec<(String, String)>,
}

impl TakenNames {
    pub(crate) fn read(top: &Path) -> Result<Self, String> {
        let folds_case = std::fs::symlink_metadata(top.join(".GIT")).is_ok();
        let all = all(top)?.into_iter();
        Ok(Self {
            folds_case,
            all: all.map(|name| (form(&name, folds_case), name)).collect(),
        })
    }

    /// The branch that has `name`, or leaves no room for it.
    pub(crate) fn by(&self, name: &str) -> Option<&str> {
        let holds = |above: &str, below: &str| {
            let rest = below.strip_prefix(above);
            rest.is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
        };
        let wanted = form(name, self.folds_case);
        let taken = |(there, _): &&(String, String)| holds(there, &wanted) || holds(&wanted, there);
        self.all.iter().find(taken).map(|(_, name)| name.as_str())
    }
}

fn form(name: &str, folds_case: bool) -> String {
    if folds_case {
        String::from_utf8_lossy(&alike(name.as_bytes())).into_owned()
    } else {
        name.to_string()
    }
}

fn all(top: &Path) -> Result<Vec<String>, String> {
    // No name holds a line break, and an older Git has no `-z` here.
    let printed = file_names(
        top,
        &["for-each-ref", "--format=%(refname)%00", "refs/heads/"],
    )?;
    let names = printed.iter().map(|name| String::from_utf8_lossy(name));
    Ok(names
        .filter_map(|name| Some(name.trim().strip_prefix("refs/heads/")?.to_string()))
        .collect())
}

#[cfg(test)]
mod tests;
