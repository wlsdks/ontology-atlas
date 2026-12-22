//! Files whose filter does not run here, and the runs that must leave them alone.
//!
//! A filter that only the repository's own config names never runs (`crate::config_overrides`). A
//! run that compares can take the content as it is. One that stores or writes files cannot: a tool
//! that encrypts files in `git` registers its filter in just that place, so `git` would store plain
//! text, or write the encrypted form over the document. Two guards keep such a run away from them:
//!
//! - before it starts, `git` says which of the files it would store or write carry such a filter
//!   (`git check-attr`), and with any the run is refused with their names ([`refuse_filtered_files`]);
//! - its filter value makes `git` stop ([`ContentUse`]), for a file that changed since that answer
//!   and for a `git` that a hook starts, which inherits the value.
//!
//! A verb this module does not know gets both, so a command added later is covered as it is.

use std::collections::BTreeSet;
use std::ffi::OsString;
use std::fs::Metadata;
use std::path::{Component, Path, PathBuf};
use std::time::Duration;

use crate::HardeningError;
use crate::argv::{subcommand_at, subcommand_of};
use crate::config_overrides::config_overrides_for;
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

    fn is_empty(&self) -> bool {
        self.clean.is_empty() && self.smudge.is_empty()
    }
}

/// These only look at files, so a filter that does not run passes the content on.
const COMPARING: [&str; 2] = ["diff", "status"];

/// These store no file of the working tree themselves, but compare them, and a merge first has
/// another `git` store the person's unsaved edits.
const LOOKING: [&str; 5] = ["checkout", "merge", "pull", "restore", "worktree"];

/// A clean filter for `git`'s own look at a file it does not store. A `git` started by a hook or by
/// a merge is given `GIT_INDEX_FILE`, which this crate takes from every run it starts, so what that
/// one would store is refused.
const OWN_LOOK: &str = "test -z \"$GIT_INDEX_FILE\" && cat";

/// A filter value is one argument, and Linux allows one 128 KiB.
const VALUE_LIMIT: usize = 64 * 1024;

/// What a run does with the content of files whose filter does not run.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ContentUse {
    Compares,
    /// Stores or writes. The value is what a replaced clean filter is given; an empty one starts
    /// nothing, at which `git` stops when the filter is required.
    Changes {
        clean: String,
    },
}

impl ContentUse {
    pub(crate) fn of<S: AsRef<str>>(cwd: &Path, args: &[S]) -> Self {
        let clean = match subcommand_of(args) {
            Some(verb) if COMPARING.contains(&verb) => return Self::Compares,
            Some(verb) if LOOKING.contains(&verb) => OWN_LOOK.to_string(),
            Some("commit") => clean_outside(cwd, &paths_of(args)).unwrap_or_default(),
            _ => String::new(),
        };
        Self::Changes { clean }
    }

    /// The value at which `git` stops instead of passing content through `end` of a filter that
    /// does not run; `None` where it may pass.
    pub(crate) fn stops(&self, end: End) -> Option<&str> {
        match (self, end) {
            (Self::Compares, _) => None,
            (Self::Changes { clean }, End::Clean) => Some(clean),
            (Self::Changes { .. }, End::Smudge) => Some(""),
        }
    }
}

/// The clean filter of a commit of `paths`: `git` compares every file of the repository on the way,
/// so [`OWN_LOOK`] for one outside them, and a failure for one the commit would store. `None` when
/// the paths are not relative to the top, as what `git` calls a file (`%f`) is.
///
/// A file lies below a path when one of its folders is that file on disk (`-ef`), whatever the
/// spelling: on macOS `git` composes a name saved letter by letter, for the index and for `%f`, and
/// a file system may tell no case apart. The names are compared as well, for one that is gone.
fn clean_outside(cwd: &Path, paths: &[&str]) -> Option<String> {
    let is_plain = |path: &&str| {
        let mut parts = Path::new(path).components();
        !path.is_empty() && parts.all(|part| matches!(part, Component::Normal(_)))
    };
    if paths.is_empty() || !paths.iter().all(is_plain) || !cwd.join(".git").exists() {
        return None;
    }
    let quoted: Vec<String> = paths
        .iter()
        .map(|path| {
            // In quotes the shell takes every other sign as it is; `git` reads `%%` as `%`.
            let path = path.trim_end_matches('/').replace('\'', "'\\''");
            format!("'{}'", path.replace('%', "%%"))
        })
        .collect();
    let value = format!(
        "f=%f; while :; do \
         for p in {}; do if [ \"$f\" = \"$p\" ] || [ \"$f\" -ef \"$p\" ]; then exit 1; fi; done; \
         case $f in */*) f=${{f%%/*}};; *) break;; esac; done; {OWN_LOOK}",
        quoted.join(" ")
    );
    (value.len() <= VALUE_LIMIT).then_some(value)
}

/// What follows `--`.
fn paths_of<S: AsRef<str>>(args: &[S]) -> Vec<&str> {
    args.iter()
        .map(AsRef::as_ref)
        .skip_while(|arg| *arg != "--")
        .skip(1)
        .collect()
}

/// These write no file of the working tree, and store one only through a filter that stops them.
const WRITES_NO_FILE: [&str; 27] = [
    "branch",
    "cat-file",
    "check-attr",
    "check-ignore",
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
    "status",
    "symbolic-ref",
    "update-index",
    "update-ref",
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
            verb if WRITES_NO_FILE.contains(&verb) => Self::None,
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
    /// Which files a commit of these paths would store through one, new ones too.
    Committed(&'a [&'a str]),
    /// Which of these are written through one.
    Written(&'a [String]),
    /// Which files of this commit are.
    CheckedOut(&'a str),
    /// Which of these are stored through any program, the person's own included: a caller that
    /// stores bytes without a filter must not store them.
    StoredByAny(&'a [String]),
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
    let replaced =
        || config_overrides_for(cwd, &["status"], &environment).map(|overrides| overrides.replaced);
    let named = |names: &[String]| names.iter().map(|name| name.clone().into_bytes()).collect();
    let carrying = match question {
        Filtered::Stored(names) => git.carrying(&named(names), &replaced()?.clean, None)?,
        Filtered::Committed(paths) => {
            let clean = replaced()?.clean;
            if clean.is_empty() {
                return Ok(Vec::new());
            }
            git.carrying(&git.stored(paths, true)?, &clean, None)?
        }
        Filtered::Written(names) => git.carrying(&named(names), &replaced()?.smudge, None)?,
        Filtered::CheckedOut(commit) => git.carried_by(commit, &replaced()?.smudge)?,
        Filtered::StoredByAny(names) => {
            let place = Place::Around(cwd.to_path_buf());
            let claimed = ClaimedNames::read(&place, &environment, CONFIG_OUTPUT_LIMIT)?;
            let mut filters = claimed.filters_through_a_program(End::Clean);
            filters.extend(replaced()?.clean);
            git.carrying(&named(names), &filters, None)?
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
        invocation.timeout = Some(ASK_TIMEOUT);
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
            (vec!["commit", "-m", "x"], stored(vec![], false)),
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
    fn a_verb_nobody_listed_may_touch_any_file_and_store_none() {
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
        let later = ContentUse::of(Path::new("."), &["a-later-verb"]);
        assert_eq!(later.stops(End::Clean), Some(""));
        assert_eq!(later.stops(End::Smudge), Some(""));
    }

    #[test]
    fn a_commit_passes_only_files_outside_its_paths_to_gits_own_look() {
        let folder = tempfile::tempdir().expect("folder");
        std::fs::create_dir(folder.path().join(".git")).expect("git folder");
        let clean = |paths: &[&str]| clean_outside(folder.path(), paths);
        let value = clean(&["docs/", "it's 100%"]).expect("a filter");
        assert!(
            value.contains(r"for p in 'docs' 'it'\''s 100%%'; do"),
            "{value}"
        );
        assert!(value.ends_with(OWN_LOOK), "{value}");
        let long = "x".repeat(VALUE_LIMIT);
        for paths in [&[][..], &["."], &["../a"], &["/a"], &["a", ""], &[&long]] {
            assert_eq!(clean(paths), None, "{paths:?}");
        }
        assert_eq!(clean_outside(&folder.path().join("below"), &["a"]), None);
    }
}
