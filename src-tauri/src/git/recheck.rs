//! Git for the scheduled recheck (`docs/specs/2026-11-27-stale-concept-recheck.md`): whether a
//! run may commit here, what changed in each cited file, one commit holding exactly the documents
//! the run marked, its put-back when Git refuses, and the undo of a run or one concept.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::Duration;

use self::listed::{ListedRow, SeenPart, Standing};
use self::turn::Turn;
use super::changes::{PORCELAIN_STATUS, parse_porcelain};
use super::classify::git_error_text;
use super::code_sources::CodeSources;
use super::document::withheld::{GuardedChange, SecretLines, came_from_secret};
use super::kept_dates::KeptDates;
use super::repo::{find_repo_root, find_repo_root_or_refusal, get_head_hash, vault_pathspec};
use super::runner::{
    filtered_files, hardened_repository, run_git, run_git_read_lines_bounded,
    run_git_with_deadline, validate_vault_dir,
};
use super::unseen_edits::unseen_edits;
use crate::code_reader::refusal::path_refusal;
use crate::vault::save_over::Over;
use crate::vault::scope::{normalize_relative_path, resolve_existing_inside};
use crate::vault::write::{ensure_vault_directory_blocking, write_vault_text_file_blocking};

pub mod causes;
pub(crate) mod listed;
mod since;
#[cfg(test)]
mod tests;
mod turn;

/// Under the app's data folder, never the opened folder: a journal in the folder could be
/// planted to make Atlas write chosen text into its documents when the folder opens.
const JOURNAL_FOLDER: &str = "recheck-pending";
const UNDONE_FOLDER: &str = ".ontology-atlas/undone";
/// Git's refusal shown in a sentence: its first lines, cut.
const DETAIL_MAX_CHARS: usize = 400;
/// A diff over this many bytes is cut like one over the line limit.
const DIFF_MAX_BYTES: usize = 64 * 1024;
/// Git is stopped once a diff's output passes this, and the line count is a lower bound.
const DIFF_READ_CEILING: usize = 8 * 1024 * 1024;
const DIFF_REQUEST_MAX: usize = 256;
/// A commit runs the person's hooks; one that has not finished by then is stopped and refused.
const COMMIT_DEADLINE: Duration = Duration::from_secs(60);
const MARKS_MAX: usize = 4096;
const DOCUMENT_MAX_BYTES: u64 = 1024 * 1024;
const EVIDENCE_CHECKED_KEY: &str = "evidence_checked:";
/// A hold the page has a sentence for (`use-git-hold-sentence.ts`).
const FILTER_HOLD: &str = "a filter only this repository's own config names";
/// The journal format this build writes; a journal names it in `format`, and one without it is 1.
const JOURNAL_FORMAT: u32 = 1;
const NEWER_JOURNAL: &str = "recheck-journal-newer: a run journal written by a newer Atlas is kept \
    as it is; open this folder in that Atlas to finish its run";
const UNRECOVERED_JOURNAL: &str = "recheck-journal-unrecovered: a run that did not finish is put \
    back before another starts; open the folder's rounds to put it back";

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RecheckHold {
    /// `git`: Git cannot commit here now; `branch`: the remote's default branch is checked out.
    reason: &'static str,
    detail: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecheckGitState {
    repository: bool,
    /// The repository's top folder, so a source read can be matched to it.
    repo_root: Option<String>,
    head: Option<String>,
    branch: Option<String>,
    remote_default: Option<String>,
    hold: Option<RecheckHold>,
    /// How the rows asked about stand; absent when none were asked about or Git could not say.
    #[serde(skip_serializing_if = "Option::is_none")]
    standing: Option<Standing>,
}

/// Where a recheck may commit, read before any agent turn. Held only for a reason Git gives:
/// no commit yet, a detached HEAD, an operation in progress, or the remote's known default
/// branch checked out. With no remote, or no default recorded, the run goes ahead. With `listed`,
/// also how the rows the page shows stand, so that a later press certifies what was shown.
#[tauri::command(async)]
pub fn git_recheck_state(
    app: tauri::AppHandle,
    vault_path: String,
    listed: Option<Vec<ListedRow>>,
) -> Result<RecheckGitState, String> {
    use tauri::Manager;
    crate::blocking::in_place(|| {
        let mut state = recheck_state(&vault_path)?;
        if let Some(rows) = listed.filter(|_| state.head.is_some()) {
            state.standing = listed::standing(&app.state::<KeptDates>(), &vault_path, rows)
                .unwrap_or_else(|error| {
                    log::warn!("how the listed parts stand could not be read: {error}");
                    None
                });
        }
        Ok(state)
    })
}

fn recheck_state(vault_path: &str) -> Result<RecheckGitState, String> {
    let vault_dir = validate_vault_dir(vault_path)?;
    let Some(repo_root) = find_repo_root(&vault_dir)? else {
        return Ok(RecheckGitState {
            repository: false,
            repo_root: None,
            head: None,
            branch: None,
            remote_default: None,
            hold: None,
            standing: None,
        });
    };
    let place = commit_place(&repo_root)?;
    Ok(RecheckGitState {
        repository: true,
        repo_root: Some(repo_root.to_string_lossy().into_owned()),
        head: place.head,
        branch: place.branch,
        remote_default: place.remote_default,
        hold: place.hold,
        standing: None,
    })
}

struct CommitPlace {
    head: Option<String>,
    branch: Option<String>,
    remote_default: Option<String>,
    hold: Option<RecheckHold>,
}

/// Read again right before every commit and undo, not only before the turn.
fn commit_place(repo_root: &Path) -> Result<CommitPlace, String> {
    let head = get_head_hash(repo_root)?;
    let branch = match hardened_repository(repo_root).checked_out_branch() {
        Err(hardened_git::GitReadError::Run(hardened_git::GitRunError::TimedOut)) => {
            return Err(crate::git::LocalRun::Read.timeout_code().to_string());
        }
        read => read.ok().flatten(),
    };
    let remote_default = remote_default_branch(repo_root)?;
    let hold = git_hold(repo_root, head.is_some(), branch.is_none())?
        .map(|detail| RecheckHold {
            reason: "git",
            detail,
        })
        .or_else(|| match (&branch, &remote_default) {
            (Some(branch), Some(default)) if branch == default => Some(RecheckHold {
                reason: "branch",
                detail: branch.clone(),
            }),
            _ => None,
        });
    Ok(CommitPlace {
        head,
        branch,
        remote_default,
        hold,
    })
}

fn git_hold(repo_root: &Path, has_head: bool, detached: bool) -> Result<Option<String>, String> {
    if !has_head {
        return Ok(Some("no commit yet".into()));
    }
    if detached {
        return Ok(Some("detached HEAD".into()));
    }
    let operation = operation_in_progress(repo_root)?;
    Ok(operation.map(|operation| format!("{operation} in progress")))
}

/// Every operation Git can be stopped in, where `repo::operation_in_progress` names the two the
/// Git screen words.
pub(super) fn operation_in_progress(repo_root: &Path) -> Result<Option<&'static str>, String> {
    let out = run_git(repo_root, &["rev-parse", "--absolute-git-dir"])?;
    if !out.success {
        return Ok(None);
    }
    let git_dir = PathBuf::from(out.stdout.trim());
    let left = [
        ("MERGE_HEAD", "merge"),
        ("CHERRY_PICK_HEAD", "cherry-pick"),
        ("REVERT_HEAD", "revert"),
        ("rebase-merge", "rebase"),
        ("rebase-apply", "rebase"),
        ("BISECT_LOG", "bisect"),
    ]
    .into_iter()
    .find(|(marker, _)| git_dir.join(marker).exists());
    Ok(left.map(|(_, operation)| operation))
}

/// The branch `refs/remotes/origin/HEAD` names, as `base_line::remote_default` reads it.
fn remote_default_branch(repo_root: &Path) -> Result<Option<String>, String> {
    let out = run_git(
        repo_root,
        &["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"],
    )?;
    if !out.success {
        return Ok(None);
    }
    Ok(out
        .stdout
        .trim()
        .strip_prefix("refs/remotes/origin/")
        .filter(|name| !name.is_empty())
        .map(str::to_string))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecheckDiffRequest {
    commit: String,
    path: String,
    /// The connected code folder the file is in; `null` for the repository around the vault.
    source: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecheckDiff {
    commit: String,
    path: String,
    /// The code reader refuses this path (a name that holds keys, a Git or hidden folder, or a
    /// path out of the folder), or its diff would print a file that is secret by name or holds
    /// what one held; nothing of it is sent.
    refused: bool,
    /// `git diff -w <commit> HEAD -- <path>`, cut to `max_lines`; `None` when refused or unreadable.
    diff: Option<String>,
    /// Lines of the whole diff, before any cut.
    lines: usize,
    cut: bool,
}

/// What changed in each cited file from the commit it is compared from to `HEAD`, whitespace
/// ignored, each read in the repository its code is in.
#[tauri::command(async)]
pub fn git_recheck_diffs(
    vault_path: String,
    requests: Vec<RecheckDiffRequest>,
    max_lines: usize,
) -> Result<Vec<RecheckDiff>, String> {
    crate::blocking::in_place(|| {
        let code = CodeRoots::of(&vault_path)?;
        let mut read: HashMap<PathBuf, CodeSince> = HashMap::new();
        Ok(requests
            .into_iter()
            .take(DIFF_REQUEST_MAX)
            .map(|request| cited_diff(&code, &mut read, request, max_lines))
            .collect())
    })
}

/// The repositories a vault's cited code is in: the one around it, and its connected code folders.
struct CodeRoots {
    around: PathBuf,
    sources: CodeSources,
}

impl CodeRoots {
    fn of(vault_path: &str) -> Result<Self, String> {
        let vault_dir = validate_vault_dir(vault_path)?;
        let around = super::repo::require_repo_root(&vault_dir)?;
        let sources = CodeSources::of(&vault_dir, &around);
        Ok(Self { around, sources })
    }

    /// `None` for a folder that is not connected to this vault, or cannot be read now.
    fn root(&self, source: Option<&str>) -> Option<PathBuf> {
        match source {
            None => Some(self.around.clone()),
            Some(named) => self.sources.connected(named),
        }
    }
}

/// One repository's changes up to its `HEAD`, by the commit each document is compared from. The diffs
/// of a brief go to the agent's provider, so what may hold a secret stays out.
struct CodeSince {
    root: PathBuf,
    /// One commit for the check and the read, though the branch moves between them.
    head: String,
    /// `None` when Git could not say.
    changes: HashMap<String, Option<GuardedChange>>,
    /// The commits whose change was asked for every secret in it, not for one path at a time.
    followed: HashSet<String>,
    /// The lines of the secret files, `None` when they cannot be read.
    secrets: HashMap<String, Option<SecretLines>>,
}

impl CodeSince {
    fn of(root: PathBuf) -> Self {
        Self {
            head: get_head_hash(&root)
                .ok()
                .flatten()
                .unwrap_or_else(|| "HEAD".into()),
            root,
            changes: HashMap::new(),
            followed: HashSet::new(),
            secrets: HashMap::new(),
        }
    }

    /// Whether the diff of the cited path would print a file that is secret by name or holds what
    /// one held, or that cannot be told. The secret files' lines are read meanwhile: most diffs are
    /// shown, and then need them.
    fn may_hold_secret(&mut self, cited: &RecheckDiff) -> bool {
        let Ok(path) = normalize_relative_path(&cited.path) else {
            return true;
        };
        // Git reads `./keys/` as `keys`; its own names have forward slashes on Windows too.
        let path = path.to_string_lossy().replace('\\', "/");
        let Self {
            root,
            head,
            changes,
            followed,
            secrets,
        } = self;
        let (root, commit) = (&*root, &cited.commit);
        std::thread::scope(|scope| {
            let lines = secrets.entry(commit.clone());
            let all_here = scope.spawn(|| {
                let lines = lines.or_insert_with(|| SecretLines::between(root, commit, head).ok());
                lines.as_ref().is_some_and(|lines| lines.are_all_here)
            });
            let change = changes
                .entry(commit.clone())
                .or_insert_with(|| GuardedChange::of_ends(root, commit, head).ok());
            // Another Unicode spelling of a name the change holds is that file to Git on macOS.
            let is_as_spelled = |change: &GuardedChange| path.is_ascii() || change.reaches(&path);
            let Some(change) = change
                .as_mut()
                .filter(|change| !change.would_print(&path) && is_as_spelled(change))
            else {
                return true;
            };
            if followed.contains(commit) {
                return false;
            }
            let range = format!("{commit}..{head}");
            let origin = came_from_secret(root, &range, &path);
            let all_here = all_here.join().unwrap_or_default();
            // Read from the file, a text that is missing elsewhere would go unsaid.
            origin.filter(|_| all_here).unwrap_or_else(|| {
                change.follow_secrets(root, &range);
                followed.insert(commit.clone());
                change.would_print(&path)
            })
        })
    }

    /// Whether the diff holds a line of a secret-named file, moved or copied in whatever way, or
    /// that cannot be told.
    fn holds_secret_line(&self, commit: &str, diff: &str) -> bool {
        let lines = self.secrets.get(commit).and_then(Option::as_ref);
        !diff.is_empty() && lines.is_none_or(|lines| lines.are_in(diff))
    }
}

fn cited_diff(
    code: &CodeRoots,
    read: &mut HashMap<PathBuf, CodeSince>,
    request: RecheckDiffRequest,
    max_lines: usize,
) -> RecheckDiff {
    let refused = path_refusal(&request.path).is_some();
    let mut answer = RecheckDiff {
        commit: request.commit,
        path: request.path,
        refused,
        diff: None,
        lines: 0,
        cut: false,
    };
    if refused || !is_commit_name(&answer.commit) || answer.path.starts_with('-') {
        return answer;
    }
    let Some(repo_root) = code.root(request.source.as_deref()) else {
        return answer;
    };
    let since = read
        .entry(repo_root.clone())
        .or_insert_with(|| CodeSince::of(repo_root.clone()));
    if since.may_hold_secret(&answer) {
        answer.refused = true;
        return answer;
    }
    let Ok(out) = run_git_read_lines_bounded(
        &repo_root,
        &[
            "-c",
            "core.quotepath=false",
            "diff",
            "-w",
            "--no-color",
            &answer.commit,
            &since.head,
            "--",
            &answer.path,
        ],
        max_lines,
        DIFF_MAX_BYTES,
        DIFF_READ_CEILING,
    ) else {
        return answer;
    };
    if !out.success {
        return answer;
    }
    if since.holds_secret_line(&answer.commit, &out.kept) {
        answer.refused = true;
        return answer;
    }
    answer.lines = out.lines;
    answer.cut = out.cut;
    answer.diff = Some(out.kept);
    answer
}

fn is_commit_name(value: &str) -> bool {
    matches!(value.len(), 40 | 64)
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecheckMark {
    /// Vault-relative document.
    path: String,
    /// The commit its `evidence_checked` names.
    mark: String,
}

/// The documents whose mark still stands: it names a commit of this repository, and the
/// document then and now differ only in their `evidence_checked` line. A mark naming an
/// unknown commit, or a document a person changed after the recheck, counts as none.
#[tauri::command(async)]
pub fn git_recheck_marks_hold(
    vault_path: String,
    marks: Vec<RecheckMark>,
) -> Result<Vec<String>, String> {
    crate::blocking::in_place(|| {
        let vault = open_vault(&vault_path)?;
        Ok(marks
            .into_iter()
            .take(MARKS_MAX)
            .filter(|mark| is_commit_name(&mark.mark))
            .filter_map(|mark| {
                let repo_path = vault.repo_path(&mark.path).ok()?;
                let then = vault.committed(&format!("{}^{{commit}}", mark.mark), &repo_path)?;
                let now = vault.read(&mark.path)?;
                (without_marks(&then) == without_marks(&now)).then_some(mark.path)
            })
            .collect())
    })
}

/// The text with line endings as LF and every `evidence_checked` line of its frontmatter removed.
fn without_marks(text: &str) -> String {
    let text = text.replace("\r\n", "\n");
    let mut lines = text.split('\n');
    let mut out: Vec<&str> = Vec::new();
    if text.starts_with("---\n") {
        if let Some(open) = lines.next() {
            out.push(open);
        }
        for line in lines.by_ref() {
            if line == "---" {
                out.push(line);
                break;
            }
            if !line.starts_with(EVIDENCE_CHECKED_KEY) {
                out.push(line);
            }
        }
    }
    out.extend(lines);
    out.join("\n")
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UncommittedPaths {
    changed: Vec<String>,
    /// Paths past the request cap or in a code folder that cannot be read, which Git was not asked
    /// about: treat them as changed.
    unchecked: Vec<String>,
}

/// Which of the given paths have uncommitted changes, staged or not, as the caller wrote them:
/// `vault_paths` vault-relative, `code_paths` under the top of the repository their code is in,
/// `source` being the connected code folder and `null` the repository around the vault. A run
/// skips those concepts.
#[tauri::command(async)]
pub fn git_uncommitted_paths(
    vault_path: String,
    vault_paths: Vec<String>,
    code_paths: Vec<String>,
    source: Option<String>,
) -> Result<UncommittedPaths, String> {
    crate::blocking::in_place(|| {
        let vault = open_vault(&vault_path)?;
        let prefix = if vault.pathspec == "." {
            String::new()
        } else {
            format!("{}/", vault.pathspec)
        };
        let is_askable = |path: &String| {
            !path.is_empty() && !path.starts_with('-') && normalize_relative_path(path).is_ok()
        };
        let documents = vault_paths.into_iter().filter(is_askable);
        let mut documents: Vec<(String, String)> = documents
            .map(|path| (path.clone(), format!("{prefix}{path}")))
            .collect();
        let cited = code_paths.into_iter().filter(is_askable);
        let mut cited: Vec<(String, String)> = cited.map(|path| (path.clone(), path)).collect();
        let mut answer = UncommittedPaths::default();
        let most = super::evidence::MAX_EVIDENCE_PATHS;
        let past = documents.split_off(documents.len().min(most));
        let past_cited = cited.split_off(cited.len().min(most - documents.len()));
        answer.unchecked = past
            .into_iter()
            .chain(past_cited)
            .map(|(key, _)| key)
            .collect();
        match CodeRoots::of(&vault_path)?.root(source.as_deref()) {
            Some(root) if root == vault.repo_root => documents.append(&mut cited),
            Some(root) => answer.changed = uncommitted_in(&root, cited)?,
            None => answer
                .unchecked
                .extend(cited.into_iter().map(|(key, _)| key)),
        }
        answer
            .changed
            .extend(uncommitted_in(&vault.repo_root, documents)?);
        Ok(answer)
    })
}

/// The keys of `wanted`, as (key, path under `repo_root`), whose path has uncommitted changes.
fn uncommitted_in(repo_root: &Path, wanted: Vec<(String, String)>) -> Result<Vec<String>, String> {
    if wanted.is_empty() {
        return Ok(Vec::new());
    }
    let mut args = PORCELAIN_STATUS.to_vec();
    args.extend(["--untracked-files=no", "--"]);
    args.extend(wanted.iter().map(|(_, resolved)| resolved.as_str()));
    let out = run_git(repo_root, &args)?;
    if !out.success {
        return Err(short_detail(&out.stderr));
    }
    let rows = parse_porcelain(&out.stdout);
    let unseen = unseen_edits(repo_root, ".")?;
    let changed: std::collections::HashSet<&str> = rows
        .iter()
        .flat_map(|row| std::iter::once(&row.path).chain(&row.renamed_from))
        .map(String::as_str)
        .chain(unseen.iter().filter_map(|name| str::from_utf8(name).ok()))
        .collect();
    Ok(wanted
        .into_iter()
        .filter(|(_, resolved)| changed.contains(resolved.as_str()))
        .map(|(key, _)| key)
        .collect())
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecheckDocument {
    /// Vault-relative.
    path: String,
    before: String,
    after: String,
}

/// The folder's run journal as this build finds it.
enum Journal {
    Absent,
    Run(PendingRun),
    /// Of a larger `format`: read, replaced and deleted by no build but a newer one.
    Newer,
    /// Not a journal this build can read and of no larger format: set aside, never deleted.
    Damaged,
}

impl Journal {
    fn parse(text: &str) -> Self {
        if ::confined_files::written_by_newer_atlas(text, "format", JOURNAL_FORMAT) {
            return Self::Newer;
        }
        serde_json::from_str(text).map_or(Self::Damaged, Self::Run)
    }
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct PendingRun {
    #[serde(default)]
    round_id: String,
    pass_id: String,
    documents: Vec<RecheckDocument>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecheckCommit {
    /// `committed`, `nothing`, `held`, `head-moved` or `refused`.
    outcome: &'static str,
    commit: Option<String>,
    written: Vec<String>,
    /// Documents that no longer held what the run read, left as they are.
    changed_meanwhile: Vec<String>,
    /// Git's refusal.
    detail: Option<String>,
    /// When `held`: why Git could not commit when the run finished.
    hold: Option<RecheckHold>,
    /// After a refusal: documents put back as before the run.
    restored: Vec<String>,
    /// After a refusal: documents a person changed after Atlas wrote them, left as they are.
    left: Vec<String>,
    /// After a refusal: the folder holding the text Atlas took back out.
    copy: Option<String>,
    /// After a commit: documents whose committed text is not what Atlas wrote (a hook changed
    /// them). The commit stays for the person to undo.
    rewritten: Vec<String>,
    /// Documents of a page's press whose code is no longer what the person saw, left as they are.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    code_moved: Vec<String>,
    /// Documents of a page's press that were listed at a commit this branch does not hold, left as
    /// they are: nobody else could tell what such a mark names.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    off_branch: Vec<String>,
    /// Of `rewritten`, the documents whose text on disk is not the committed one, so no undo can
    /// take them back.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    disk_differs: Vec<String>,
    /// Files a hook put in the commit beside the documents, by their path in the repository.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    also_committed: Vec<String>,
}

struct Vault {
    root: String,
    repo_root: PathBuf,
    pathspec: String,
    /// The run journal for this folder, under the app's data folder.
    journal: Option<PathBuf>,
    commit_deadline: Duration,
}

fn open_vault(vault_path: &str) -> Result<Vault, String> {
    let vault_dir = validate_vault_dir(vault_path)?;
    let repo_root = super::repo::require_repo_root(&vault_dir)?;
    let pathspec = vault_pathspec(&repo_root, &vault_dir);
    Ok(Vault {
        root: vault_dir.to_string_lossy().into_owned(),
        repo_root,
        pathspec,
        journal: None,
        commit_deadline: COMMIT_DEADLINE,
    })
}

/// `vault_path` with its run journal kept in `journal_dir`, one file per folder.
fn open_vault_with_journal(vault_path: &str, journal_dir: &Path) -> Result<Vault, String> {
    use sha2::{Digest, Sha256};
    let mut vault = open_vault(vault_path)?;
    let name = crate::lower_hex::lower_hex(&Sha256::digest(vault.root.as_bytes()));
    vault.journal = Some(journal_dir.join(format!("{name}.json")));
    ::confined_files::prune_set_aside(journal_dir, std::time::SystemTime::now());
    Ok(vault)
}

fn journal_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    use tauri::Manager;
    app.path()
        .app_data_dir()
        .map(|dir| dir.join(JOURNAL_FOLDER))
        .map_err(|error| error.to_string())
}

/// The blob at `revision:repo_path` as Git stores it, at most `DOCUMENT_MAX_BYTES`.
fn committed_text(repo_root: &Path, revision: &str, repo_path: &str) -> Option<String> {
    let object = format!("{revision}:{repo_path}");
    let size = run_git(repo_root, &["cat-file", "-s", &object]).ok()?;
    if !size.success || size.stdout.trim().parse::<u64>().ok()? > DOCUMENT_MAX_BYTES {
        return None;
    }
    let out = run_git(repo_root, &["cat-file", "blob", &object]).ok()?;
    out.success.then_some(out.stdout)
}

enum CommitStop {
    Held(RecheckHold),
    HeadMoved,
    Refused(String),
}

impl Vault {
    /// A vault-relative Markdown document as Git names it, or `Err` for anything else.
    fn repo_path(&self, relative: &str) -> Result<String, String> {
        let clean = normalize_relative_path(relative)?;
        let clean = clean.to_string_lossy().replace('\\', "/");
        if !clean.ends_with(".md") || clean.split('/').any(|part| part.starts_with('.')) {
            return Err("recheck-document-invalid".into());
        }
        Ok(if self.pathspec == "." {
            clean
        } else {
            format!("{}/{clean}", self.pathspec)
        })
    }

    fn read(&self, relative: &str) -> Option<String> {
        let path = resolve_existing_inside(&self.root, relative).ok()?;
        if std::fs::metadata(&path).ok()?.len() > DOCUMENT_MAX_BYTES {
            return None;
        }
        let text = std::fs::read_to_string(path).ok();
        #[cfg(test)]
        crate::vault::another_writer::may_change(&self.root);
        text
    }

    /// Replaces a document only while it still holds `over`, the text the change was made from.
    fn write(&self, relative: &str, text: &str, over: &str) -> Result<(), String> {
        self.write_over(relative, text, Over::Bytes(over.as_bytes()))
    }

    fn write_over(&self, relative: &str, text: &str, over: Over<'_>) -> Result<(), String> {
        write_vault_text_file_blocking(self.root.clone(), relative.to_string(), text, over)
    }

    fn committed(&self, revision: &str, repo_path: &str) -> Option<String> {
        committed_text(&self.repo_root, revision, repo_path)
    }

    /// Git's own answer to "is this document at `HEAD` exactly as on disk": tracked in `HEAD`
    /// and with no staged, unstaged or untracked change, line-ending rules applied. An edit status
    /// does not show counts as one, since the commit would store it. `Err` when Git did not answer,
    /// which says neither.
    fn clean_at_head(&self, repo_path: &str) -> Result<bool, String> {
        let tracked = run_git(
            &self.repo_root,
            &["cat-file", "-e", &format!("HEAD:{repo_path}")],
        )?
        .success;
        if !tracked {
            return Ok(false);
        }
        let status = run_git(
            &self.repo_root,
            &[
                "-c",
                "core.quotepath=false",
                "status",
                "--porcelain=v1",
                "-z",
                "--untracked-files=all",
                "--",
                repo_path,
            ],
        )?;
        Ok(status.success
            && status.stdout.is_empty()
            && unseen_edits(&self.repo_root, repo_path)?.is_empty())
    }

    fn head(&self) -> Option<String> {
        get_head_hash(&self.repo_root).ok().flatten()
    }

    /// Why no commit can hold one of these documents, asked before any is rewritten: only the
    /// repository's own config names its filter, so its plain text would be stored.
    fn filter_hold(&self, repo_paths: &[String]) -> Option<RecheckHold> {
        let stored = hardened_git::Filtered::Stored(repo_paths);
        let detail = match filtered_files(&self.repo_root, &[], stored) {
            Ok(documents) if documents.is_empty() => return None,
            Ok(_) => FILTER_HOLD.to_string(),
            Err(error) => short_detail(&error),
        };
        Some(RecheckHold {
            reason: "git",
            detail,
        })
    }

    /// The commit only when `HEAD` is still `expected_head` and Git may commit here now.
    fn commit_checked(
        &self,
        expected_head: Option<&str>,
        message: &str,
        repo_paths: &[String],
    ) -> Result<(), CommitStop> {
        let place = commit_place(&self.repo_root)
            .map_err(|error| CommitStop::Refused(short_detail(&error)))?;
        if let Some(hold) = place.hold {
            return Err(CommitStop::Held(hold));
        }
        if expected_head.is_some_and(|expected| place.head.as_deref() != Some(expected)) {
            return Err(CommitStop::HeadMoved);
        }
        let mut args: Vec<&str> = vec!["commit", "--only", "-m", message, "--"];
        args.extend(repo_paths.iter().map(String::as_str));
        let out = run_git_with_deadline(&self.repo_root, &args, self.commit_deadline)
            .map_err(|error| CommitStop::Refused(short_detail(&error)))?;
        if out.success {
            Ok(())
        } else {
            Err(CommitStop::Refused(short_detail(&git_error_text(&out))))
        }
    }

    fn wait_turn(&self) -> Turn {
        Turn::wait(self.turn_name())
    }

    fn try_turn(&self) -> Option<Turn> {
        Turn::try_now(self.turn_name())
    }

    fn turn_name(&self) -> &Path {
        self.journal
            .as_deref()
            .unwrap_or_else(|| Path::new(&self.root))
    }

    /// Whether the document on disk is the committed one, its line endings aside.
    fn is_as_committed(&self, relative: &str, repo_path: &str) -> bool {
        let (Some(on_disk), Some(committed)) =
            (self.read(relative), self.committed("HEAD", repo_path))
        else {
            return false;
        };
        with_line_endings_of(&committed, &on_disk) == on_disk
    }

    /// Whether the document stands on disk as committed. `git commit --only` leaves the index with
    /// the text from before a hook altered it, which no run or undo would touch again, so the index
    /// follows the commit; it is left alone when the document differs, as it may hold a person's work.
    fn settle_index(&self, relative: &str, repo_path: &str) -> bool {
        if !self.is_as_committed(relative, repo_path) {
            return false;
        }
        if !self.clean_at_head(repo_path).unwrap_or(false) {
            let args = ["reset", "-q", "--", repo_path];
            if let Err(error) = run_git_with_deadline(&self.repo_root, &args, self.commit_deadline)
            {
                log::warn!("a committed document's index entry could not be renewed: {error}");
            }
        }
        true
    }

    /// The files other than `repo_paths` that differ between `from` and `HEAD`.
    fn also_committed(&self, from: &str, repo_paths: &[String]) -> Vec<String> {
        let Some(changed) = listed::changed_files(&self.repo_root, from, "HEAD") else {
            log::warn!("the files of a recheck's commit could not be read");
            return Vec::new();
        };
        // Git can print composed a name the disk keeps decomposed.
        let documents: Vec<_> = repo_paths
            .iter()
            .map(|path| vault_document::nfc(path))
            .collect();
        let mut others: Vec<String> = changed
            .into_iter()
            .filter(|file| !documents.contains(&vault_document::nfc(file)))
            .collect();
        others.sort_unstable();
        others
    }

    fn write_pending(&self, pending: &PendingRun) -> Result<(), String> {
        let journal = self.journal.as_ref().ok_or("recheck-journal-missing")?;
        match self.read_journal() {
            Journal::Absent => {}
            Journal::Newer => return Err(NEWER_JOURNAL.into()),
            Journal::Run(_) => return Err(UNRECOVERED_JOURNAL.into()),
            Journal::Damaged => self.set_aside_pending(),
        }
        if let Some(parent) = journal.parent() {
            std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        let text = serde_json::to_string(pending).map_err(|error| error.to_string())?;
        ::confined_files::write_file_durably(journal, text.as_bytes())
            .map(|_flushed| ())
            .map_err(|error| error.to_string())
    }

    fn read_journal(&self) -> Journal {
        self.journal
            .as_ref()
            .and_then(|journal| std::fs::read_to_string(journal).ok())
            .map_or(Journal::Absent, |text| Journal::parse(&text))
    }

    /// Moves a journal this build cannot read beside itself, so nothing it held is lost.
    fn set_aside_pending(&self) {
        let Some(journal) = &self.journal else {
            return;
        };
        if let Err(error) = ::confined_files::set_aside(journal) {
            log::warn!("a recheck journal this build cannot read was left in place: {error}");
        }
    }

    fn remove_pending(&self) {
        if let Some(journal) = &self.journal {
            let _ = std::fs::remove_file(journal);
        }
    }

    /// Keeps `text` under `.ontology-atlas/undone/<pass>/<path>`; answers the folder.
    fn keep_undone(&self, pass_id: &str, relative: &str, text: &str) -> Option<String> {
        let folder = format!("{UNDONE_FOLDER}/{pass_id}");
        let target = format!("{folder}/{relative}");
        let parent = Path::new(&target)
            .parent()
            .map(|parent| parent.to_string_lossy().replace('\\', "/"))?;
        ::confined_files::VaultSidecar::new(PathBuf::from(&self.root))
            .create_folder()
            .ok()?;
        ensure_vault_directory_blocking(&self.root.clone(), &parent).ok()?;
        self.write_over(&target, text, Over::NewFile).ok()?;
        Some(format!("{folder}/"))
    }
}

fn short_detail(text: &str) -> String {
    let joined = text
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .take(3)
        .collect::<Vec<_>>()
        .join(" ");
    joined.chars().take(DETAIL_MAX_CHARS).collect()
}

fn is_pass_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
}

/// Writes each document's marked text and commits exactly those documents on the checked-out
/// branch, only while Git may commit here, `HEAD` is `expected_head` and each document still
/// holds what the run read. When Git refuses, each document that still holds what Atlas wrote is
/// put back; one a person changed since is left and named, and the text taken out is kept under
/// `.ontology-atlas/undone/`. With `seen`, a document whose text or code is no longer what the
/// person saw is left as it is too.
#[expect(
    clippy::too_many_arguments,
    reason = "a Tauri command takes each argument by its name on the page"
)]
#[tauri::command(async)]
pub fn git_recheck_commit(
    app: tauri::AppHandle,
    vault_path: String,
    round_id: String,
    pass_id: String,
    expected_head: String,
    message: String,
    documents: Vec<RecheckDocument>,
    seen: Option<Vec<SeenPart>>,
) -> Result<RecheckCommit, String> {
    crate::blocking::in_place(|| {
        let vault = open_vault_with_journal(&vault_path, &journal_dir(&app)?)?;
        if !is_pass_id(&round_id) || !is_pass_id(&pass_id) || message.trim().is_empty() {
            return Err("recheck-request-invalid".into());
        }
        let Some(seen) = seen else {
            return commit_documents(
                &vault,
                &round_id,
                &pass_id,
                &expected_head,
                &message,
                documents,
                || {},
            );
        };
        commit_as_seen(
            &vault,
            &vault_path,
            &expected_head,
            &seen,
            documents,
            |documents| {
                commit_in_turn(
                    &vault,
                    &round_id,
                    &pass_id,
                    &expected_head,
                    &message,
                    documents,
                    || {},
                )
            },
        )
    })
}

/// Has `commit`, once this folder has no other run, take only the documents that are still what
/// `seen` holds. It refuses a `HEAD` that
/// is no longer `expected_head`, so what is compared here is what it commits on.
fn commit_as_seen(
    vault: &Vault,
    vault_path: &str,
    expected_head: &str,
    seen: &[SeenPart],
    documents: Vec<RecheckDocument>,
    commit: impl FnOnce(Vec<RecheckDocument>) -> Result<RecheckCommit, String>,
) -> Result<RecheckCommit, String> {
    if !is_commit_name(expected_head) {
        return Err("recheck-request-invalid".into());
    }
    let _turn = vault.wait_turn();
    let pressed = listed::compare_with_seen(vault, vault_path, expected_head, seen, documents)?;
    let mut result = commit(pressed.as_seen)?;
    result.changed_meanwhile.extend(pressed.changed);
    result.code_moved = pressed.code_moved;
    result.off_branch = pressed.off_branch;
    Ok(result)
}

/// Commits `documents` once no other run of this folder is going.
fn commit_documents(
    vault: &Vault,
    round_id: &str,
    pass_id: &str,
    expected_head: &str,
    message: &str,
    documents: Vec<RecheckDocument>,
    before_commit: impl FnOnce(),
) -> Result<RecheckCommit, String> {
    let _turn = vault.wait_turn();
    commit_in_turn(
        vault,
        round_id,
        pass_id,
        expected_head,
        message,
        documents,
        before_commit,
    )
}

/// The commit itself, for a caller that holds the folder's turn.
fn commit_in_turn(
    vault: &Vault,
    round_id: &str,
    pass_id: &str,
    expected_head: &str,
    message: &str,
    documents: Vec<RecheckDocument>,
    before_commit: impl FnOnce(),
) -> Result<RecheckCommit, String> {
    let place = commit_place(&vault.repo_root)?;
    if let Some(hold) = place.hold {
        return Ok(RecheckCommit {
            outcome: "held",
            hold: Some(hold),
            ..RecheckCommit::default()
        });
    }
    if place.head.as_deref() != Some(expected_head) {
        return Ok(RecheckCommit {
            outcome: "head-moved",
            ..RecheckCommit::default()
        });
    }
    let mut result = RecheckCommit::default();
    let mut taken: Vec<(RecheckDocument, String)> = Vec::new();
    for document in documents {
        let repo_path = vault.repo_path(&document.path)?;
        let unchanged = vault.read(&document.path).as_deref() == Some(document.before.as_str())
            && vault.clean_at_head(&repo_path)?;
        if unchanged && document.before != document.after {
            taken.push((document, repo_path));
        } else {
            result.changed_meanwhile.push(document.path);
        }
    }
    if taken.is_empty() {
        result.outcome = "nothing";
        return Ok(result);
    }
    let repo_paths: Vec<String> = taken.iter().map(|(_, path)| path.clone()).collect();
    if let Some(hold) = vault.filter_hold(&repo_paths) {
        result.outcome = "held";
        result.hold = Some(hold);
        return Ok(result);
    }
    vault.write_pending(&PendingRun {
        round_id: round_id.to_string(),
        pass_id: pass_id.to_string(),
        documents: taken.iter().map(|(document, _)| document.clone()).collect(),
    })?;
    for (document, _) in &taken {
        if let Err(error) = vault.write(&document.path, &document.after, &document.before) {
            put_back(vault, pass_id, &taken, &mut result);
            vault.remove_pending();
            result.outcome = "refused";
            result.detail = Some(short_detail(&error));
            return Ok(result);
        }
    }
    before_commit();
    match vault.commit_checked(Some(expected_head), message, &repo_paths) {
        Ok(()) => {
            vault.remove_pending();
            result.outcome = "committed";
            result.commit = vault.head();
            result.also_committed = vault.also_committed(expected_head, &repo_paths);
            for (document, repo_path) in taken {
                if !vault.settle_index(&document.path, &repo_path) {
                    result.disk_differs.push(document.path.clone());
                }
                let as_written = vault.read(&document.path).as_deref()
                    == Some(document.after.as_str())
                    && vault.clean_at_head(&repo_path).unwrap_or(false);
                if !as_written {
                    result.rewritten.push(document.path.clone());
                }
                result.written.push(document.path);
            }
        }
        Err(stop) => {
            put_back(vault, pass_id, &taken, &mut result);
            vault.remove_pending();
            match stop {
                CommitStop::Held(hold) => {
                    result.outcome = "held";
                    result.hold = Some(hold);
                }
                CommitStop::HeadMoved => result.outcome = "head-moved",
                CommitStop::Refused(detail) => {
                    result.outcome = "refused";
                    result.detail = Some(detail);
                }
            }
        }
    }
    Ok(result)
}

fn put_back(
    vault: &Vault,
    pass_id: &str,
    taken: &[(RecheckDocument, String)],
    result: &mut RecheckCommit,
) {
    for (document, _) in taken {
        let current = vault.read(&document.path);
        if current.as_deref() == Some(document.before.as_str()) {
            continue;
        }
        if current.as_deref() != Some(document.after.as_str()) {
            result.left.push(document.path.clone());
            continue;
        }
        if let Some(copy) = vault.keep_undone(pass_id, &document.path, &document.after) {
            result.copy = Some(copy);
        }
        match vault.write(&document.path, &document.before, &document.after) {
            Ok(()) => result.restored.push(document.path.clone()),
            Err(_) => result.left.push(document.path.clone()),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecheckRecovered {
    round_id: String,
    pass_id: String,
    restored: Vec<String>,
}

/// After Atlas quit between writing a run's documents and committing them: puts back each that
/// still holds what Atlas wrote and was never committed. `None` when no run was left open.
/// Only the journal this app wrote is read; a file in the opened folder is never trusted. A newer
/// Atlas's journal is left for it, and one this build cannot read is set aside. While a run of this
/// Atlas is going, its journal is not a left one and nothing is put back. While Git does not say
/// whether a document was committed, nothing is put back either and the journal stays.
#[tauri::command(async)]
pub fn git_recheck_recover(
    app: tauri::AppHandle,
    vault_path: String,
) -> Result<Option<RecheckRecovered>, String> {
    crate::blocking::in_place(|| recover_in(&vault_path, &journal_dir(&app)?))
}

/// The app asks this of every folder it opens. No run starts outside a repository, so there is none
/// to put back, which is no failure. In a repository Git refuses one may wait, so that is one.
fn recover_in(vault_path: &str, journal_dir: &Path) -> Result<Option<RecheckRecovered>, String> {
    if find_repo_root_or_refusal(&validate_vault_dir(vault_path)?)?.is_none() {
        return Ok(None);
    }
    recover_run(&open_vault_with_journal(vault_path, journal_dir)?)
}

fn recover_run(vault: &Vault) -> Result<Option<RecheckRecovered>, String> {
    let Some(_turn) = vault.try_turn() else {
        return Ok(None);
    };
    let pending = match vault.read_journal() {
        Journal::Run(pending) => pending,
        Journal::Absent | Journal::Newer => return Ok(None),
        Journal::Damaged => {
            vault.set_aside_pending();
            return Ok(None);
        }
    };
    let mut uncommitted = Vec::new();
    for document in &pending.documents {
        let Ok(repo_path) = vault.repo_path(&document.path) else {
            continue;
        };
        let holds_atlas_text =
            vault.read(&document.path).as_deref() == Some(document.after.as_str());
        if holds_atlas_text && !vault.clean_at_head(&repo_path)? {
            uncommitted.push(document);
        }
    }
    let mut restored = Vec::new();
    for document in uncommitted {
        if vault
            .write(&document.path, &document.before, &document.after)
            .is_ok()
        {
            restored.push(document.path.clone());
        }
    }
    vault.remove_pending();
    Ok(Some(RecheckRecovered {
        round_id: pending.round_id,
        pass_id: pending.pass_id,
        restored,
    }))
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecheckUndo {
    /// `undone`, `nothing`, `gone` or `refused`.
    outcome: &'static str,
    commit: Option<String>,
    undone: Vec<String>,
    /// Documents that changed after the run, left as they are.
    skipped: Vec<String>,
    detail: Option<String>,
}

/// `text` with the line endings `like` uses on disk, so a put-back document keeps them.
fn with_line_endings_of(text: &str, like: &str) -> String {
    if like.contains("\r\n") && !text.contains('\r') {
        text.replace('\n', "\r\n")
    } else {
        text.to_string()
    }
}

/// Commits the text each document had before `run_commit`, for those still exactly as the run
/// left them, under the same holds as a run's commit. A run whose commit is no longer on this
/// branch is `gone`. When Git refuses, every document Atlas changed for the undo is put back
/// unless a person changed it meanwhile.
#[tauri::command(async)]
pub fn git_recheck_undo(
    app: tauri::AppHandle,
    vault_path: String,
    run_commit: String,
    paths: Vec<String>,
    message: String,
) -> Result<RecheckUndo, String> {
    crate::blocking::in_place(|| {
        let vault = open_vault_with_journal(&vault_path, &journal_dir(&app)?)?;
        if !is_commit_name(&run_commit) || message.trim().is_empty() {
            return Err("recheck-request-invalid".into());
        }
        undo_run(&vault, &run_commit, paths, &message, || {})
    })
}

fn hold_detail(hold: &RecheckHold) -> String {
    if hold.reason == "branch" {
        format!("{} is the remote's default branch", hold.detail)
    } else {
        hold.detail.clone()
    }
}

fn undo_run(
    vault: &Vault,
    run_commit: &str,
    paths: Vec<String>,
    message: &str,
    before_commit: impl FnOnce(),
) -> Result<RecheckUndo, String> {
    let _turn = vault.wait_turn();
    if let Some(hold) = commit_place(&vault.repo_root)?.hold {
        return Ok(RecheckUndo {
            outcome: "refused",
            detail: Some(hold_detail(&hold)),
            ..RecheckUndo::default()
        });
    }
    let on_branch = run_git(
        &vault.repo_root,
        &["merge-base", "--is-ancestor", run_commit, "HEAD"],
    )?
    .success;
    if !on_branch {
        return Ok(RecheckUndo {
            outcome: "gone",
            ..RecheckUndo::default()
        });
    }
    let repo_paths = paths
        .iter()
        .map(|path| vault.repo_path(path))
        .collect::<Result<Vec<_>, _>>()?;
    if let Some(hold) = vault.filter_hold(&repo_paths) {
        return Ok(RecheckUndo {
            outcome: "refused",
            detail: Some(hold_detail(&hold)),
            ..RecheckUndo::default()
        });
    }
    let mut result = RecheckUndo::default();
    // Per document: the vault path, Git's path, the text on disk before the undo and the text written.
    let mut written: Vec<(String, String, String, String)> = Vec::new();
    let parent = format!("{run_commit}^");
    for (path, repo_path) in paths.into_iter().zip(repo_paths) {
        let (Some(at_run), Some(before_run), Some(on_disk)) = (
            vault.committed(run_commit, &repo_path),
            vault.committed(&parent, &repo_path),
            vault.read(&path),
        ) else {
            result.skipped.push(path);
            continue;
        };
        let unchanged_since = vault.committed("HEAD", &repo_path).as_deref()
            == Some(at_run.as_str())
            && vault.clean_at_head(&repo_path).unwrap_or(false);
        if !unchanged_since || at_run == before_run {
            result.skipped.push(path);
            continue;
        }
        let text = with_line_endings_of(&before_run, &on_disk);
        if let Err(error) = vault.write(&path, &text, &on_disk) {
            restore_undo(vault, &written, &mut result);
            result.outcome = "refused";
            result.detail = Some(short_detail(&error));
            return Ok(result);
        }
        written.push((path, repo_path, on_disk, text));
    }
    if written.is_empty() {
        result.outcome = "nothing";
        return Ok(result);
    }
    before_commit();
    let repo_paths: Vec<String> = written
        .iter()
        .map(|(_, repo_path, _, _)| repo_path.clone())
        .collect();
    match vault.commit_checked(None, message, &repo_paths) {
        Ok(()) => {
            result.outcome = "undone";
            result.commit = vault.head();
            for (path, repo_path, ..) in written {
                vault.settle_index(&path, &repo_path);
                result.undone.push(path);
            }
        }
        Err(stop) => {
            restore_undo(vault, &written, &mut result);
            result.outcome = "refused";
            result.detail = Some(match stop {
                CommitStop::Held(hold) => hold_detail(&hold),
                CommitStop::HeadMoved => "HEAD moved".into(),
                CommitStop::Refused(detail) => detail,
            });
        }
    }
    Ok(result)
}

/// Puts back each document the undo rewrote, unless a person changed it since; that one is named.
fn restore_undo(
    vault: &Vault,
    written: &[(String, String, String, String)],
    result: &mut RecheckUndo,
) {
    for (path, _, on_disk, text) in written {
        if vault.write(path, on_disk, text).is_err() {
            result.skipped.push(path.clone());
        }
    }
}
