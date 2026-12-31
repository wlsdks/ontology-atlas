//! At which commit the code of a document was last read, and which of it is another now. The commit
//! that brought a check to this branch may be younger than code nobody read for it, as after a squash,
//! a rebase or a merge; the commit the document's own mark names is not.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;

use hardened_git::{BlobAt, CommitId, RepoPath};

use super::super::runner::{hardened_repository, run_git, run_git_with_input};
use crate::recheck::aside::as_one_name;

const MARK: &str = "evidence_checked:";
/// Commits compared in one run of Git: far from each other they differ in some 10,000 names each.
const COMMITS_A_RUN: usize = 32;
/// More of them cost Git more than the names they spare.
const NAMED_PATHS_MAX: usize = 512;

/// Paths from the top, as [`as_one_name`] gives them.
type Paths = HashSet<String>;

/// What one history says of checks, kept with the dates read under it.
#[derive(Default)]
pub(crate) struct KeptChecks {
    /// By the document's path; `None` for one whose mark is older than its dating commit.
    checked_at: HashMap<String, Option<CommitId>>,
    since: CodeSince,
}

#[derive(Default)]
struct CodeSince {
    vault: Option<RepoPath>,
    cited: Paths,
    by_commit: HashMap<CommitId, Option<Arc<Paths>>>,
}

/// A document as `HEAD` has it, which `dated_by` changed last. A merge that joined two changes of it
/// has a text of neither, and dates none.
pub(super) struct Dated {
    pub(super) path: String,
    pub(super) dated_by: CommitId,
}

struct Mark {
    names: CommitId,
    /// The document's path as Git spells it.
    path: String,
}

/// The repository a vault lies in, at one commit.
#[derive(Clone, Copy)]
pub(super) struct Asked<'a> {
    pub(super) top: &'a Path,
    pub(super) head: &'a CommitId,
    pub(super) vault: &'a RepoPath,
}

impl KeptChecks {
    /// Reads the marks of `documents` not read yet: three runs of Git, one where none has a mark.
    pub(super) fn read_marks<'a>(
        &mut self,
        asked: Asked<'_>,
        documents: impl Iterator<Item = &'a Dated>,
    ) -> Result<(), String> {
        let is_unread = |document: &&Dated| !self.checked_at.contains_key(&document.path);
        let unread: Vec<_> = documents.filter(is_unread).collect();
        if unread.is_empty() {
            return Ok(());
        }
        let marks = marks_at(asked)?;
        let (marked, unmarked): (Vec<_>, Vec<_>) = unread
            .into_iter()
            .partition(|one| marks.contains_key(&one.path));
        let unmarked = unmarked.into_iter().map(|one| (one.path.clone(), None));
        self.checked_at.extend(unmarked);
        let commits = marked.iter().map(|one| &one.dated_by).collect();
        let set_by = marks_set_by(asked, &commits)?;
        let (set_there, others): (Vec<_>, Vec<_>) = marked.into_iter().partition(|one| {
            let set = set_by.get(&one.dated_by);
            set.is_some_and(|paths| paths.contains(&one.path))
        });
        let is_younger = came_after(asked, &others, &marks)?;
        let others = others.into_iter().zip(is_younger);
        let checked = set_there.into_iter().map(|one| (one, true)).chain(others);
        self.checked_at.extend(checked.map(|(one, counts)| {
            let mark = marks.get(&one.path).filter(|_| counts);
            (one.path.clone(), mark.map(|mark| mark.names.clone()))
        }));
        Ok(())
    }

    pub(super) fn checked_at(&self, document: &str) -> Option<&CommitId> {
        self.checked_at.get(document)?.as_ref()
    }

    /// Compares each of `commits` with `HEAD`, those not compared yet.
    pub(super) fn read_since(
        &mut self,
        asked: Asked<'_>,
        commits: &HashSet<CommitId>,
        cited: Paths,
    ) -> Result<(), String> {
        let since = &mut self.since;
        if since.vault.as_ref() != Some(asked.vault) || !cited.is_subset(&since.cited) {
            since.vault = Some(asked.vault.clone());
            since.by_commit.clear();
            since.cited.extend(cited);
        }
        let is_unread = |commit: &&CommitId| !since.by_commit.contains_key(*commit);
        let unread: Vec<&CommitId> = commits.iter().filter(is_unread).collect();
        for run in unread.chunks(COMMITS_A_RUN) {
            let mut found = differing_cited(asked, run, &since.cited)?;
            for commit in run {
                let differing = found.remove(*commit).map(Arc::new);
                since.by_commit.insert((*commit).clone(), differing);
            }
        }
        Ok(())
    }

    /// The cited files and folders that are not at `HEAD` as they were at `commit`; `None` for a commit
    /// that is not here.
    pub(super) fn since(&self, commit: &CommitId) -> Option<&Arc<Paths>> {
        self.since.by_commit.get(commit)?.as_ref()
    }
}

/// The commit each marked document of the vault names, where it names a whole one.
fn marks_at(asked: Asked<'_>) -> Result<HashMap<String, Mark>, String> {
    let pattern = format!("^{MARK}");
    let head = asked.head.as_str();
    let args = [
        "grep",
        "-z",
        "-I",
        "--full-name",
        "--no-line-number",
        "--no-column",
        "--no-color",
        "--basic-regexp",
        "-e",
        &pattern,
        head,
        "--",
        asked.vault.as_str(),
    ];
    let out = run_git(asked.top, &args)?;
    if !out.success {
        // It ends as a failure where it finds nothing.
        return match out.stderr.trim() {
            "" => Ok(HashMap::new()),
            error => Err(error.to_string()),
        };
    }
    let mut marks = HashMap::new();
    let mut rest = out.stdout.as_str();
    while let Some((name, after)) = rest.split_once('\0') {
        let (line, next) = after.split_once('\n').unwrap_or((after, ""));
        rest = next;
        let path = name
            .strip_prefix(head)
            .and_then(|name| name.strip_prefix(':'));
        let named = line
            .strip_prefix(MARK)
            .map(|value| value.trim().trim_matches(['"', '\'']));
        if let (Some(path), Some(commit)) = (path, named.and_then(CommitId::new)) {
            // The frontmatter comes before any line of the body that looks like it.
            marks
                .entry(as_one_name(path).into_owned())
                .or_insert_with(|| Mark {
                    names: commit,
                    path: path.to_string(),
                });
        }
    }
    Ok(marks)
}

/// By commit, the documents whose mark it set, against its first parent.
fn marks_set_by(
    asked: Asked<'_>,
    commits: &HashSet<&CommitId>,
) -> Result<HashMap<CommitId, Paths>, String> {
    if commits.is_empty() {
        return Ok(HashMap::new());
    }
    let sets_mark = format!("-G^{MARK}");
    let args = [
        "log",
        "--no-walk",
        "--stdin",
        "-z",
        "-m",
        "--first-parent",
        "--root",
        "--no-renames",
        "--name-only",
        "--format=%x01%H",
        &sets_mark,
    ];
    let lines: String = commits
        .iter()
        .map(|commit| format!("{}\n", commit.as_str()))
        .collect();
    let input = format!("{lines}--\n{}\n", asked.vault.as_str());
    let out = run_git_with_input(asked.top, &args, input.as_bytes())?;
    if !out.success() {
        return Err(out.stderr_text());
    }
    let mut set_by = HashMap::new();
    for commit in out.stdout_text().split('\u{1}') {
        let mut fields = commit.split('\0');
        let Some(id) = fields.next().and_then(CommitId::new) else {
            continue;
        };
        let paths = fields
            .map(|path| path.trim_start_matches('\n'))
            .filter(|path| !path.is_empty());
        set_by.insert(
            id,
            paths.map(|path| as_one_name(path).into_owned()).collect(),
        );
    }
    Ok(set_by)
}

/// Of each document, whether its dating commit has it without the mark it has now, which a merge then
/// brought in beside that commit.
fn came_after(
    asked: Asked<'_>,
    documents: &[&Dated],
    marks: &HashMap<String, Mark>,
) -> Result<Vec<bool>, String> {
    let blobs = documents.iter().filter_map(|one| {
        Some(BlobAt {
            commit: one.dated_by.clone(),
            path: RepoPath::new(&marks.get(&one.path)?.path)?,
        })
    });
    let blobs: Vec<BlobAt> = blobs.collect();
    if blobs.len() != documents.len() {
        return Err("a document's path is none of Git's".into());
    }
    let texts = hardened_repository(asked.top)
        .blobs(&blobs)
        .map_err(|error| error.to_string())?;
    let is_younger = documents.iter().zip(texts).map(|(one, text)| {
        let (Some(mark), Some(text)) = (marks.get(&one.path), text) else {
            return false;
        };
        let text = String::from_utf8_lossy(&text);
        let mut lines = text.lines().filter_map(|line| line.strip_prefix(MARK));
        !lines.any(|value| value.contains(mark.names.as_str()))
    });
    Ok(is_younger.collect())
}

/// By commit, what of `cited` differs at `HEAD`; one that is not here is left out. The vault's own
/// Markdown does not count: a check changes it, and its dates tell of it.
fn differing_cited(
    asked: Asked<'_>,
    commits: &[&CommitId],
    cited: &Paths,
) -> Result<HashMap<CommitId, Paths>, String> {
    let mut args = vec![
        "diff-tree",
        "--stdin",
        "--always",
        "-r",
        "-z",
        "--name-only",
        "--no-renames",
        "--",
    ];
    // Git may have another spelling of a name that is not ASCII.
    if cited.len() <= NAMED_PATHS_MAX && cited.iter().all(|path| path.is_ascii()) {
        args.extend(cited.iter().map(String::as_str));
    }
    // The second commit is taken for the first one's parent.
    let line = |commit: &&CommitId| format!("{} {}\n", commit.as_str(), asked.head.as_str());
    let input: String = commits.iter().map(line).collect();
    let out = run_git_with_input(asked.top, &args, input.as_bytes())?;
    if !out.success() {
        return Err(out.stderr_text());
    }
    let commits: HashMap<&str, &CommitId> = commits
        .iter()
        .map(|commit| (commit.as_str(), *commit))
        .collect();
    let mut found: HashMap<CommitId, Paths> = HashMap::new();
    let mut current: Option<&mut Paths> = None;
    for field in out
        .stdout_text()
        .split('\0')
        .filter(|field| !field.is_empty())
    {
        if let Some(commit) = commits.get(field) {
            current = Some(found.entry((*commit).clone()).or_default());
            continue;
        }
        let is_note = Path::new(field)
            .extension()
            .is_some_and(|end| end.eq_ignore_ascii_case("md"))
            && asked.vault.holds(field);
        let Some(differing) = current.as_mut().filter(|_| !is_note) else {
            continue;
        };
        let name = as_one_name(field);
        let above = name.match_indices('/').map(|(at, _)| &name[..at]);
        for path in above.chain([&*name]).filter(|path| cited.contains(*path)) {
            if !differing.contains(path) {
                differing.insert(path.to_string());
            }
        }
    }
    Ok(found)
}
