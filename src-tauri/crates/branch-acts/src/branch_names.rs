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

/// Refuses `name` where a branch has it or leaves no room for it. A disk that looks past letter case
/// keeps two such names in one file.
pub(crate) fn require_free(top: &Path, name: &str) -> Result<(), Halted> {
    let folds_case = std::fs::symlink_metadata(top.join(".GIT")).is_ok();
    let form = |name: &str| {
        if folds_case {
            String::from_utf8_lossy(&alike(name.as_bytes())).into_owned()
        } else {
            name.to_string()
        }
    };
    let holds = |above: &str, below: &str| {
        let rest = below.strip_prefix(above);
        rest.is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
    };
    let wanted = form(name);
    let taken = all(top)?.into_iter().find(|branch| {
        let there = form(branch);
        holds(&there, &wanted) || holds(&wanted, &there)
    });
    match taken {
        Some(branch) => Err(BranchRefusal::NameTaken { branch }.into()),
        None => Ok(()),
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
#[expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "it asks the plain Git"
)]
mod tests {
    use std::process::Command;

    use super::*;

    #[test]
    fn a_name_atlas_allows_is_one_git_takes_and_git_refuses_no_other_for_its_letters() {
        let long = "가".repeat(80);
        for good in [
            "기능/새 결제".replace(' ', "-").as_str(),
            "a",
            "@a",
            "feat/a.b",
            "a@",
            &long,
        ] {
            assert!(is_allowed(good), "{good}");
            let mut git = Command::new("git");
            machine_calls::no_console::hide_console(&mut git);
            git.args(["check-ref-format", "--branch", good]);
            let git = git.output().unwrap();
            assert!(git.status.success(), "{good}");
        }
        for bad in [
            "",
            "-",
            "-f",
            "--force",
            "@",
            "HEAD",
            "@{-1}",
            "main@{1}",
            "a..b",
            "a b",
            "가 나",
            "a\tb",
            "a\nb",
            "a\0b",
            "a~1",
            "a^",
            "a:b",
            "a?",
            "a*",
            "a[",
            "a\\b",
            "/a",
            "a/",
            "a//b",
            ".a",
            "a/.b",
            "a.lock",
            "a.lock/b",
            "a.",
            "a\u{202e}b",
            "a\u{200b}",
            &"0".repeat(40),
            &"가".repeat(81),
        ] {
            assert!(!is_allowed(bad), "{bad:?}");
        }
    }
}
