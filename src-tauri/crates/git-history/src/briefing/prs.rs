#![allow(
    clippy::wildcard_imports,
    reason = "a file split out of its parent reads the parent names as its own; `expect` here is reported unfulfilled"
)]
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
use super::*;
use serde_json::Value;
use std::collections::hash_map::Entry;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

pub(crate) mod cache;
pub(crate) mod inventory;
pub(crate) mod response;
pub(super) use response::FetchError;
use response::PullLookupFailure;

const PR_LIMIT: usize = 40;
const REQUEST_LIMIT: usize = 80;
const PR_BYTES: usize = 2 * 1024 * 1024;

#[derive(Clone, Debug, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullDescription {
    pub number: u64,
    pub title: String,
    pub body: String,
    pub url: String,
    pub updated_at: String,
    pub fetched_at: String,
    pub digest: String,
    pub integration: String,
    #[serde(default)]
    pub copy_kind: String,
    #[serde(skip)]
    #[cfg(unix)]
    pub(super) merge_commit: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PullDescriptions {
    pub status: String,
    pub repository: String,
    pub descriptions: Vec<PullDescription>,
    pub unchecked: usize,
    pub unchecked_commits: Vec<String>,
    pub unlinked: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub failure: Option<PullLookupFailure>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub saved: Option<cache::SaveReport>,
}

pub(crate) fn github_repository(raw: &str) -> Option<String> {
    let path = raw
        .strip_prefix("https://github.com/")
        .or_else(|| raw.strip_prefix("git@github.com:"))?;
    let path = path
        .trim_end_matches('/')
        .strip_suffix(".git")
        .unwrap_or_else(|| path.trim_end_matches('/'));
    let parts: Vec<_> = path.split('/').collect();
    if parts.len() != 2
        || parts.iter().any(|part| {
            part.is_empty()
                || *part == "."
                || *part == ".."
                || !part
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
        })
    {
        return None;
    }
    Some(path.to_string())
}
fn source_receipt(
    source_path: &str,
    head: &str,
    tip: &str,
    base: Option<&str>,
    snapshot: &str,
) -> Result<(Identity, Vec<BriefingCommit>), String> {
    let current = picked_identity(source_path)?;
    if current.head != head {
        return Err("stale".into());
    }
    let receipts = RECEIPTS
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let receipt = receipts
        .iter()
        .rev()
        .find(|r| {
            r.snapshot == snapshot
                && r.identity.root == current.root
                && r.identity.object == current.object
                && r.identity.head == current.head
                && r.tip.as_deref() == Some(tip)
                && r.base.as_deref() == base
        })
        .ok_or("stale")?;
    Ok((current, receipt.commits.clone()))
}
fn repositories(root: &Path) -> Result<Vec<String>, String> {
    let remotes = text_git(root, &["remote"])?;
    let mut result = Vec::new();
    for name in remotes.lines().take(40) {
        if name.starts_with('-') || name.chars().any(char::is_control) {
            continue;
        }
        if let Ok(urls) = text_git(root, &["remote", "get-url", "--all", name]) {
            for repository in urls.lines().filter_map(github_repository) {
                if !result
                    .iter()
                    .any(|r: &String| r.eq_ignore_ascii_case(&repository))
                {
                    result.push(repository);
                }
            }
        }
    }
    Ok(result)
}
#[tauri::command(async)]
pub fn git_briefing_repositories(
    source_path: String,
    head: String,
    tip: String,
    base: Option<String>,
    snapshot: String,
) -> Result<Vec<String>, String> {
    actor_kit::blocking::in_place(|| {
        let (before, _) = source_receipt(&source_path, &head, &tip, base.as_deref(), &snapshot)?;
        let result = repositories(&before.root)?;
        if picked_identity(&source_path).ok().as_ref() != Some(&before) {
            return Err("stale".into());
        }
        Ok(result)
    })
}
fn candidates(message: &str) -> Vec<u64> {
    let mut numbers = Vec::new();
    for rest in message.split('#').skip(1) {
        let digits: String = rest
            .chars()
            .take_while(char::is_ascii_digit)
            .take(10)
            .collect();
        if let Ok(number) = digits.parse::<u64>()
            && number > 0
            && !numbers.contains(&number)
        {
            numbers.push(number);
        }
        if numbers.len() == PR_LIMIT {
            break;
        }
    }
    numbers
}

/// Whether `integration` is the commit that brought `merge` into the branch: it holds it, and its
/// first parent does not. A question Git did not answer proves neither.
fn introduced(root: &Path, merge: &str, integration: &str) -> bool {
    if !valid_hash(merge)
        || !valid_hash(integration)
        || is_ancestor(root, merge, integration) != Some(true)
    {
        return false;
    }
    let Ok(parents) = text_git(root, &["rev-list", "--parents", "-n", "1", integration]) else {
        return false;
    };
    match parents.split_whitespace().nth(1) {
        Some(parent) => is_ancestor(root, merge, parent) == Some(false),
        None => true,
    }
}

/// `None` when Git did not answer.
fn is_ancestor(root: &Path, commit: &str, of: &str) -> Option<bool> {
    let question = ["merge-base", "--is-ancestor", commit, of];
    match exit_code_of_git(root, &question, READ_DEADLINE) {
        Ok(0) => Some(true),
        Ok(1) => Some(false),
        Ok(_) | Err(_) => None,
    }
}

/// GitHub's own limit for one lookup, and the most the lookup may take with its wait.
const LOOKUP_TIMEOUT: Duration = Duration::from_secs(15);
const LOOKUP_DEADLINE: Duration = Duration::from_secs(20);

fn fetch(path: &str, limit: usize, cancelled: &AtomicBool) -> Result<(Value, usize), FetchError> {
    use model_calls::{fetch::Get, http::Stop};
    let url = format!("https://api.github.com/repos/{path}");
    let max = limit.min(524_288);
    let headers = response::github_headers();
    let deadline = std::time::Instant::now() + LOOKUP_DEADLINE;
    let answer = Get::over_https(&url)
        .headers(&headers)
        .total(LOOKUP_TIMEOUT)
        .max_body(max as u64)
        .answer(Stop::Flag(cancelled), Some(deadline))
        .map_err(|_| FetchError::Unavailable)?;
    response::parse(
        &response::Meta::of(answer.status, &answer.headers),
        &answer.body,
        max,
        answer.status < 400,
        rfc3339_time::now_unix_seconds(),
    )
}
#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
pub(super) fn collect(
    root: &Path,
    repository: &str,
    commits: &[BriefingCommit],
    mut get: impl FnMut(&str, usize) -> Result<(Value, usize), FetchError>,
    cancelled: &AtomicBool,
) -> PullDescriptions {
    let mut result = PullDescriptions {
        status: "measured".into(),
        repository: repository.into(),
        descriptions: vec![],
        unchecked: 0,
        unchecked_commits: vec![],
        unlinked: 0,
        failure: None,
        saved: None,
    };
    let (repo, mut bytes) = match get(repository, PR_BYTES) {
        Ok(value) => value,
        Err(error) => {
            result.failure = error.failure();
            result.status = "unavailable".into();
            result.unchecked = commits.len();
            result.unchecked_commits = commits.iter().map(|commit| commit.hash.clone()).collect();
            return result;
        }
    };
    let public = repo.get("private").and_then(Value::as_bool) == Some(false)
        && repo
            .get("full_name")
            .and_then(Value::as_str)
            .is_some_and(|name| name.eq_ignore_ascii_case(repository));
    if !public {
        result.status = "unavailable".into();
        result.unchecked = commits.len();
        result.unchecked_commits = commits.iter().map(|commit| commit.hash.clone()).collect();
        return result;
    }
    let mut requests = 1;
    let mut cache = std::collections::HashMap::new();
    let mut unlinked = HashSet::new();
    let started = std::time::Instant::now();
    for commit in commits {
        if cancelled.load(Ordering::Relaxed) {
            result.status = "cancelled".into();
            return result;
        }
        if result.failure.is_some() {
            result.unchecked += 1;
            result.unchecked_commits.push(commit.hash.clone());
            continue;
        }
        let mut checked = true;
        let mut numbers = candidates(&commit.message);
        if requests < REQUEST_LIMIT
            && bytes < PR_BYTES
            && started.elapsed() < Duration::from_secs(60)
        {
            requests += 1;
            match get(
                &format!("{repository}/commits/{}/pulls?per_page=10", commit.hash),
                PR_BYTES.saturating_sub(bytes),
            ) {
                Ok((value, size)) => {
                    bytes += size;
                    if let Some(associated) = value.as_array() {
                        if associated.len() == 10 {
                            checked = false;
                        }
                        for number in associated.iter().filter_map(|pr| pr["number"].as_u64()) {
                            if number > 0 && !numbers.contains(&number) {
                                numbers.push(number);
                            }
                        }
                    } else {
                        checked = false;
                    }
                }
                Err(error) => {
                    result.failure = error.failure();
                    checked = false;
                }
            }
        } else {
            checked = false;
        }
        for number in numbers {
            if result.failure.is_some() {
                checked = false;
                break;
            }
            if cancelled.load(Ordering::Relaxed) {
                result.status = "cancelled".into();
                return result;
            }
            if result.descriptions.iter().any(|pr| pr.number == number) {
                continue;
            }
            if result.descriptions.len() == PR_LIMIT
                || requests == REQUEST_LIMIT
                || bytes >= PR_BYTES
                || started.elapsed() > Duration::from_secs(60)
            {
                checked = false;
                break;
            }
            let pr: &Value = match cache.entry(number) {
                Entry::Occupied(known) => known.into_mut(),
                Entry::Vacant(slot) => {
                    requests += 1;
                    match get(
                        &format!("{repository}/pulls/{number}"),
                        PR_BYTES.saturating_sub(bytes),
                    ) {
                        Ok((value, size)) => {
                            bytes += size;
                            slot.insert(value)
                        }
                        Err(error) => {
                            result.failure = error.failure();
                            checked = false;
                            continue;
                        }
                    }
                }
            };
            let same = pr
                .pointer("/base/repo/full_name")
                .and_then(Value::as_str)
                .is_some_and(|name| name.eq_ignore_ascii_case(repository));
            let merge = pr
                .get("merge_commit_sha")
                .and_then(Value::as_str)
                .unwrap_or("");
            if !same
                || pr.get("merged").and_then(Value::as_bool) != Some(true)
                || !introduced(root, merge, &commit.hash)
            {
                unlinked.insert(number);
                continue;
            }
            let Some(title) = pr["title"].as_str() else {
                checked = false;
                continue;
            };
            let body = pr["body"].as_str().unwrap_or("");
            let Some(updated_at) = pr["updated_at"].as_str() else {
                checked = false;
                continue;
            };
            unlinked.remove(&number);
            result.descriptions.push(PullDescription {
                number,
                title: title.into(),
                body: body.into(),
                url: format!("https://github.com/{repository}/pull/{number}"),
                updated_at: updated_at.into(),
                fetched_at: rfc3339_time::now_text(),
                digest: hex_digest(&Sha256::digest(format!("{title}\0{body}\0{updated_at}"))),
                integration: commit.hash.clone(),
                #[cfg(unix)]
                merge_commit: merge.into(),
                copy_kind: "fresh".into(),
            });
        }
        if !checked {
            result.unchecked += 1;
            result.unchecked_commits.push(commit.hash.clone());
        }
    }
    result.unlinked = unlinked.len();
    if result.unchecked > 0 {
        result.status = "partial".into();
    }
    result
}
#[expect(
    clippy::too_many_arguments,
    reason = "each argument is a named field of the command the WebView sends"
)]
#[tauri::command]
pub async fn git_briefing_pull_descriptions(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    request_id: String,
    preserve_previous: bool,
    source_path: String,
    head: String,
    tip: String,
    base: Option<String>,
    repository: String,
    snapshot: String,
) -> Result<PullDescriptions, String> {
    let mut owned = model_calls::requests::registry().claim(window.label(), &request_id)?;
    let cancelled = Arc::new(AtomicBool::new(false));
    let worker_cancelled = cancelled.clone();
    let worker = tauri::async_runtime::spawn_blocking(move || {
        let (before, commits) =
            source_receipt(&source_path, &head, &tip, base.as_deref(), &snapshot)?;
        if !repositories(&before.root)?.iter().any(|r| r == &repository) {
            return Err("unavailable".into());
        }
        let ticket = cache::ticket(&app);
        if worker_cancelled.load(Ordering::Acquire) {
            return Err("cancelled".into());
        }
        let mut result = collect(
            &before.root,
            &repository,
            &commits,
            |path, limit| fetch(path, limit, &worker_cancelled),
            &worker_cancelled,
        );
        if picked_identity(&source_path).ok().as_ref() != Some(&before) {
            return Err("stale".into());
        }
        if !repositories(&before.root)?.contains(&repository) {
            return Err("stale".into());
        }
        result.saved = Some(cache::save(
            &ticket,
            &before,
            &result,
            &commits,
            &worker_cancelled,
            preserve_previous,
        ));
        Ok(result)
    });
    match futures_util::future::select(Box::pin(worker), Box::pin(owned.stopped())).await {
        futures_util::future::Either::Left((result, _)) => {
            result.map_err(|_| "unavailable".to_string())?
        }
        futures_util::future::Either::Right(((), worker)) => {
            cancelled.store(true, Ordering::Relaxed);
            let _ = worker.await;
            Err("cancelled".into())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn a_question_git_does_not_answer_is_no_proof_that_a_commit_brought_a_change_in() {
        let scratch = shown_changes::test_support::Scratch::new("introduced");
        let start = scratch.git(&["rev-parse", "HEAD"]);
        scratch.commit("two.md", "two");
        let change = scratch.git(&["rev-parse", "HEAD"]);
        scratch.commit("three.md", "three");
        let later = scratch.git(&["rev-parse", "HEAD"]);
        let root = scratch.work.as_path();
        assert!(introduced(root, &change, &change));
        assert!(!introduced(root, &change, &later));
        assert!(!introduced(root, &later, &change));

        // The parent's own object is gone, so whether it held the change is not known.
        let (folder, file) = start.split_at(2);
        std::fs::remove_file(root.join(".git/objects").join(folder).join(file)).unwrap();
        assert!(!introduced(root, &change, &change));
    }
    #[test]
    fn rate_limit_stops_further_network_calls_and_marks_unchecked_commits() {
        let commits: Vec<_> = ["a", "b"]
            .iter()
            .map(|hash| BriefingCommit {
                hash: hash.repeat(40),
                subject: "Merge #1".into(),
                message: "Merge #1".into(),
                message_complete: true,
                committed_at: "2026-10-26T00:00:00Z".into(),
                paths: vec![],
            })
            .collect();
        for fail_at in [1, 2, 3] {
            let mut calls = 0;
            let result = collect(
                Path::new("."),
                "owner/repo",
                &commits,
                |_, _| {
                    calls += 1;
                    if calls == fail_at {
                        return Err(FetchError::RateLimited(Some("2026-10-26T00:01:00Z".into())));
                    }
                    Ok((
                        if calls == 1 {
                            serde_json::json!({"private":false,"full_name":"owner/repo"})
                        } else {
                            serde_json::json!([{ "number": 1 }])
                        },
                        32,
                    ))
                },
                &AtomicBool::new(false),
            );
            assert_eq!(calls, fail_at);
            assert_eq!(result.unchecked_commits.len(), commits.len());
            assert_eq!(result.unchecked, commits.len());
            assert_eq!(result.failure.unwrap().kind, "rate-limited");
            assert_eq!(
                result.status,
                if fail_at == 1 {
                    "unavailable"
                } else {
                    "partial"
                }
            );
        }
    }
    #[test]
    fn remote_identity_never_keeps_credentials_queries_or_other_hosts() {
        assert_eq!(
            github_repository("git@github.com:owner/repo.git"),
            Some("owner/repo".into())
        );
        assert_eq!(
            github_repository("https://github.com/owner/repo.git"),
            Some("owner/repo".into())
        );
        for raw in [
            "https://token@github.com/owner/repo",
            "https://github.com/owner/repo?token=x",
            "https://evil.test/owner/repo",
            "https://github.com/owner/../repo",
        ] {
            assert_eq!(github_repository(raw), None);
        }
        assert_eq!(
            candidates("Merge #2925: message; unrelated #2; repeated #2925"),
            vec![2925, 2]
        );
    }
}
