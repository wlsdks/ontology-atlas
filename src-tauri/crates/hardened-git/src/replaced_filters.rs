//! Files whose filter does not run here, and the runs that must leave them alone.
//!
//! A filter that only the repository's own config names never runs (`crate::config_overrides`). A
//! run that stores or writes files cannot do without it: a tool that encrypts files in `git`
//! registers its filter in just that place, so `git` would store plain text, or write the encrypted
//! form over the document. Two guards keep such a run away from them:
//!
//! - before it starts, `git` says which of the files it would store or write carry such a filter
//!   (`git check-attr`), and with any the run is refused with their names ([`refuse_filtered_files`]);
//! - what stands in for the filter makes `git` stop (`crate::filter_values`), for a file that
//!   changed since that answer and for a `git` that a hook starts, which inherits it.
//!
//! A verb this module does not know gets both, so a command added later is covered as it is.

use std::collections::BTreeSet;
use std::ffi::OsString;
use std::fs::Metadata;
use std::path::{Path, PathBuf};
use std::time::Duration;

use crate::HardeningError;
use crate::argv::subcommand_at;
use crate::config_overrides::{config_overrides_for, refuse_unread_settings};
use crate::filter_values::{paths_of, takes_the_index};
use crate::named_programs::{CONFIG_OUTPUT_LIMIT, ClaimedNames, End};
use crate::pre_read::{Environment, Place, printed_path};
use crate::runner::{GitInvocation, GitOutput, run_git};

/// The filters that run in the person's own terminal and not here, by the end that does not.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub(crate) struct ReplacedFilters {
    clean: BTreeSet<String>,
    smudge: BTreeSet<String>,
}

impl ReplacedFilters {
    pub(crate) fn at(&mut self, end: End) -> &mut BTreeSet<String> {
        match end {
            End::Clean => &mut self.clean,
            End::Smudge => &mut self.smudge,
        }
    }

    pub(crate) fn is_at_both_ends(&self, filter: &str) -> bool {
        self.clean.contains(filter) && self.smudge.contains(filter)
    }

    fn is_empty(&self) -> bool {
        self.clean.is_empty() && self.smudge.is_empty()
    }
}

/// These write no file of the working tree, and store one only through a filter that stops them.
const WRITES_NO_FILE: [&str; 31] = [
    "branch",
    "cat-file",
    "check-attr",
    "check-ignore",
    "commit-tree",
    "config",
    "diff",
    "diff-tree",
    "fetch",
    "for-each-ref",
    "hash-object",
    "init",
    "log",
    "ls-files",
    "ls-remote",
    "ls-tree",
    "merge-base",
    "merge-tree",
    "mktree",
    "push",
    "remote",
    "rev-list",
    "rev-parse",
    "show",
    "show-ref",
    "status",
    "symbolic-ref",
    "update-index",
    "update-ref",
    "var",
    "write-tree",
];

/// The files a run stores or writes.
#[derive(Debug, PartialEq, Eq)]
enum Touched<'a> {
    None,
    /// The changed files below these paths, new ones too for `add`.
    Stored {
        paths: Vec<&'a str>,
        new: bool,
    },
    /// The files below these paths, as this commit holds them; `None` is the index.
    Written {
        source: Option<&'a str>,
        paths: Vec<&'a str>,
    },
    /// Every file of a commit, into a new folder.
    CheckedOut(&'a str),
    /// What merging this commit changes.
    Merged(&'a str),
    /// Any file `git` tracks, for all this module knows.
    Any,
}

impl<'a> Touched<'a> {
    fn by<S: AsRef<str>>(args: &'a [S]) -> Self {
        let Some(at) = subcommand_at(args) else {
            return Self::None;
        };
        let words: Vec<&str> = args.iter().skip(at).map(AsRef::as_ref).collect();
        let (verb, rest) = words.split_first().unwrap_or((&"", &[]));
        let paths = paths_of(args);
        let last = rest.last().copied().unwrap_or_default();
        match *verb {
            verb if WRITES_NO_FILE.contains(&verb) || takes_the_index(args) => Self::None,
            // Without an option it fills the index and leaves the files.
            "read-tree" if rest.iter().all(|word| !word.starts_with('-')) => Self::None,
            "add" => Self::Stored { paths, new: true },
            "commit" => Self::Stored { paths, new: false },
            "restore" | "checkout" if !paths.is_empty() => {
                let mut source = None;
                for word in rest.iter().take_while(|word| **word != "--") {
                    match word.strip_prefix("--source=") {
                        Some(named) => source = Some(named),
                        None if !word.starts_with('-') => source = Some(*word),
                        None if ["--staged", "--worktree", "-q", "--quiet"].contains(word) => {}
                        None => return Self::Any,
                    }
                }
                Self::Written { source, paths }
            }
            "worktree" if rest.first() == Some(&"add") => Self::CheckedOut(last),
            "worktree" => Self::None,
            // From this repository, so what it brings is here to be looked at.
            "pull" if rest.iter().rev().nth(1) == Some(&".") => Self::Merged(last),
            _ => Self::Any,
        }
    }
}

type Names = BTreeSet<Vec<u8>>;

/// Refuses the run `args` when it would store or write a file whose filter does not run. Costs
/// nothing where the repository names no such filter.
pub(crate) fn refuse_filtered_files<S: AsRef<str>>(
    cwd: &Path,
    args: &[S],
    replaced: &ReplacedFilters,
    environment: &Environment,
) -> Result<(), HardeningError> {
    if replaced.is_empty() {
        return Ok(());
    }
    let options = args.iter().take(subcommand_at(args).unwrap_or(0));
    let git = Asked {
        cwd,
        options: options.map(|option| option.as_ref().to_string()).collect(),
        environment,
    };
    let carrying = match Touched::by(args) {
        Touched::None => return Ok(()),
        Touched::Stored { paths, new } => {
            git.carrying(&git.stored(&paths, new)?, &replaced.clean, None)?
        }
        Touched::Written { source, paths } => {
            git.carrying(&git.held(source, &paths)?, &replaced.smudge, None)?
        }
        Touched::CheckedOut(commit) => git.carried_by(commit, &replaced.smudge)?,
        Touched::Merged(commit) => git.carried_by_merge(commit, replaced)?,
        Touched::Any => {
            let either = replaced.clean.union(&replaced.smudge).cloned().collect();
            git.carrying(&git.held(None, &[])?, &either, None)?
        }
    };
    if carrying.is_empty() {
        return Ok(());
    }
    Err(HardeningError::FilterReplaced(readable(&carrying)))
}

/// Whether some filter of the repository around `cwd` runs in the person's own terminal and not
/// here. `environment` is the one a run would start from; `None` is this process's.
pub fn replaces_a_filter(
    cwd: &Path,
    environment: Option<Vec<(OsString, OsString)>>,
) -> Result<bool, HardeningError> {
    let environment = environment.unwrap_or_else(|| std::env::vars_os().collect());
    let overrides = config_overrides_for(cwd, &["status"], &environment)?;
    Ok(!overrides.replaced.is_empty())
}

/// A question for [`filtered_files`]. Names are from the top of the repository.
#[derive(Debug, Clone, Copy)]
pub enum Filtered<'a> {
    /// Which of these are stored through a filter that does not run here, so that their content
    /// can be neither compared nor stored.
    Stored(&'a [String]),
    /// Which of these are written through one.
    Written(&'a [String]),
    /// Which files of this commit are, once `git worktree add` checks it out. Refused where the new
    /// checkout could be read under other settings.
    CheckedOut(&'a str),
    /// Which of these are stored through any program, the person's own included: a caller that
    /// stores bytes without a filter must not store them.
    StoredByAny(&'a [String]),
    /// Which files a move from the first commit to the second writes through any program, the person's own
    /// included: such a program may ask a host the commit names.
    MovedByAny(&'a str, &'a str),
}

/// The files the question asks for, in order of name. `options` are `git`'s own, which name the
/// repository when it is not the one around `cwd`. `environment` is the one a run would start from;
/// `None` is this process's.
pub fn filtered_files(
    cwd: &Path,
    options: &[String],
    question: Filtered<'_>,
    environment: Option<Vec<(OsString, OsString)>>,
) -> Result<Vec<String>, HardeningError> {
    let environment = environment.unwrap_or_else(|| std::env::vars_os().collect());
    let git = Asked {
        cwd,
        options: options.to_vec(),
        environment: &environment,
    };
    let mut about = options.to_vec();
    about.push("status".to_string());
    let replaced =
        || config_overrides_for(cwd, &about, &environment).map(|overrides| overrides.replaced);
    let as_bytes = |names: &[String]| names.iter().map(|name| name.clone().into_bytes()).collect();
    let carrying = match question {
        Filtered::Stored(names) => git.carrying(&as_bytes(names), &replaced()?.clean, None)?,
        Filtered::Written(names) => git.carrying(&as_bytes(names), &replaced()?.smudge, None)?,
        Filtered::CheckedOut(commit) => {
            refuse_unread_settings(cwd, &environment)?;
            git.carried_by(commit, &replaced()?.smudge)?
        }
        Filtered::StoredByAny(names) => {
            let claimed =
                ClaimedNames::read(&Place::of(cwd, &about), &environment, CONFIG_OUTPUT_LIMIT)?;
            let mut filters = claimed.filters_through_a_program(End::Clean);
            filters.extend(replaced()?.clean);
            git.carrying(&as_bytes(names), &filters, None)?
        }
        Filtered::MovedByAny(from, to) => {
            let claimed =
                ClaimedNames::read(&Place::of(cwd, &about), &environment, CONFIG_OUTPUT_LIMIT)?;
            let mut filters = claimed.filters_through_a_program(End::Smudge);
            filters.extend(replaced()?.smudge);
            git.carried_by_move(from, to, &filters)?
        }
    };
    Ok(readable(&carrying))
}

/// What is at `name` below `top`: a link itself, not where it leads.
fn on_disk(top: &Path, name: &[u8]) -> Option<Metadata> {
    std::fs::symlink_metadata(top.join(printed_path(name)?)).ok()
}

/// Whether `file` has the time and the size that `git ls-files --debug` prints of its record.
fn is_as_recorded(file: &Metadata, recorded: &[u8]) -> bool {
    let recorded = String::from_utf8_lossy(recorded);
    let after = |label: &str| {
        let value = recorded.split_once(label)?.1;
        let digits = value.split(|sign: char| !sign.is_ascii_digit()).next()?;
        digits.parse::<u64>().ok()
    };
    let modified = file.modified().ok().and_then(|time| {
        let since = time.duration_since(std::time::UNIX_EPOCH).ok()?;
        Some(since.as_secs())
    });
    modified.is_some() && modified == after("mtime: ") && Some(file.len()) == after("size: ")
}

fn readable(names: &Names) -> Vec<String> {
    names
        .iter()
        .map(|name| String::from_utf8_lossy(name).into_owned())
        .collect()
}

/// `git` asked about the repository a run is for: with the run's own options, and as hardened as
/// any other run.
struct Asked<'a> {
    cwd: &'a Path,
    options: Vec<String>,
    environment: &'a Environment,
}

const ASK_TIMEOUT: Duration = Duration::from_secs(60);
const ASK_OUTPUT: usize = 256 * 1024 * 1024;

impl Asked<'_> {
    fn run(
        &self,
        folder: &Path,
        args: &[&str],
        stdin: Option<&[u8]>,
    ) -> Result<GitOutput, HardeningError> {
        let mut all = self.options.clone();
        all.extend(args.iter().map(|arg| (*arg).to_string()));
        let mut invocation = GitInvocation::new(folder, &all);
        invocation.max_output = ASK_OUTPUT;
        invocation.timeout = ASK_TIMEOUT;
        invocation.stdin = stdin;
        invocation.environment = Some(self.environment.to_vec());
        run_git(invocation).map_err(|_| HardeningError::FilteredFilesUnread)
    }

    /// The names `args` prints, each ended by a NUL.
    fn names(&self, folder: &Path, args: &[&str]) -> Result<Names, HardeningError> {
        let output = self.run(folder, args, None)?;
        if !output.success() {
            return Err(HardeningError::FilteredFilesUnread);
        }
        Ok(output
            .stdout
            .split(|byte| *byte == 0)
            .filter(|name| !name.is_empty())
            .map(<[u8]>::to_vec)
            .collect())
    }

    fn top(&self) -> Result<PathBuf, HardeningError> {
        let output = self.run(self.cwd, &["rev-parse", "--show-toplevel"], None)?;
        let printed = output.stdout.strip_suffix(b"\n").unwrap_or(&output.stdout);
        printed_path(printed)
            .filter(|_| output.success())
            .ok_or(HardeningError::FilteredFilesUnread)
    }

    /// Files below `paths` (all when empty) that differ from the last commit and are on disk: a
    /// commit reads each again, a staged one too, and one taken out of the index.
    fn changed(&self, paths: &[&str], new: bool) -> Result<Names, HardeningError> {
        let mut args = vec![
            "status",
            "--porcelain=v1",
            "-z",
            "--no-renames",
            "--ignore-submodules=all",
            if new {
                "--untracked-files=all"
            } else {
                "--untracked-files=no"
            },
            "--",
        ];
        args.extend(paths);
        let rows = self.names(self.cwd, &args)?;
        if rows.is_empty() {
            return Ok(rows);
        }
        let top = self.top()?;
        Ok(rows
            .iter()
            .filter_map(|row| row.get(3..))
            .filter(|name| on_disk(&top, name).is_some())
            .map(<[u8]>::to_vec)
            .collect())
    }

    /// Files below `paths` (all when empty) that a commit of them stores, new ones too when they are
    /// added first.
    fn stored(&self, paths: &[&str], new: bool) -> Result<Names, HardeningError> {
        let mut stored = self.changed(paths, new)?;
        stored.extend(self.edited_unseen(paths)?);
        Ok(stored)
    }

    /// Files below `paths` that `git` is told to assume unchanged and that differ from what it
    /// recorded of them. `git status` leaves them out, and a commit stores them.
    ///
    /// No command compares them, so the recorded time and size do, as `git` itself does first.
    /// `git ls-files --debug` promises no format: a record not understood here counts as edited.
    /// A file marked as left out of the checkout (`S`) is one a commit does not store.
    fn edited_unseen(&self, paths: &[&str]) -> Result<Names, HardeningError> {
        let mut args = vec!["ls-files", "-z", "-v", "--full-name", "--"];
        args.extend(paths);
        let is_assumed = |record: &[u8]| {
            let tag = record.first();
            tag.is_some_and(|tag| tag.is_ascii_lowercase() && *tag != b's')
        };
        if !self
            .names(self.cwd, &args)?
            .iter()
            .any(|row| is_assumed(row))
        {
            return Ok(Names::new());
        }
        args.insert(1, "--debug");
        let output = self.run(self.cwd, &args, None)?;
        if !output.success() {
            return Err(HardeningError::FilteredFilesUnread);
        }
        let top = self.top()?;
        // `<tag> <name> NUL`, then what `git` recorded, up to the line that ends with its flags.
        let mut found = Names::new();
        let mut rest = output.stdout.as_slice();
        while let Some(end) = rest.iter().position(|byte| *byte == 0) {
            let (record, after) = rest.split_at(end);
            let after = after.get(1..).unwrap_or_default();
            let flags = after.windows(7).position(|window| window == b"\tflags:");
            let line_end = flags.and_then(|at| {
                let line = after.get(at..)?.iter().position(|byte| *byte == b'\n')?;
                Some(at + line + 1)
            });
            let (recorded, next) = after.split_at(line_end.unwrap_or(after.len()));
            rest = next;
            let Some(name) = record.get(2..).filter(|_| is_assumed(record)) else {
                continue;
            };
            if let Some(file) = on_disk(&top, name)
                && !is_as_recorded(&file, recorded)
            {
                found.insert(name.to_vec());
            }
        }
        Ok(found)
    }

    /// Files below `paths` (all when empty) that `source` holds, or the index.
    fn held(&self, source: Option<&str>, paths: &[&str]) -> Result<Names, HardeningError> {
        let mut args = match source {
            Some(source) => vec!["ls-tree", "-r", "-z", "--name-only", "--full-name", source],
            None => vec!["ls-files", "-z", "--full-name"],
        };
        args.push("--");
        args.extend(paths);
        self.names(self.cwd, &args)
    }

    /// The files of `commit` that carry one of `filters` once it is checked out.
    fn carried_by(
        &self,
        commit: &str,
        filters: &BTreeSet<String>,
    ) -> Result<Names, HardeningError> {
        if filters.is_empty() {
            return Ok(Names::new());
        }
        let args = ["ls-tree", "-r", "-z", "--name-only", "--full-tree", commit];
        self.carrying(&self.names(self.cwd, &args)?, filters, Some(commit))
    }

    /// The files of `to` that carry one of `filters` and differ from `from`.
    fn carried_by_move(
        &self,
        from: &str,
        to: &str,
        filters: &BTreeSet<String>,
    ) -> Result<Names, HardeningError> {
        if filters.is_empty() {
            return Ok(Names::new());
        }
        let args = [
            "diff",
            "--name-only",
            "-z",
            "--no-renames",
            "--diff-filter=d",
            from,
            to,
        ];
        self.carrying(&self.names(self.cwd, &args)?, filters, Some(to))
    }

    /// The files merging `commit` into `HEAD` would write through a filter that does not run, and
    /// the changed ones it would have `git` store: before a merge that is no fast-forward `git`
    /// keeps the person's unsaved edits as a stash commit.
    fn carried_by_merge(
        &self,
        commit: &str,
        replaced: &ReplacedFilters,
    ) -> Result<Names, HardeningError> {
        let holds = |older: &str, newer: &str| {
            let args = ["merge-base", "--is-ancestor", older, newer];
            self.run(self.cwd, &args, None)
                .map(|output| output.success())
        };
        if holds(commit, "HEAD")? {
            return Ok(Names::new());
        }
        // The result itself, so a file a rename on one side moves is found where the merge puts it.
        let args = [
            "merge-tree",
            "--write-tree",
            "--no-messages",
            "-z",
            "HEAD",
            commit,
        ];
        let merged = self.run(self.cwd, &args, None)?;
        let tree = merged.stdout.split(|byte| *byte == 0).next();
        let tree = tree
            .filter(|tree| !tree.is_empty() && matches!(merged.code, Some(0 | 1)))
            .and_then(|tree| std::str::from_utf8(tree).ok())
            .ok_or(HardeningError::FilteredFilesUnread)?;
        let args = [
            "diff",
            "--name-only",
            "-z",
            "--no-renames",
            "--diff-filter=d",
            "HEAD",
            tree,
        ];
        let written = self.names(self.cwd, &args)?;
        let mut found = self.carrying(&written, &replaced.smudge, Some(tree))?;
        if !holds("HEAD", commit)? {
            found.extend(self.carrying(&self.changed(&[], false)?, &replaced.clean, None)?);
        }
        Ok(found)
    }

    /// Those of `names` that carry one of `filters`, by the attributes of the working tree and of
    /// the index, or of `source` when the run takes the files from there.
    fn carrying(
        &self,
        names: &Names,
        filters: &BTreeSet<String>,
        source: Option<&str>,
    ) -> Result<Names, HardeningError> {
        if names.is_empty() || filters.is_empty() {
            return Ok(Names::new());
        }
        let top = self.top()?;
        let from = match source {
            // `--source` needs Git 2.40, so it is asked for only where the index does not hold the
            // same attributes.
            Some(source) if self.brings_attributes(source)? => format!("--source={source}"),
            _ => "--cached".to_string(),
        };
        let mut asked = Vec::new();
        for name in names {
            asked.extend_from_slice(name);
            asked.push(0);
        }
        let mut found = Names::new();
        for from in [None, Some(from.as_str())] {
            let mut args = vec!["check-attr"];
            args.extend(from);
            args.extend(["-z", "--stdin", "filter"]);
            let output = self.run(&top, &args, Some(&asked))?;
            if !output.success() {
                return Err(HardeningError::FilteredFilesUnread);
            }
            // `<name> NUL filter NUL <value> NUL`.
            let fields: Vec<&[u8]> = output.stdout.split(|byte| *byte == 0).collect();
            for [name, _, value] in fields.as_chunks::<3>().0 {
                if std::str::from_utf8(value).is_ok_and(|value| filters.contains(value)) {
                    found.insert(name.to_vec());
                }
            }
        }
        Ok(found)
    }

    /// Whether some `.gitattributes` of `source` differs from the index's.
    fn brings_attributes(&self, source: &str) -> Result<bool, HardeningError> {
        let args = [
            "diff",
            "--cached",
            "--name-only",
            "-z",
            "--no-renames",
            source,
        ];
        let differing = self.names(self.cwd, &args)?;
        Ok(differing
            .iter()
            .filter_map(|name| name.rsplit(|byte| *byte == b'/').next())
            .any(|name| name == b".gitattributes"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_verb_the_app_changes_files_with_says_which_files() {
        let stored = |paths: Vec<&'static str>, new| Touched::Stored { paths, new };
        let written = |source, paths: Vec<&'static str>| Touched::Written { source, paths };
        for (args, touched) in [
            (vec!["add", "--", "a", "b"], stored(vec!["a", "b"], true)),
            (
                vec!["commit", "-m", "x", "--", "."],
                stored(vec!["."], false),
            ),
            (vec!["commit", "-am", "x"], stored(vec![], false)),
            (vec!["commit", "-m", "x"], Touched::None),
            (
                vec!["restore", "--source=HEAD", "--staged", "--", "a"],
                written(Some("HEAD"), vec!["a"]),
            ),
            (
                vec!["checkout", "1f", "--", "a"],
                written(Some("1f"), vec!["a"]),
            ),
            (vec!["checkout", "--", "a"], written(None, vec!["a"])),
            (
                vec!["-c", "a=b", "worktree", "add", "-q", "/w", "1f"],
                Touched::CheckedOut("1f"),
            ),
            (vec!["worktree", "remove", "/w"], Touched::None),
            (vec!["pull", "--no-rebase", ".", "x"], Touched::Merged("x")),
            (vec!["status", "--", "add"], Touched::None),
            (vec!["--version"], Touched::None),
        ] {
            assert_eq!(Touched::by(&args), touched, "{args:?}");
        }
    }

    #[test]
    fn a_verb_nobody_listed_may_touch_any_file() {
        for args in [
            vec!["pull", "--no-rebase"],
            vec!["checkout", "main"],
            vec!["restore", "a"],
            vec!["restore", "-s", "HEAD", "--", "a"],
            vec!["checkout", "-B", "main", "--", "a"],
            vec!["switch", "main"],
            vec!["stash", "push"],
            vec!["a-later-verb"],
        ] {
            assert_eq!(Touched::by(&args), Touched::Any, "{args:?}");
        }
    }
}
