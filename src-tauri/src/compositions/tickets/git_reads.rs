//! What is asked of Git beside [`GitNow`]: what a work changed, what that is counted from, and the branches
//! main does not have.

use std::collections::{HashMap, HashSet};
use std::path::Path;

use atlas_contract::{Count, Moment};
use hardened_git::{GitInvocation, GitRunError, exact_second, run_git};
use work_tickets::{Landed, Ticket};

use super::operations::LinesChanged;

/// Names and numbers, of a change of any size.
const MOST_OUTPUT: usize = 64 * 1024 * 1024;

/// What Git printed where it exited 0.
fn printed(folder: &Path, args: &[&str]) -> Option<Vec<u8>> {
    printed_for(folder, args, None)
}

fn printed_for(folder: &Path, args: &[&str], stdin: Option<&[u8]>) -> Option<Vec<u8>> {
    let args: Vec<String> = args.iter().map(ToString::to_string).collect();
    let mut invocation = GitInvocation::new(folder, &args);
    invocation.max_output = MOST_OUTPUT;
    invocation.stdin = stdin;
    let output = run_git(invocation).ok()?;
    output.success().then_some(output.stdout)
}

fn line(folder: &Path, args: &[&str]) -> Option<String> {
    let printed = String::from_utf8(printed(folder, args)?).ok()?;
    printed.lines().next().map(str::to_string)
}

fn is_ancestor(folder: &Path, older: &str, newer: &str) -> bool {
    printed(folder, &["merge-base", "--is-ancestor", older, newer]).is_some()
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Changed {
    /// From the top of the repository: the name it has, then the one it had where it moved.
    pub(super) names: Vec<String>,
    pub(super) lines: Option<LinesChanged>,
    /// When it last changed on the disk; `None` of a file told by commits alone, and of one that is gone.
    pub(super) on_disk_at: Option<Moment>,
}

impl Changed {
    pub(super) fn path(&self) -> &str {
        self.names.first().map_or("", String::as_str)
    }
}

/// The names alone, of a repository of a few million files.
const MOST_NAMES: usize = 512 * 1024 * 1024;

/// Every file the index of the worktree at `top` has, from its top.
pub(super) fn files_followed(top: &Path) -> Option<Vec<String>> {
    let args = ["ls-files", "-z"].map(ToString::to_string);
    let mut invocation = GitInvocation::new(top, &args);
    invocation.max_output = MOST_NAMES;
    let output = run_git(invocation).ok()?;
    let names = output.success().then(|| output.stdout_text())?;
    Some(names.split_terminator('\0').map(str::to_string).collect())
}

/// The commit `HEAD` is at, in a repository that has every commit before it.
pub(super) fn whole_history_to(folder: &Path) -> Option<String> {
    let args = ["rev-parse", "--is-shallow-repository", "HEAD"];
    let printed = String::from_utf8(printed(folder, &args)?).ok()?;
    let (is_shallow, head) = printed.trim_end().split_once('\n')?;
    (is_shallow == "false").then(|| head.to_string())
}

/// How the changes of notes are printed, the file names from `folder`, whatever the person set.
const LINES_THAT_WENT: [&str; 10] = [
    "-p",
    "-U0",
    "--no-color",
    "--no-renames",
    "--no-ext-diff",
    "--no-textconv",
    "--submodule=short",
    "--relative",
    "--src-prefix=a/",
    "--dst-prefix=b/",
];

/// Git ran out of time or failed; asked again, it may tell.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct GitFailed;

/// The changes of the files in `folder` since the second `since`, the newest commit first: of each a NUL, the
/// second `HEAD` got it at and what `git diff` prints. A merge counts as what it brought.
/// `None` where that is more than [`MOST_OF_A_MAP`].
pub(super) fn changes_since(folder: &Path, since: i64) -> Result<Option<String>, GitFailed> {
    let since = format!("--since={}", exact_second(since));
    let mut args = vec![
        "-c",
        "core.quotepath=false",
        "-c",
        "log.showRoot=true",
        "log",
    ];
    args.extend(LINES_THAT_WENT);
    args.extend([
        "--first-parent",
        "--diff-merges=first-parent",
        "--format=%x00%ct",
    ]);
    args.extend([&since, "HEAD", "--", "."]);
    lines_that_went(folder, &args)
}

/// [`changes_since`] of what is not committed.
pub(super) fn changes_on_disk(folder: &Path) -> Result<Option<String>, GitFailed> {
    let mut args = vec!["-c", "core.quotepath=false", "diff"];
    args.extend(LINES_THAT_WENT);
    args.extend(["HEAD", "--", "."]);
    lines_that_went(folder, &args)
}

/// Three months of a map of 2,000 notes print some 40 MB.
const MOST_OF_A_MAP: usize = 128 * 1024 * 1024;

fn lines_that_went(folder: &Path, args: &[&str]) -> Result<Option<String>, GitFailed> {
    let args: Vec<String> = args.iter().map(ToString::to_string).collect();
    let mut invocation = GitInvocation::new(folder, &args);
    invocation.max_output = MOST_OF_A_MAP;
    let output = match run_git(invocation) {
        Ok(output) if output.success() => output,
        Err(GitRunError::OutputTooLarge) => return Ok(None),
        Ok(_) | Err(_) => return Err(GitFailed),
    };
    let text = String::from_utf8(output.stdout);
    let text = text.unwrap_or_else(|error| String::from_utf8_lossy(error.as_bytes()).into_owned());
    Ok(Some(text))
}

/// The files that differ between the two commits. `None` where Git does not have one of them any more.
pub(super) fn committed(folder: &Path, base: &str, commit: &str) -> Option<Vec<Changed>> {
    let args = [
        "diff",
        "--numstat",
        "-z",
        "--no-color",
        "-M",
        "-l1000",
        base,
        commit,
        "--",
    ];
    let printed = printed(folder, &args)?;
    let mut fields = printed
        .split(|byte| *byte == 0)
        .map(|field| String::from_utf8_lossy(field).into_owned());
    let mut changed = Vec::new();
    while let Some(row) = fields.next() {
        let mut parts = row.splitn(3, '\t');
        let (Some(added), Some(removed), Some(name)) = (parts.next(), parts.next(), parts.next())
        else {
            continue;
        };
        let names = if name.is_empty() {
            let (Some(before), Some(now)) = (fields.next(), fields.next()) else {
                break;
            };
            vec![now, before]
        } else {
            vec![name.to_string()]
        };
        let count = |text: &str| text.parse().ok().map(Count::of);
        // A picture has `-` for both.
        let lines = count(added).zip(count(removed));
        changed.push(Changed {
            names,
            lines: lines.map(|(added, removed)| LinesChanged { added, removed }),
            on_disk_at: None,
        });
    }
    Some(changed)
}

/// What later commits took back, by what those call it.
#[derive(Debug, Default)]
struct TakenBack {
    /// Whole, or short as from `git revert --reference`.
    commits: HashSet<String>,
    pulls: HashSet<u64>,
}

/// Git abbreviates to no fewer letters by itself.
const SHORTEST_NAME: usize = 7;

impl TakenBack {
    fn has(&self, commit: &str, subject: &str) -> bool {
        self.commits.contains(commit)
            || self.commits.iter().any(|name| commit.starts_with(name))
            || pull_of(subject).is_some_and(|pull| self.pulls.contains(&pull))
    }
}

/// The pull request that brought a commit, as GitHub writes it in the subject.
fn pull_of(subject: &str) -> Option<u64> {
    let merged = subject.strip_prefix("Merge pull request #");
    let number = merged
        .and_then(|rest| rest.split_once(" from "))
        .map(|(number, _)| number);
    let squashed = || {
        subject
            .strip_suffix(')')?
            .rsplit_once("(#")
            .map(|(_, at)| at)
    };
    number.or_else(squashed)?.parse().ok()
}

/// `Revert "the subject (#12)"`.
fn pull_in_title(subject: &str) -> Option<u64> {
    let (title, _) = subject.strip_prefix("Revert \"")?.rsplit_once('"')?;
    pull_of(title)
}

/// `Reverts #12` or `Reverts owner/name#12`, and nothing else on the line.
fn pull_in_line(line: &str) -> Option<u64> {
    let named = line.trim_end().strip_prefix("Reverts ")?;
    let (repository, number) = named.trim_end_matches('.').split_once('#')?;
    let is_plain = !repository.contains(char::is_whitespace);
    is_plain.then(|| number.parse().ok()).flatten()
}

/// Which of the commits `landed` in main the later ones up to `tips`, made since the second `since`, took
/// back: by `This reverts commit` as Git writes it, or by the number of the pull request as GitHub does.
/// One whose taking back was taken back itself is none of them.
pub(super) fn taken_back(
    folder: &Path,
    tips: &[String],
    since: i64,
    landed: &[String],
) -> Option<HashSet<String>> {
    if tips.is_empty() {
        return None;
    }
    let since = format!("--since={}", exact_second(since));
    let mut args = vec![
        "log",
        "-z",
        "--topo-order",
        &since,
        // Whatever the person's `grep.patternType` is.
        "--basic-regexp",
        "--grep=^This reverts commit ",
        "--grep=^Reverts .*#[0-9]",
        "--grep=^Revert \".*(#[0-9]",
        "--format=%H%n%B",
    ];
    args.extend(tips.iter().map(String::as_str));
    args.push("--");
    let printed = printed(folder, &args)?;
    let mut taken_back = TakenBack::default();
    // The newest first, so of each it is known by then whether it still holds.
    for commit in printed.split(|byte| *byte == 0) {
        let commit = String::from_utf8_lossy(commit);
        let (commit, message) = commit.split_once('\n').unwrap_or_default();
        let subject = message.lines().next().unwrap_or_default();
        if taken_back.has(commit, subject) {
            continue;
        }
        let named = (message.lines()).filter_map(|line| line.strip_prefix("This reverts commit "));
        let named =
            named.filter_map(|name| name.split(|one: char| !one.is_ascii_hexdigit()).next());
        let named = named.filter(|name| name.len() >= SHORTEST_NAME);
        taken_back.commits.extend(named.map(str::to_string));
        taken_back.pulls.extend(pull_in_title(subject));
        taken_back
            .pulls
            .extend(message.lines().filter_map(pull_in_line));
    }
    let subjects = if taken_back.pulls.is_empty() {
        HashMap::new()
    } else {
        subjects_of(folder, landed)?
    };
    let subject_of = |commit: &str| subjects.get(commit).map_or("", String::as_str);
    let went = landed
        .iter()
        .filter(|commit| taken_back.has(commit, subject_of(commit)));
    Some(went.cloned().collect())
}

/// Without those Git has cleared away.
fn subjects_of(folder: &Path, commits: &[String]) -> Option<HashMap<String, String>> {
    let args = [
        "log",
        "--no-walk=unsorted",
        "--ignore-missing",
        "--format=%H %s",
        "--stdin",
    ];
    let printed = printed_for(folder, &args, Some(commits.join("\n").as_bytes()))?;
    let rows = String::from_utf8_lossy(&printed).into_owned();
    let read = rows.lines().filter_map(|row| row.split_once(' '));
    let read = read.map(|(commit, subject)| (commit.to_string(), subject.to_string()));
    Some(read.collect())
}

/// Where the changes up to `commit` are counted from: the newest commit of main it has, or `start` where the
/// work began later on its branch.
pub(super) fn base_of(
    folder: &Path,
    start: Option<&str>,
    commit: &str,
    main_tips: &[String],
) -> Option<String> {
    let mut args = vec!["merge-base", commit];
    args.extend(main_tips.iter().map(String::as_str));
    let fork = (!main_tips.is_empty())
        .then(|| line(folder, &args))
        .flatten();
    let start = start.filter(|start| is_ancestor(folder, start, commit));
    match (fork, start) {
        (Some(fork), Some(start)) if is_ancestor(folder, &fork, start) => Some(start.to_string()),
        (Some(fork), _) => Some(fork),
        (None, start) => start.map(str::to_string),
    }
}

/// [`base_of`] once main has the work, for main has all of it then: as main stood before.
pub(super) fn base_before(folder: &Path, ticket: &Ticket, landed: &Landed) -> Option<String> {
    let commit = ticket.commit.as_deref()?;
    let start = ticket.start.as_deref();
    let before = line(
        folder,
        &["rev-parse", "--verify", &format!("{}^1", landed.commit)],
    );
    if landed.commit == commit {
        // It was made on main, or main was moved up to it, so there is no other line to count from.
        let start = start.filter(|start| is_ancestor(folder, start, commit));
        return start.map(str::to_string).or(before);
    }
    base_of(folder, start, commit, &[before?])
}

/// What a work's commits say of themselves.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Made {
    pub(super) commit: String,
    pub(super) at: Moment,
    pub(super) subject: String,
}

/// The newest first, at most `most`, without the merges that only bring main along. `None` where Git does
/// not have one of the two commits any more.
pub(super) fn made_between(
    folder: &Path,
    base: &str,
    commit: &str,
    most: usize,
) -> Option<Vec<Made>> {
    let most = format!("--max-count={most}");
    let between = format!("{base}..{commit}");
    let args = [
        "log",
        "--no-merges",
        "--first-parent",
        "--format=%H %ct %s",
        &most,
        &between,
        "--",
    ];
    let rows = String::from_utf8_lossy(&printed(folder, &args)?).into_owned();
    let read = rows.lines().filter_map(|row| {
        let mut fields = row.splitn(3, ' ');
        Some(Made {
            commit: fields.next()?.to_string(),
            at: moment(fields.next()?)?,
            subject: fields.next().unwrap_or_default().to_string(),
        })
    });
    Some(read.collect())
}

pub(super) fn committed_at(folder: &Path, commit: &str) -> Option<Moment> {
    moment(&line(folder, &["show", "-s", "--format=%ct", commit])?)
}

/// [`committed_at`] of many at once, without those Git has cleared away. `None` where it did not answer.
pub(super) fn all_committed_at(folder: &Path, commits: &[&str]) -> Option<HashMap<String, Moment>> {
    let args = [
        "log",
        "--no-walk=unsorted",
        "--ignore-missing",
        "--format=%H %ct",
        "--stdin",
    ];
    let printed = printed_for(folder, &args, Some(commits.join("\n").as_bytes()))?;
    let rows = String::from_utf8_lossy(&printed).into_owned();
    let read = rows.lines().filter_map(|row| {
        let (commit, at) = row.split_once(' ')?;
        Some((commit.to_string(), moment(at)?))
    });
    Some(read.collect())
}

fn moment(seconds: &str) -> Option<Moment> {
    let seconds: i64 = seconds.trim().parse().ok()?;
    Moment::at_epoch_ms(seconds.checked_mul(1000)?)
}

/// The branches with commits that no tip of main has, each with its newest commit and the time of that.
pub(super) fn not_in_main(folder: &Path, main_tips: &[String]) -> Vec<(String, String, Moment)> {
    if main_tips.is_empty() {
        return Vec::new();
    }
    let without: Vec<String> = main_tips
        .iter()
        .map(|tip| format!("--no-merged={tip}"))
        .collect();
    let mut args = vec!["for-each-ref"];
    args.extend(without.iter().map(String::as_str));
    args.extend([
        "--format=%(objectname) %(committerdate:unix) %(refname)",
        "refs/heads/",
    ]);
    let rows = printed(folder, &args).unwrap_or_default();
    let rows = String::from_utf8_lossy(&rows).into_owned();
    let read = rows.lines().filter_map(|row| {
        let mut fields = row.splitn(3, ' ');
        let (commit, at) = (fields.next()?, moment(fields.next()?)?);
        let branch = fields.next()?.strip_prefix("refs/heads/")?;
        Some((branch.to_string(), commit.to_string(), at))
    });
    read.collect()
}
