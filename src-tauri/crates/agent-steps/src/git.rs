//! What is asked of Git in one worktree. None of it changes the repository.

use std::collections::{BTreeMap, BTreeSet};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::time::Duration;

use hardened_git::{GitInvocation, GitOutput, KeptIndexes, run_git};

use crate::files::{FileKind, MOST_OF_A_FILE, Stands};

const EACH_RUN: Duration = Duration::from_secs(20);
const MOST_NAMES: usize = 64 * 1024 * 1024;
/// Names of one run stand in its arguments, which Windows bounds.
const NAMES_AT_ONCE: usize = 100;

pub(crate) struct Git<'a> {
    pub(crate) top: &'a Path,
    pub(crate) environment: Vec<(OsString, OsString)>,
    pub(crate) kept: Option<&'a KeptIndexes>,
}

/// Where a worktree stands, with the files that differ from its commit.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Differs {
    /// `None` before the first commit.
    pub(crate) head: Option<String>,
    pub(crate) branch: Option<String>,
    pub(crate) names: BTreeSet<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Entry {
    kind: FileKind,
    object: String,
    size: u64,
}

#[derive(Debug)]
pub(crate) struct NoAnswer;

pub(crate) type Answer<T> = Result<T, NoAnswer>;

fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

fn fields(printed: &[u8]) -> impl Iterator<Item = String> {
    let fields = printed.split(|byte| *byte == 0);
    fields.filter(|field| !field.is_empty()).map(text)
}

impl Git<'_> {
    fn ended(&self, args: &[&str], stdin: Option<&[u8]>, most: usize) -> Answer<GitOutput> {
        let args: Vec<String> = args.iter().map(|arg| (*arg).to_owned()).collect();
        let mut invocation = GitInvocation::new(self.top, &args);
        invocation.max_output = most;
        invocation.timeout = EACH_RUN;
        invocation.stdin = stdin;
        invocation.kept = self.kept;
        invocation.environment = Some(self.environment.clone());
        run_git(invocation).map_err(|_| NoAnswer)
    }

    fn printed(&self, args: &[&str], stdin: Option<&[u8]>) -> Answer<Vec<u8>> {
        let ended = self.ended(args, stdin, MOST_NAMES)?;
        ended.success().then_some(ended.stdout).ok_or(NoAnswer)
    }

    pub(crate) fn differs(&self) -> Answer<Differs> {
        let printed = self.printed(
            &[
                "status",
                "--porcelain=v2",
                "-z",
                "--branch",
                "--no-ahead-behind",
                "--no-renames",
                "--untracked-files=all",
                "--ignore-submodules=all",
            ],
            None,
        )?;
        let mut found = Differs {
            head: None,
            branch: None,
            names: BTreeSet::new(),
        };
        for row in fields(&printed) {
            // The fields before the name: of a changed file, and of one a merge left open.
            let before_the_name = match row.as_bytes().first() {
                Some(b'#') => {
                    if let Some(head) = row.strip_prefix("# branch.oid ") {
                        found.head = (head != "(initial)").then(|| head.to_owned());
                    } else if let Some(branch) = row.strip_prefix("# branch.head ") {
                        found.branch = (branch != "(detached)").then(|| branch.to_owned());
                    }
                    continue;
                }
                Some(b'?') => 1,
                Some(b'1') => 8,
                Some(b'u') => 10,
                _ => return Err(NoAnswer),
            };
            let name = row.splitn(before_the_name + 1, ' ').nth(before_the_name);
            let name = name.ok_or(NoAnswer)?;
            // One with a slash at its end is a repository of its own.
            if !name.ends_with('/') {
                found.names.insert(name.to_owned());
            }
        }
        Ok(found)
    }

    /// The names whose files are not the same in the two commits.
    pub(crate) fn between(&self, one: &str, other: &str) -> Answer<BTreeSet<String>> {
        let asked = [
            "diff-tree",
            "-r",
            "-z",
            "--name-only",
            "--no-renames",
            one,
            other,
        ];
        Ok(fields(&self.printed(&asked, None)?).collect())
    }

    /// Whether `now` has commits over `before` that stood before `began`, in seconds since 1970, or that
    /// join others.
    pub(crate) fn brought_others(&self, before: &str, now: &str, began: i64) -> Answer<bool> {
        let range = format!("{before}..{now}");
        let printed = self.printed(&["log", "--format=%ct %P", &range], None)?;
        let printed = text(&printed);
        Ok(printed.lines().any(|line| {
            let mut words = line.split(' ');
            let made = words.next().and_then(|made| made.parse::<i64>().ok());
            made.is_none_or(|made| made < began) || words.count() > 1
        }))
    }

    pub(crate) fn made_at(&self, commit: &str) -> Answer<i64> {
        let printed = self.printed(&["log", "-1", "--format=%ct", commit], None)?;
        text(&printed).trim().parse().map_err(|_| NoAnswer)
    }

    fn entries(&self, commit: &str, names: &[&str]) -> Answer<BTreeMap<String, Entry>> {
        let mut found = BTreeMap::new();
        for names in names.chunks(NAMES_AT_ONCE) {
            let mut asked = vec![
                "--literal-pathspecs",
                "ls-tree",
                "-l",
                "-z",
                "--full-tree",
                commit,
                "--",
            ];
            asked.extend(names);
            for row in fields(&self.printed(&asked, None)?) {
                let (facts, name) = row.split_once('\t').ok_or(NoAnswer)?;
                let facts: Vec<&str> = facts.split_ascii_whitespace().collect();
                let [mode, "blob", object, size] = facts.as_slice() else {
                    continue;
                };
                let kind = match *mode {
                    "120000" => FileKind::Link,
                    "100755" => FileKind::Executable,
                    _ => FileKind::Plain,
                };
                let entry = Entry {
                    kind,
                    object: (*object).to_owned(),
                    size: size.parse().map_err(|_| NoAnswer)?,
                };
                found.insert(name.to_owned(), entry);
            }
        }
        Ok(found)
    }

    /// Those that pass through a program on their way to the disk, as `git lfs` has it. It is not started
    /// here, so nobody can tell what stood on the disk.
    fn filtered(&self, names: &[&str]) -> Answer<BTreeSet<String>> {
        let given: Vec<u8> = names
            .iter()
            .flat_map(|name| name.bytes().chain([0]))
            .collect();
        let asked = ["check-attr", "-z", "--stdin", "filter"];
        let printed = self.printed(&asked, Some(&given))?;
        let fields: Vec<String> = printed.split(|byte| *byte == 0).map(text).collect();
        let rows = fields
            .as_chunks::<3>()
            .0
            .iter()
            .filter_map(|row| match row {
                [name, _, value] if value != "unspecified" && value != "unset" => {
                    Some(name.clone())
                }
                _ => None,
            });
        Ok(rows.collect())
    }

    /// What each file was on the disk as `commit` was checked out.
    pub(crate) fn as_checked_out(
        &self,
        commit: &str,
        names: &BTreeSet<&str>,
    ) -> Answer<BTreeMap<String, Stands>> {
        let names: Vec<&str> = names.iter().copied().collect();
        let mut found: BTreeMap<String, Stands> = names
            .iter()
            .map(|name| ((*name).to_owned(), Stands::NoFile))
            .collect();
        let entries = self.entries(commit, &names)?;
        if entries.is_empty() {
            return Ok(found);
        }
        let there: Vec<&str> = entries.keys().map(String::as_str).collect();
        let filtered = self.filtered(&there)?;
        for (name, entry) in &entries {
            let kind = entry.kind;
            let stands = if entry.size > MOST_OF_A_FILE || filtered.contains(name) {
                Stands::NotRead { kind }
            } else {
                Stands::File {
                    kind,
                    bytes: self.on_the_disk(name, entry)?,
                }
            };
            found.insert(name.clone(), stands);
        }
        Ok(found)
    }

    /// The bytes with the ends of lines that the disk has.
    fn on_the_disk(&self, name: &str, entry: &Entry) -> Answer<Vec<u8>> {
        let path = format!("--path={name}");
        let asked: &[&str] = match entry.kind {
            FileKind::Link => &["cat-file", "blob", &entry.object],
            FileKind::Plain | FileKind::Executable => {
                &["cat-file", "--filters", &path, &entry.object]
            }
        };
        // Lines may grow by one byte each.
        let most = usize::try_from(2 * MOST_OF_A_FILE).unwrap_or(usize::MAX);
        let ended = self.ended(asked, None, most)?;
        ended.success().then_some(ended.stdout).ok_or(NoAnswer)
    }

    /// The Git folder that every worktree of the repository shares, and the one of this worktree alone.
    pub(crate) fn folders(&self) -> Answer<(PathBuf, PathBuf)> {
        let asked = [
            "rev-parse",
            "--path-format=absolute",
            "--git-common-dir",
            "--git-dir",
        ];
        let printed = text(&self.printed(&asked, None)?);
        let mut lines = printed.lines().map(PathBuf::from);
        lines.next().zip(lines.next()).ok_or(NoAnswer)
    }
}
