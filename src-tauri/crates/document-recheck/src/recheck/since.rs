//! Every commit that touched a part's cited files since its document was last checked, so a change
//! of behaviour is seen behind the tidy-up that came after it.

use serde::Serialize;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

use hardened_git::RepoPath;

use super::is_commit_name;
use crate::runner::{run_git, run_git_with_input};

/// Commits one read follows; past it, what a part's changes were is not known.
const MAX_COMMITS: usize = 50_000;
/// Commit names one `git merge-base` takes, well under a platform's command-line limit.
const MERGE_BASE_PAGE: usize = 256;

/// What one commit says of itself.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangeSince {
    pub(super) commit: String,
    pub(super) committed_at: String,
    pub(super) subject: String,
    /// Its message holds a `BREAKING CHANGE` note.
    pub(super) breaking: bool,
    /// Its message says it reverts a commit.
    pub(super) reverts: bool,
}

/// A commit that touched a part's code, and the first file the part cites of those it touched.
pub(super) struct Touch {
    pub(super) commit: String,
    pub(super) file: String,
}

/// One part's cited files and the commit of their repository its document was last checked at.
pub(super) struct Checked<'a> {
    pub(super) at: &'a str,
    pub(super) files: Vec<RepoPath>,
}

/// Commits by place with the places of their parents, from `head` and the checked commits, which may
/// stand on the branch beside it, down to what every checked commit holds.
struct Graph {
    place: HashMap<String, usize>,
    parents: Vec<Vec<usize>>,
}

impl Graph {
    fn read(root: &Path, head: &str, checked: &[&str], base: Option<&str>) -> Option<Self> {
        let limit = format!("--max-count={}", MAX_COMMITS + 1);
        let below = base.map(|base| format!("^{base}"));
        let ends = std::iter::once(head).chain(checked.iter().copied());
        let input: String = ends
            .chain(below.as_deref())
            .map(|end| format!("{end}\n"))
            .collect();
        let args = ["rev-list", "--parents", &limit, "--stdin"];
        let out = run_git_with_input(root, &args, input.as_bytes()).ok()?;
        if !out.success() {
            return None;
        }
        let printed = out.stdout_text();
        let place: HashMap<String, usize> = printed
            .lines()
            .filter_map(|line| line.split(' ').next().map(str::to_string))
            .enumerate()
            .map(|(at, commit)| (commit, at))
            .collect();
        if place.len() > MAX_COMMITS {
            return None;
        }
        let parents_of = |line: &str| {
            let parents = line.split(' ').skip(1);
            parents
                .filter_map(|name| place.get(name).copied())
                .collect()
        };
        let parents = printed.lines().map(parents_of).collect();
        Some(Self { place, parents })
    }

    /// Whether each commit of the graph is `from` or one of its ancestors. O(commits).
    fn held_by(&self, from: &str) -> Vec<bool> {
        let mut held = vec![false; self.parents.len()];
        let mut open: Vec<usize> = self.place.get(from).copied().into_iter().collect();
        while let Some(at) = open.pop() {
            if let Some(seen) = held.get_mut(at)
                && !std::mem::replace(seen, true)
            {
                open.extend(self.parents.get(at).into_iter().flatten());
            }
        }
        held
    }
}

/// For each of `parts`, newest first, the commits in `head` and not in the commit it was checked at
/// that touched one of its files. `None` when Git cannot say or the history is too long.
/// O(checked commits × commits + touched files) after three runs of Git.
pub(super) fn commits_since(
    root: &Path,
    head: &str,
    parts: &[Checked<'_>],
) -> Option<Vec<Vec<Touch>>> {
    let checked: Vec<&str> = {
        let mut seen = HashSet::new();
        let names = parts.iter().map(|part| part.at);
        names.filter(|at| seen.insert(*at)).collect()
    };
    let base = common_base(root, &checked)?;
    let graph = Graph::read(root, head, &checked, base.as_deref())?;
    let touching = touching(root, head, base.as_deref(), parts)?;
    let known_at: HashMap<&str, Vec<bool>> = checked
        .into_iter()
        .map(|at| (at, graph.held_by(at)))
        .collect();
    let since = |part: &Checked<'_>| {
        let known = known_at.get(part.at)?;
        let mut touches: BTreeMap<usize, Touch> = BTreeMap::new();
        for file in &part.files {
            for commit in touching.get(file.as_str()).into_iter().flatten() {
                let place = graph.place.get(commit).copied();
                let Some(at) = place.filter(|at| known.get(*at) == Some(&false)) else {
                    continue;
                };
                touches.entry(at).or_insert_with(|| Touch {
                    commit: commit.clone(),
                    file: file.as_str().to_string(),
                });
            }
        }
        Some(touches.into_values().collect())
    };
    parts.iter().map(since).collect()
}

/// A commit every one of `commits` holds; `Some(None)` when they share none.
#[expect(
    clippy::option_option,
    reason = "the outer None is a refusal, the inner None an answer"
)]
fn common_base(root: &Path, commits: &[&str]) -> Option<Option<String>> {
    let mut base: Option<String> = None;
    for page in commits.chunks(MERGE_BASE_PAGE) {
        let mut args = vec!["merge-base", "--octopus"];
        args.extend(base.as_deref());
        args.extend(page);
        let out = run_git(root, &args).ok()?;
        let found = out.stdout.trim();
        if !out.success && !out.stderr.trim().is_empty() {
            return None;
        }
        if !is_commit_name(found) {
            return Some(None);
        }
        base = Some(found.to_string());
    }
    Some(base)
}

/// By file, the commits from `head` down to `base` that touched it, a merge that settled a conflict
/// in it included.
fn touching(
    root: &Path,
    head: &str,
    base: Option<&str>,
    parts: &[Checked<'_>],
) -> Option<HashMap<String, Vec<String>>> {
    let mut input = format!("{head}\n");
    if let Some(base) = base {
        input.push_str(&format!("^{base}\n"));
    }
    input.push_str("--\n");
    let files: HashSet<&str> = parts
        .iter()
        .flat_map(|part| part.files.iter().map(RepoPath::as_str))
        .collect();
    if files.is_empty() {
        return Some(HashMap::new());
    }
    for file in files {
        input.push_str(file);
        input.push('\n');
    }
    let args = [
        "log",
        "--stdin",
        "-z",
        "-c",
        "--name-only",
        "--no-renames",
        "--format=%x1e%H",
    ];
    let out = run_git_with_input(root, &args, input.as_bytes()).ok()?;
    if !out.success() {
        return None;
    }
    let mut touching: HashMap<String, Vec<String>> = HashMap::new();
    for record in out.stdout_text().split('\u{1e}').skip(1) {
        let mut fields = record.split(['\0', '\n']).filter(|field| !field.is_empty());
        let commit = fields.next()?;
        for file in fields {
            let commits = touching.entry(file.to_string()).or_default();
            commits.push(commit.to_string());
        }
    }
    Some(touching)
}

/// What each of `commits` says of itself, in one run of Git.
pub(super) fn described(
    root: &Path,
    commits: &HashSet<&String>,
) -> Option<HashMap<String, ChangeSince>> {
    if commits.is_empty() {
        return Some(HashMap::new());
    }
    let input: String = commits.iter().map(|commit| format!("{commit}\n")).collect();
    let args = [
        "log",
        "--stdin",
        "--no-walk=unsorted",
        "-z",
        "--format=%H%x1f%cI%x1f%s%x1f%B",
    ];
    let out = run_git_with_input(root, &args, input.as_bytes()).ok()?;
    if !out.success() {
        return None;
    }
    let text = out.stdout_text();
    let records = text.split('\0').filter_map(|record| {
        let mut fields = record.splitn(4, '\u{1f}');
        let (commit, committed_at) = (fields.next()?, fields.next()?);
        let (subject, message) = (fields.next()?, fields.next()?);
        let change = ChangeSince {
            commit: commit.to_string(),
            committed_at: committed_at.to_string(),
            subject: subject.to_string(),
            breaking: ["BREAKING CHANGE", "BREAKING-CHANGE"]
                .iter()
                .any(|note| message.contains(note)),
            reverts: message.contains("This reverts commit"),
        };
        Some((commit.to_string(), change))
    });
    Some(records.collect())
}
