//! The lines of every secret-named file, for the one diff that leaves the computer: a likeness Git
//! did not see is no reason to send a text there, so the text itself is looked for.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::Path;

use hardened_git::CommitId;

use super::origin::{AS_SPELLED, secret_origins};
use super::raw_diff::{DiffedFile, SUBMODULE, UNPAIRED, read_changes};
use super::{COMMITS_PER_RUN, LOG_OF_FILES, is_secret_name, read_together};
use crate::classify::refused_by_git;
use crate::runner::{hardened_repository, run_git};
use atlas_contract::coded_error::coded;

/// Below this many letters and digits a line is `end` or `]);` and says nothing.
const SAYS_NOTHING: usize = 4;
/// From this many on a line is also looked for inside a longer one.
const IS_LONG: usize = 8;
/// From this many on a piece of code counts, too.
const SAYS_ENOUGH: usize = 12;
/// How a line starts and ends that names other code, or an attribute.
const NAMES_CODE: [&str; 4] = ["use ", "import ", "#[", "#!["];
const ENDS_CODE: [char; 5] = [';', '{', ']', '"', '\''];
const PUNCTUATES_CODE: [char; 8] = [';', ',', '(', ')', '[', ']', '{', '}'];
/// The bytes that long lines are found by.
const START: usize = 8;

/// Without white space, which the diff ignores and a move into other text changes.
#[derive(Debug, Default)]
pub struct SecretLines {
    whole: HashSet<String>,
    /// The long ones by their first bytes.
    by_start: HashMap<[u8; START], Vec<String>>,
    /// Whether this computer has every text the commits in between changed. Following the secrets
    /// ([`super::GuardedChange::follow_secrets`]) reads them and withholds every file when one lacks.
    pub are_all_here: bool,
    /// Whether `from` leads up to `to`. Where it does not, a secret moved on its own branch is in no
    /// commit of `from..to`.
    pub is_from_before_to: bool,
}

impl SecretLines {
    /// Of each text that a secret name held at the commit `from`, at `to`, or in the commits only one
    /// of them has: whatever a commit there replaced or took away, a merge against each of its
    /// parents. An error when one of them is not on this computer.
    pub fn between(repo_root: &Path, from: &str, to: &str) -> Result<Self, String> {
        let failed = |error| coded("git-command-failed", error);
        let log = [
            &[
                "log",
                "--no-walk",
                "--diff-merges=separate",
                "--format=%x00%H",
            ][..],
            &UNPAIRED[..],
        ];
        let log = log.concat();
        let commits = commits_between(repo_root, from, to)?;
        let is_from_before_to = !commits.contains('<');
        let commits: Vec<&str> = commits
            .lines()
            .map(|line| line.trim_start_matches(['<', '>']))
            .collect();
        let runs: Vec<_> = commits.chunks(COMMITS_PER_RUN).collect();
        let read = read_together(&runs, |commits| {
            let changes = read_changes(repo_root, &log, commits, &[])?;
            let files = || changes.iter().flat_map(|change| &change.files);
            let texts: HashSet<String> = files()
                .flat_map(|file| file.texts().map(str::to_string))
                .collect();
            let secret = files().filter(|file| file.name_left().is_some_and(is_secret_name));
            let secret: Vec<String> = secret.map(|file| file.old_id.clone()).collect();
            Ok((texts, secret))
        });
        let read: Result<Vec<_>, String> = read.into_iter().collect();
        let (texts, secret): (Vec<_>, Vec<_>) = read?.into_iter().unzip();
        let mut ids: BTreeSet<String> = secret.into_iter().flatten().collect();
        for commit in [from, to] {
            ids.extend(secrets_at(repo_root, commit)?);
        }
        let ids: Option<Vec<CommitId>> = ids.iter().map(|id| CommitId::new(id)).collect();
        let ids = ids.ok_or_else(|| failed("an id that is none".to_string()))?;
        let secrets = hardened_repository(repo_root)
            .blobs_by_id(&ids)
            .map_err(|error| failed(error.to_string()))?;
        let changed: HashSet<String> = texts.into_iter().flatten().collect();
        let changed: Option<Vec<CommitId>> = changed.iter().map(|id| CommitId::new(id)).collect();
        let mut lines = Self {
            are_all_here: changed.is_some_and(|ids| {
                let has_all = hardened_repository(repo_root).has_all(&ids);
                has_all.unwrap_or_default()
            }),
            is_from_before_to,
            ..Self::default()
        };
        for text in secrets {
            let text = text.ok_or_else(|| failed("a text is not here".to_string()))?;
            lines.add(&String::from_utf8_lossy(&text));
        }
        Ok(lines)
    }

    /// Of the secret files that the text of `path` came from in a commit up to `end`, as [`origin`]
    /// follows it. An error when Git cannot tell, or one of their texts is not on this computer.
    ///
    /// [`origin`]: super::origin
    pub fn before(repo_root: &Path, end: &str, path: &str) -> Result<Self, String> {
        let failed = |error| coded("git-command-failed", error);
        let mut lines = Self::default();
        let names = secret_origins(repo_root, end, path)?;
        if names.is_empty() {
            return Ok(lines);
        }
        let names: Vec<&str> = names.iter().map(String::as_str).collect();
        let log = [
            &AS_SPELLED[..],
            &LOG_OF_FILES,
            &["--full-history"],
            &UNPAIRED,
        ];
        let changes = read_changes(repo_root, &log.concat(), &[end], &names)?;
        let files = changes.iter().flat_map(|change| &change.files);
        let ids: BTreeSet<&str> = files.flat_map(DiffedFile::texts).collect();
        let ids: Option<Vec<CommitId>> = ids.into_iter().map(CommitId::new).collect();
        let ids = ids.ok_or_else(|| failed("an id that is none".to_string()))?;
        let texts = hardened_repository(repo_root)
            .blobs_by_id(&ids)
            .map_err(|error| failed(error.to_string()))?;
        for text in texts {
            let text = text.ok_or_else(|| failed("a text is not here".to_string()))?;
            lines.add(&String::from_utf8_lossy(&text));
        }
        Ok(lines)
    }

    fn add(&mut self, text: &str) {
        let lines = text.split(['\n', '\r']);
        for line in lines.filter(|line| says_something(line)) {
            let line = without_white_space(line);
            if let Some(start) = start_of(line.as_bytes())
                && letters_and_digits(&line) >= IS_LONG
            {
                self.by_start.entry(start).or_default().push(line.clone());
            }
            self.whole.insert(line);
        }
    }

    /// Whether the diff holds one of the lines, new, old or around a change, alone or in a longer
    /// line.
    pub fn are_in(&self, diff: &str) -> bool {
        diff.lines().any(|line| {
            // Git repeats a line of the file after the second `@@`, cut to its first bytes.
            if let Some((_, repeated)) = line
                .strip_prefix("@@ ")
                .and_then(|line| line.split_once("@@"))
            {
                let repeated = repeated.trim_end_matches('\u{fffd}');
                return self.is_in(&without_white_space(repeated), true);
            }
            let text = line.strip_prefix(['+', '-']).unwrap_or(line);
            self.is_in(&without_white_space(text), false)
        })
    }

    fn is_in(&self, text: &str, is_cut: bool) -> bool {
        if self.whole.contains(text) {
            return true;
        }
        let text = text.as_bytes();
        (0..text.len()).any(|at| {
            let rest = text.get(at..).unwrap_or_default();
            let lines = start_of(rest).and_then(|start| self.by_start.get(&start));
            lines.is_some_and(|lines| {
                lines
                    .iter()
                    .map(String::as_bytes)
                    .any(|line| rest.starts_with(line) || (is_cut && line.starts_with(rest)))
            })
        })
    }
}

/// The commits only one of the two has, `from`'s after a `<` and `to`'s after a `>`.
fn commits_between(repo_root: &Path, from: &str, to: &str) -> Result<String, String> {
    let either = format!("{from}...{to}");
    let out = run_git(repo_root, &["rev-list", "--left-right", &either])?;
    out.success
        .then_some(out.stdout)
        .ok_or_else(|| refused_by_git(&out.stderr))
}

/// The texts under a secret name in the commit's tree.
fn secrets_at(repo_root: &Path, commit: &str) -> Result<BTreeSet<String>, String> {
    let list = ["ls-tree", "-r", "-z", "--full-tree", commit];
    let out = run_git(repo_root, &list)?;
    if !out.success {
        return Err(refused_by_git(&out.stderr));
    }
    let entries = out.stdout.split('\0').filter_map(|entry| {
        let (kind, name) = entry.split_once('\t')?;
        let id = kind.rsplit(' ').next()?;
        (!kind.starts_with(SUBMODULE) && is_secret_name(name)).then(|| id.to_string())
    });
    Ok(entries.collect())
}

fn start_of(text: &[u8]) -> Option<[u8; START]> {
    text.first_chunk().copied()
}

fn without_white_space(line: &str) -> String {
    line.split_whitespace().collect()
}

fn letters_and_digits(line: &str) -> usize {
    line.chars()
        .filter(|letter| letter.is_alphanumeric())
        .count()
}

/// Whether finding the line elsewhere says that text came from here. An empty line, brackets and a
/// word such as `end` do not; nor, as a file of code can have a secret name, does a line that names
/// other code (`use super::*;`) or a short piece of code with no value in it (`return null;`).
fn says_something(line: &str) -> bool {
    let count = letters_and_digits(line);
    if count < SAYS_NOTHING {
        return false;
    }
    if line.contains(char::is_numeric) {
        return true;
    }
    let line = line.trim();
    if NAMES_CODE.iter().any(|start| line.starts_with(start)) && line.ends_with(ENDS_CODE) {
        return false;
    }
    let holds_value = || {
        let value = line.split_once(['=', ':']).map_or("", |(_, value)| value);
        letters_and_digits(value) > 0
    };
    count >= SAYS_ENOUGH || holds_value() || !line.contains(PUNCTUATES_CODE)
}

#[cfg(test)]
mod tests {
    use super::says_something;

    #[test]
    fn only_a_line_that_could_stand_anywhere_says_nothing() {
        for line in [
            "",
            "  }",
            "]);",
            "end",
            "    return null;",
            "None => {",
            ".iter()",
            "use super::*;",
            "#[cfg(test)]",
            "import { describe, expect, it } from 'vitest'",
        ] {
            assert!(!says_something(line), "{line}");
        }
        for line in [
            "swordfish",
            "hunter!",
            "1234",
            "PORT=1",
            "pass: open;",
            "\"user\": \"root\",",
            "use the key swordfish",
            "import x from \"https://u:pw12@host/x\"",
            "connect(server, administrator);",
        ] {
            assert!(says_something(line), "{line}");
        }
    }
}
