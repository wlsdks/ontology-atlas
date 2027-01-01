use std::path::{Path, PathBuf};

use act_door::{Turn, Turns};
use serde::Serialize;

use super::classify::{classified_error_string, classify_git_error, git_error_text};
use super::repo::{
    divergence_counts, get_current_branch, get_remote_url, get_upstream_ref, read_head,
    repository_of_code, require_repo_root, valid_hash,
};
use super::runner::{
    GitRun, refuse_named_program, replaces_a_filter, run_git, run_git_with_input, run_git_write,
    run_merge_half_of_pull, run_network_git,
};
use super::running::{Doing, Part};
use super::seen_edits::{LeftBefore, SeenEdits, Settled, left_before, listed_stashes};
use super::turn::{fetch_prune_origin, in_turn_on, lands_beside_the_persons_own, with_turn};
use super::written_over::{refuse_fetch_over_branches, refuse_noted_over};
use atlas_contract::coded_error::coded;
use granted_vault::blocking::run_blocking;
use granted_vault::{GrantedSource, GrantedVault};
use shown_changes::second_names::{KeptText, SecondNames};

use in_way::Look;

mod already_there;
pub(crate) mod in_way;
mod merge_terms;
#[cfg(test)]
mod tests;

/// How a pull ended, and what the person has to know however it did.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitPullResult {
    #[serde(flatten)]
    pub ended: PullEnded,
    /// Texts of the person's that are in no place of theirs but in Git's folder: another program wrote
    /// there while Git gave a merge up, or Atlas was ended in one.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub kept: Vec<KeptText>,
    /// Stashes new since this press, with edits of the person's that are not in the folder: a merge that
    /// failed took them, or they did not fit what came, where a setting has Git set edits aside.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub stashes: Vec<String>,
    /// Commits that hold such edits, where they could not be put on that list.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub commits: Vec<String>,
    /// Stashes with the edits of an earlier press that was cut off, found by this one.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub earlier_stashes: Vec<String>,
    /// Commits that hold such edits, where they could not be put on that list.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub earlier_commits: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(untagged, rename_all_fields = "camelCase")]
pub enum PullEnded {
    /// `ok` is true.
    Pulled {
        ok: bool,
        upstream: String,
        /// Files the pull changed in the whole repository; `None` when that could not be counted.
        changed_files: Option<usize>,
    },
    /// `ok` is false: nothing was pulled, because the merge would write over these files, which are
    /// ignored or untracked and so in no commit. Names from the top of the repository, all of them;
    /// one that ends in `/` is a folder.
    InWay { ok: bool, in_way: Vec<String> },
    /// `ok` is false: nothing was merged, because Git refuses to over these files, which have changes in
    /// no commit. Names from the top of the repository, all of them.
    Changed { ok: bool, changed: Vec<String> },
    /// `ok` is false: the error it failed with, where there are texts or edits to tell of as well. A
    /// failure without any is the command's error.
    Failed { ok: bool, failed: String },
}

/// Counted from the two commits. The last line git prints is its own English, and after a pull that
/// brings a new file it is that file's mode.
fn files_changed_since(repo_root: &Path, before: Option<String>) -> Option<usize> {
    let (before, after) = (before?, read_head(repo_root).ok().flatten()?);
    if before == after {
        return Some(0);
    }
    let out = run_git(
        repo_root,
        &["diff", "--name-only", "--no-ext-diff", &before, &after],
    )
    .ok()?;
    out.success
        .then(|| out.stdout.lines().filter(|line| !line.is_empty()).count())
}

/// How a pull ended, and what of the person's is not at its place then.
struct Acted {
    ended: PullEnded,
    kept: Vec<KeptText>,
    /// The commit with the edits that are not back, and where it is.
    edits: Option<(String, Settled)>,
}

impl From<PullEnded> for Acted {
    fn from(ended: PullEnded) -> Self {
        Self {
            ended,
            kept: Vec::new(),
            edits: None,
        }
    }
}

/// How the merge half ended.
enum Pull {
    /// Git ran.
    Ran(Result<GitRun, String>),
    /// Nothing was merged: these files stand where the merge would write.
    InWay(Vec<String>),
    /// Git merged nothing over these files, which the person changed.
    Changed(Vec<String>),
}

impl Pull {
    /// Of a merge of `heads` that Git ran.
    fn of(run: Result<GitRun, String>, repo_root: &Path, heads: &[String]) -> Self {
        if run
            .as_ref()
            .is_ok_and(|run| !run.success && refusal(run) == OVER_CHANGES)
        {
            // Which they are cannot always be told; that they are there is.
            let changed = in_way::changed_files(repo_root, heads).unwrap_or_default();
            if !changed.is_empty() {
                return Self::Changed(changed);
            }
        }
        Self::Ran(run)
    }

    fn ended(self, upstream: &str, repo_root: &Path, before: Option<String>) -> PullEnded {
        let ok = false;
        match self {
            Self::InWay(in_way) => PullEnded::InWay { ok, in_way },
            Self::Changed(changed) => PullEnded::Changed { ok, changed },
            Self::Ran(Err(failed)) => PullEnded::Failed { ok, failed },
            Self::Ran(Ok(run)) if !run.success => PullEnded::Failed {
                ok,
                failed: refusal(&run),
            },
            Self::Ran(Ok(_)) => PullEnded::Pulled {
                ok: true,
                upstream: upstream.to_string(),
                changed_files: files_changed_since(repo_root, before),
            },
        }
    }
}

/// The code of a refusal over changes in no commit. It comes without Git's line, which ends before the
/// names it announces.
const OVER_CHANGES: &str = "local-changes";

/// Why a pull that ran did not go through.
fn refusal(run: &GitRun) -> String {
    let said = classified_error_string(&classify_git_error(&git_error_text(run), "pull"));
    if said.starts_with(OVER_CHANGES) {
        OVER_CHANGES.to_string()
    } else {
        said
    }
}

const PULL: [&str; 2] = ["pull", "--no-rebase"];

/// What was received for a pull, and for which branch.
pub(super) struct Received {
    branch: Option<String>,
    upstream: String,
    fetched: Fetched,
}

/// A pull is two runs, so that what the merge would write is known before it starts, and so that
/// nobody's commit waits for a slow remote. One connection serves both: the merge is of what this
/// received, which the remote's branches here keep from being collected.
pub(super) fn receive(turn: &Turn, vault: &GrantedVault) -> Result<Received, String> {
    let repo_root = require_repo_root(vault)?;
    let branch = get_current_branch(&repo_root)?;
    let Some(upstream) = get_upstream_ref(&repo_root)? else {
        let branch = branch.unwrap_or_else(|| "<branch>".into());
        return Err(coded("no-upstream", format!("git push -u origin {branch}")));
    };
    refuse_fetch_over_branches(&repo_root, None)?;
    let received = run_network_git(turn, &repo_root, &["fetch"])?;
    if !received.success {
        return Err(refusal(&received));
    }
    let fetched = Fetched::read(&repo_root)?;
    if fetched.commits.is_empty() {
        return Err(refusal(&nothing_fetched_to_merge(&repo_root)));
    }
    Ok(Received {
        branch,
        upstream,
        fetched,
    })
}

fn has_commit(repo_root: &Path) -> Result<bool, String> {
    let head = run_git(repo_root, &["rev-parse", "--verify", "-q", "HEAD"])?;
    Ok(head.success)
}

/// Merges what was received. It stops over a file that is in no commit, and when that cannot be
/// known, with the received commits kept. The merge is of the very commits looked at, except beside a
/// replaced filter: there it is of the followed branch, and one that another program fetches in
/// between is merged without a look.
///
/// It never rebases: a branch with commits on both sides merges instead of failing on git's "how to
/// reconcile" default, and Atlas never rewrites history the user already has.
fn run_merge(turn: &Turn, repo_root: &Path, fetched: &Fetched) -> Result<(Pull, NotBack), String> {
    let alone = |pull| (pull, NotBack::default());
    let has_commit = has_commit(repo_root)?;
    let is_filtered = replaces_a_filter(repo_root)?;
    refuse_noted_over(repo_root)?;
    // Before the look, whose own refusals would hide why this folder is not merged at all.
    refuse_named_program(repo_root, &PULL)?;
    if let Some(refused) = refused_beside_a_merge(repo_root)? {
        return Ok(alone(Pull::Ran(Ok(refused))));
    }
    if has_commit && !is_filtered {
        let heads = &fetched.commits;
        let (second_names, forwards) = match in_way::look(repo_root, heads)? {
            Look::Clear {
                second_names,
                forwards,
            } => (second_names, forwards),
            Look::InWay(in_way) => return Ok(alone(Pull::InWay(in_way))),
            Look::Changed(changed) => return Ok(alone(Pull::Changed(changed))),
        };
        // Git itself begins no such merge where it cannot make this commit.
        let take_edits = || SeenEdits::hold(turn, repo_root);
        let held = Held::before_a_merge(second_names, forwards, take_edits)?;
        let run = fetched.merge(turn, repo_root);
        let not_back = held.after_a_merge(turn, repo_root, &run);
        return Ok((Pull::of(run, repo_root, heads), not_back));
    }
    // From this repository's own ref: `hardened-git` knows this form, and looks at the documents it
    // would write in their stored form before it starts. Into a branch without a commit it writes over
    // no file, where `git merge` writes over an ignored one.
    let args = ["rev-parse", "--symbolic-full-name", "@{upstream}"];
    let followed = run_git(repo_root, &args)?;
    if !followed.success {
        return Ok(alone(Pull::Ran(Ok(followed))));
    }
    let followed = followed.stdout.trim().to_string();
    let mut held = None;
    if has_commit {
        let heads = std::slice::from_ref(&followed);
        let (second_names, forwards) = match in_way::look(repo_root, heads)? {
            Look::Clear {
                second_names,
                forwards,
            } => (second_names, forwards),
            Look::InWay(in_way) => return Ok(alone(Pull::InWay(in_way))),
            Look::Changed(changed) => return Ok(alone(Pull::Changed(changed))),
        };
        // Beside a filter of the repository's own no such commit may be made.
        let take_edits = || {
            Ok(SeenEdits::hold(turn, repo_root).unwrap_or_else(|_| {
                log::warn!("the edits beside a merge could not be held");
                None
            }))
        };
        held = Some(Held::before_a_merge(second_names, forwards, take_edits)?);
    }
    let run = run_network_git(turn, repo_root, &[PULL[0], PULL[1], ".", &followed]);
    fetched.note_again();
    let not_back = held.map(|held| held.after_a_merge(turn, repo_root, &run));
    let pull = Pull::of(run, repo_root, &[followed]);
    Ok((pull, not_back.unwrap_or_default()))
}

/// What Git says where it begins no merge, because one is open or files are in conflict. Asked before
/// the look, which would tell of the files that merge changed.
fn refused_beside_a_merge(repo_root: &Path) -> Result<Option<GitRun>, String> {
    let unmerged = run_git(repo_root, &["ls-files", "--unmerged"])?;
    let said = if !unmerged.stdout.is_empty() {
        "Pulling is not possible because of an unresolved conflict."
    } else if is_merge_open(repo_root)? {
        "You have not concluded your merge (MERGE_HEAD exists)."
    } else {
        return Ok(None);
    };
    Ok(Some(GitRun {
        success: false,
        stdout: String::new(),
        stderr: said.to_string(),
    }))
}

/// Asked for the merge alone: another act may be unfinished beside it.
fn is_merge_open(repo_root: &Path) -> Result<bool, String> {
    let asks = ["rev-parse", "--verify", "-q", "MERGE_HEAD"];
    Ok(run_git(repo_root, &asks)?.success)
}

/// What a merge could take away.
struct Held<'a> {
    second_names: SecondNames<'a>,
    seen_edits: Option<SeenEdits>,
}

/// What of the person's is not at its place after a merge.
#[derive(Default)]
struct NotBack {
    kept: Vec<KeptText>,
    edits: Option<(String, Settled)>,
}

impl<'a> Held<'a> {
    fn before_a_merge(
        mut second_names: SecondNames<'a>,
        forwards: bool,
        hold: impl FnOnce() -> Result<Option<SeenEdits>, String>,
    ) -> Result<Self, String> {
        let is_needed = second_names.sets_aside || !forwards;
        let seen_edits = if is_needed { hold() } else { Ok(None) };
        let noted = seen_edits.and_then(|edits| {
            if let Some(edits) = &edits {
                second_names.note_edits(edits.commit())?;
            }
            Ok(edits)
        });
        match noted {
            Ok(seen_edits) => Ok(Self {
                second_names,
                seen_edits,
            }),
            Err(error) => {
                // Git has not run, so each file is at its place.
                second_names.put_back(false);
                second_names.close();
                Err(error)
            }
        }
    }

    /// Puts back what the merge took away, however it ended. Edits that Git could not put back itself are
    /// on the list of stashes then.
    fn after_a_merge(self, turn: &Turn, repo_root: &Path, run: &Result<GitRun, String>) -> NotBack {
        // One that stopped at a conflict put nothing back either. No merge was open before this one.
        let went_well =
            run.as_ref().is_ok_and(|run| run.success) || is_merge_open(repo_root).unwrap_or(false);
        let kept = self.second_names.put_back(went_well);
        let edits = self.seen_edits.filter(|_| !went_well);
        let edits = edits.map(|it| (it.commit().to_string(), it.settle(turn, repo_root)));
        // The note stays for the next press where only it names the commit.
        if !matches!(edits, Some((_, Settled::InCommit))) {
            self.second_names.close();
        }
        NotBack {
            kept,
            edits: edits.filter(|(_, settled)| *settled != Settled::Back),
        }
    }
}

/// What a fetch brought for the branch to merge.
struct Fetched {
    commits: Vec<String>,
    /// Git's own note of them, which a merge message is made of.
    noted: String,
    /// `FETCH_HEAD`, where Git keeps it.
    note: PathBuf,
}

impl Fetched {
    fn read(repo_root: &Path) -> Result<Self, String> {
        let place = run_git(repo_root, &["rev-parse", "--git-path", "FETCH_HEAD"])?;
        let note = repo_root.join(place.stdout.trim());
        let noted = std::fs::read(&note)
            .map_err(|error| coded("git-command-failed", format!("FETCH_HEAD: {error}")))?;
        let noted = String::from_utf8_lossy(&noted).into_owned();
        // `<commit> TAB <not-for-merge or nothing> TAB <what it is>`.
        let commits = noted.lines().filter_map(|line| {
            let mut fields = line.split('\t');
            let commit = fields.next()?;
            (fields.next() == Some("") && valid_hash(commit)).then(|| commit.to_string())
        });
        Ok(Self {
            commits: commits.collect(),
            noted,
            note,
        })
    }

    /// A pull from this repository itself writes its own note over the one of the remote, by which the
    /// page knows when the remote was last asked.
    fn note_again(&self) {
        if let Err(error) = std::fs::write(&self.note, &self.noted) {
            log::warn!("the note of the last fetch was not written again: {error}");
        }
    }

    /// Merges these very commits, as `git pull --no-rebase` would, message included. `FETCH_HEAD`
    /// itself is not merged: another program may have fetched since what it named was looked at.
    fn merge(&self, turn: &Turn, repo_root: &Path) -> Result<GitRun, String> {
        let written = GitRun::from(run_git_with_input(
            repo_root,
            &["fmt-merge-msg", "--no-log"],
            self.noted.as_bytes(),
        )?);
        if !written.success {
            return Ok(written);
        }
        let message = written.stdout;
        let mut args = vec!["merge"];
        // `git pull --no-rebase` reads `pull.ff` this way, `only` included.
        let forward = run_git(
            repo_root,
            &["config", "--type=bool-or-str", "--get", "pull.ff"],
        )?;
        if forward.success {
            let never = forward.stdout.trim() == "false";
            args.push(if never { "--no-ff" } else { "--ff" });
        }
        args.extend(["-m", message.trim_end()]);
        args.extend(self.commits.iter().map(String::as_str));
        run_merge_half_of_pull(turn, repo_root, &args)
    }
}

/// `git pull`'s own answer when the remote no longer has the branch this one follows.
fn nothing_fetched_to_merge(repo_root: &Path) -> GitRun {
    let branch = get_current_branch(repo_root)
        .ok()
        .flatten()
        .unwrap_or_default();
    let key = format!("branch.{branch}.merge");
    let followed = run_git(repo_root, &["config", "--get", &key]).map(|out| out.stdout);
    GitRun {
        success: false,
        stdout: String::new(),
        stderr: format!(
            "Your configuration specifies to merge with the ref '{}'\n\
             from the remote, but no such ref was fetched.",
            followed.unwrap_or_default().trim()
        ),
    }
}

/// Opt-in. Missing upstream, conflict and non-fast-forward return a clean `Err`.
#[tauri::command]
pub async fn git_pull(vault_path: String) -> Result<GitPullResult, String> {
    run_blocking(move || {
        let vault = GrantedVault::named_or_code(&vault_path)?;
        pull(&Turns::of_the_app(), &vault)
    })
    .await
}

pub(super) fn pull(turns: &Turns, vault: &GrantedVault) -> Result<GitPullResult, String> {
    let received = with_turn(turns, vault, Doing::Pull, Part::Remote, receive);
    with_turn(
        turns,
        vault,
        Doing::Pull,
        Part::Work,
        |turn, vault| match &received {
            Ok(received) => merge_received(turn, vault, received),
            // What an earlier press left is told beside this too.
            Err(failed) => telling(turn, vault, |_| Err(failed.clone())),
        },
    )
}

pub(super) fn merge_received(
    turn: &Turn,
    vault: &GrantedVault,
    received: &Received,
) -> Result<GitPullResult, String> {
    telling(turn, vault, |repo_root| {
        if get_current_branch(repo_root)? != received.branch
            || get_upstream_ref(repo_root)?.as_ref() != Some(&received.upstream)
        {
            return Err(coded("pull-branch-changed", ""));
        }
        let before = read_head(repo_root)?;
        let (pull, not_back) = run_merge(turn, repo_root, &received.fetched)?;
        Ok(Acted {
            ended: pull.ended(&received.upstream, repo_root, before),
            kept: not_back.kept,
            edits: not_back.edits,
        })
    })
}

/// How `act` ended, with what an earlier press left and each stash that is new since.
fn telling(
    turn: &Turn,
    vault: &GrantedVault,
    act: impl FnOnce(&Path) -> Result<Acted, String>,
) -> Result<GitPullResult, String> {
    let repo_root = require_repo_root(vault)?;
    let before = listed_stashes(&repo_root)?;
    let LeftBefore {
        mut kept,
        stashes: earlier_stashes,
        commits: earlier_commits,
    } = left_before(turn, &repo_root)?;
    let acted =
        act(&repo_root).unwrap_or_else(|failed| PullEnded::Failed { ok: false, failed }.into());
    kept.extend(acted.kept);
    let (mut stashes, mut commits) = (Vec::new(), Vec::new());
    match acted.edits {
        Some((commit, Settled::InCommit)) => commits.push(commit),
        Some((commit, _)) => stashes.push(commit),
        None => {}
    }
    let now = listed_stashes(&repo_root).unwrap_or_else(|error| {
        log::warn!("the stashes could not be read after a pull: {error}");
        Vec::new()
    });
    for stash in now {
        if ![&before, &earlier_stashes, &stashes]
            .iter()
            .any(|known| known.contains(&stash))
        {
            stashes.push(stash);
        }
    }
    let edits = [&stashes, &commits, &earlier_stashes, &earlier_commits];
    let has_more = !kept.is_empty() || edits.iter().any(|commits| !commits.is_empty());
    match acted.ended {
        PullEnded::Failed { failed, .. } if !has_more => Err(failed),
        ended => Ok(GitPullResult {
            ended,
            kept,
            stashes,
            commits,
            earlier_stashes,
            earlier_commits,
        }),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitFetchResult {
    ok: bool,
    /// Empty when absent: `origin` was fetched then, or with `ok:false` nothing was.
    upstream: String,
    /// Re-measured after the fetch; the screen enables Pull/Push from it.
    ahead: Option<usize>,
    behind: Option<usize>,
    summary: String,
}

/// Receives only; the working tree is untouched. Runs only when the user presses it. A commit does not
/// wait for it: it moves the remote's branches here, each under Git's own lock.
#[tauri::command]
pub async fn git_fetch(vault_path: String) -> Result<GitFetchResult, String> {
    in_turn_on(Part::Remote, vault_path, Doing::Fetch, fetch).await
}

/// Receives what `origin` has for the repository of a folder the person connected as code, which is no
/// opened vault. `false` when nothing came.
#[tauri::command]
pub async fn git_fetch_code_folder(repository_path: String) -> Result<bool, String> {
    run_blocking(move || fetch_code_folder(&Turns::of_the_app(), &repository_path)).await
}

fn fetch_code_folder(turns: &Turns, repository_path: &str) -> Result<bool, String> {
    let folder = GrantedSource::named(repository_path)?;
    let repo_root = repository_of_code(&folder)?;
    Ok(repo_root.is_some_and(|root| fetch_prune_origin(turns, &root)))
}

pub(super) fn fetch(turn: &Turn, vault: &GrantedVault) -> Result<GitFetchResult, String> {
    let repo_root = require_repo_root(vault)?;
    let upstream = get_upstream_ref(&repo_root)?;
    let args: &[&str] = if upstream.is_some() {
        refuse_fetch_over_branches(&repo_root, None)?;
        &["fetch", "--prune"]
    } else if get_remote_url(&repo_root, "origin")?.is_none() {
        // A code, not a sentence: the page has the wording.
        return Ok(GitFetchResult {
            ok: false,
            upstream: String::new(),
            ahead: None,
            behind: None,
            summary: "remote-no-upstream".to_string(),
        });
    } else {
        refuse_fetch_over_branches(&repo_root, Some("origin"))?;
        if !lands_beside_the_persons_own(&repo_root) {
            // Pruning takes a tag away that was never pushed.
            return Err(coded("remote-writes-over-branches", "remote.origin.fetch"));
        }
        &["fetch", "--prune", "--no-prune-tags", "origin"]
    };
    let out = run_network_git(turn, &repo_root, args)?;
    if !out.success {
        // Keep git's reason and the next step; a failure without them cannot be fixed.
        let info = classify_git_error(&out.stderr, "fetch");
        return Err(classified_error_string(&info));
    }
    let Some(upstream) = upstream else {
        return Ok(GitFetchResult {
            ok: true,
            upstream: String::new(),
            ahead: None,
            behind: None,
            summary: "remote-uncounted".to_string(),
        });
    };
    // The fetch is done, so counts that do not come are unknown.
    let (ahead, behind) = divergence_counts(&repo_root).unwrap_or_default();
    Ok(GitFetchResult {
        ok: true,
        upstream,
        ahead,
        behind,
        summary: match (ahead, behind) {
            (Some(0), Some(0)) => "remote-in-sync".to_string(),
            (Some(_), Some(_)) => "remote-diverged".to_string(),
            (_, _) => "remote-uncounted".to_string(),
        },
    })
}

/// Argument arrays already prevent shell injection; this refuses empty,
/// whitespace-bearing and flag-like values.
fn validate_remote_url(url: &str) -> Result<String, String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Err(coded("remote-url-empty", ""));
    }
    if trimmed.starts_with('-') {
        return Err(coded("remote-url-leading-dash", ""));
    }
    if trimmed.chars().any(char::is_whitespace) {
        return Err(coded("remote-url-has-whitespace", ""));
    }
    // Only scp-like, https, ssh and file paths.
    // `https:/name:password@host` is no host called `https`.
    let looks_scp = trimmed
        .split_once(':')
        .and_then(|(place, _)| place.split_once('@'))
        .is_some_and(|(user, host)| !user.contains('/') && !host.is_empty());
    let looks_url = trimmed.starts_with("https://")
        || trimmed.starts_with("http://")
        || trimmed.starts_with("ssh://")
        || trimmed.starts_with("git://");
    // A Windows drive path is a path too, or a first send to a local backup fails there.
    let bytes = trimmed.as_bytes();
    let looks_drive_path = matches!(
        bytes,
        [drive, b':', b'\\' | b'/', ..] if drive.is_ascii_alphabetic()
    );
    let looks_path = trimmed.starts_with('/') || trimmed.starts_with("file://") || looks_drive_path;
    if !(looks_scp || looks_url || looks_path) {
        return Err(coded("remote-url-unrecognized", ""));
    }
    Ok(trimmed.to_string())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitSetRemoteResult {
    ok: bool,
    /// Always "origin".
    remote: String,
    url: String,
    /// The address before, where there was another one that may be shown.
    replaced: Option<String>,
}

/// Only addresses the user entered; nothing is guessed. No push happens here.
#[tauri::command]
pub async fn git_set_remote(vault_path: String, url: String) -> Result<GitSetRemoteResult, String> {
    in_turn_on(
        Part::Both,
        vault_path,
        Doing::Settings,
        move |turn, vault| set_remote(turn, vault, &url),
    )
    .await
}

pub(super) fn set_remote(
    turn: &Turn,
    vault: &GrantedVault,
    url: &str,
) -> Result<GitSetRemoteResult, String> {
    let repo_root = require_repo_root(vault)?;
    let clean = validate_remote_url(url)?;

    let existing = get_remote_url(&repo_root, "origin")?;
    // `add` fails when origin exists.
    let subcommand = if existing.is_some() { "set-url" } else { "add" };
    let out = run_git_write(
        turn,
        &repo_root,
        &["remote", subcommand, "origin", clean.as_str()],
    )?;
    if !out.success {
        let info = classify_git_error(&git_error_text(&out), "remote");
        return Err(classified_error_string(&info));
    }

    // The answer stands on the screen.
    let replaced = existing
        .filter(|prev| prev != &clean)
        .and_then(|prev| git_calls::remote_address::without_sign_in(&prev).address);

    Ok(GitSetRemoteResult {
        ok: true,
        remote: "origin".into(),
        url: clean,
        replaced,
    })
}
