#![allow(
    clippy::wildcard_imports,
    reason = "a file split out of its parent reads the parent names as its own; `expect` here is reported unfulfilled"
)]
use super::*;
use std::process::Stdio;

pub(super) struct Page {
    pub(super) value: Value,
    pub(super) link: String,
    pub(super) bytes: usize,
}

#[derive(Debug)]
pub(super) enum PageError {
    Unavailable,
    RateLimited(Option<String>),
    Oversized,
    Cancelled,
    Deadline,
}

pub(super) fn next_page(
    link: &str,
    repository: &str,
    repository_id: u64,
    page: usize,
    size: usize,
) -> Result<bool, ()> {
    if link.is_empty() {
        return Ok(false);
    }
    let prefix = format!("https://api.github.com/repos/{repository}/pulls?");
    let id_prefix = format!("https://api.github.com/repositories/{repository_id}/pulls?");
    let mut found = false;
    for entry in link.split(',') {
        let (target, params) = entry.trim().split_once(';').ok_or(())?;
        let target = target
            .trim()
            .strip_prefix('<')
            .and_then(|s| s.strip_suffix('>'))
            .ok_or(())?;
        let rel = params
            .trim()
            .strip_prefix("rel=\"")
            .and_then(|s| s.strip_suffix('"'))
            .ok_or(())?;
        if !matches!(rel, "first" | "last" | "next" | "prev") {
            return Err(());
        }
        if rel != "next" {
            continue;
        }
        if found {
            return Err(());
        }
        let query = target
            .strip_prefix(&prefix)
            .or_else(|| target.strip_prefix(&id_prefix))
            .ok_or(())?;
        let mut pairs = BTreeMap::new();
        for pair in query.split('&') {
            let (key, value) = pair.split_once('=').ok_or(())?;
            if pairs.insert(key, value).is_some() {
                return Err(());
            }
        }
        if pairs.len() != 5
            || pairs.get("state") != Some(&"all")
            || pairs.get("sort") != Some(&"updated")
            || pairs.get("direction") != Some(&"desc")
            || pairs.get("per_page").and_then(|n| n.parse::<usize>().ok()) != Some(size)
            || pairs.get("page").and_then(|n| n.parse::<usize>().ok()) != page.checked_add(1)
        {
            return Err(());
        }
        found = true;
    }
    Ok(found)
}

pub(super) fn page_path(repository: &str, size: usize, page: usize) -> String {
    format!("{repository}/pulls?state=all&sort=updated&direction=desc&per_page={size}&page={page}")
}

pub(super) fn local_git(
    root: &Path,
    args: &[&str],
    deadline: Instant,
    cancelled: &AtomicBool,
) -> Result<String, String> {
    if cancelled.load(Ordering::Acquire) {
        return Err("cancelled".into());
    }
    if Instant::now() >= deadline {
        return Err("deadline".into());
    }
    let mut command = git_command(root, args).map_err(|_| "unavailable")?;
    command
        .env("GIT_NO_REPLACE_OBJECTS", "1")
        .env("LC_ALL", "C")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    let mut child = command.spawn().map_err(|_| "unavailable")?;
    let stdout = child.stdout.take().ok_or("unavailable")?;
    let (send, receive) = std::sync::mpsc::sync_channel(1);
    std::thread::spawn(move || {
        let mut bytes = Vec::new();
        let output = stdout.take(4097).read_to_end(&mut bytes);
        let _ = send.send(output.map(|_| bytes));
    });
    let bytes = loop {
        if cancelled.load(Ordering::Acquire) || Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            return Err(if cancelled.load(Ordering::Acquire) {
                "cancelled"
            } else {
                "deadline"
            }
            .into());
        }
        match receive.recv_timeout(Duration::from_millis(50)) {
            Ok(Ok(bytes)) if bytes.len() <= 4096 => break bytes,
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("unavailable".into());
            }
        }
    };
    let status = loop {
        if cancelled.load(Ordering::Acquire) || Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            return Err(if cancelled.load(Ordering::Acquire) {
                "cancelled"
            } else {
                "deadline"
            }
            .into());
        }
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => std::thread::sleep(Duration::from_millis(10)),
            Err(_) => return Err("unavailable".into()),
        }
    };
    if !status.success() {
        return Err("unavailable".into());
    }
    String::from_utf8(bytes)
        .map(|value| value.trim().into())
        .map_err(|_| "unavailable".into())
}

pub(super) fn identity_until(
    source_path: &str,
    deadline: Instant,
    cancelled: &AtomicBool,
) -> Result<Identity, String> {
    let root = crate::canonical_source_root(source_path).map_err(|_| "unavailable")?;
    let top = local_git(
        &root,
        &["rev-parse", "--show-toplevel"],
        deadline,
        cancelled,
    )?;
    if crate::verbatim::canonicalize(top).ok().as_ref() != Some(&root) {
        return Err("unavailable".into());
    }
    let (head, line) = crate::git::base_line::merged_line_tip(&|args: &[&str]| {
        local_git(&root, args, deadline, cancelled).ok()
    })
    .ok_or("unavailable")?;
    let metadata = fs::metadata(&root).map_err(|_| "unavailable")?;
    #[cfg(unix)]
    let object = {
        use std::os::unix::fs::MetadataExt;
        (metadata.dev(), metadata.ino())
    };
    #[cfg(not(unix))]
    let object = {
        let _ = metadata;
        (0, 0)
    };
    Ok(Identity {
        scope: SourceScope::Picked,
        root,
        head,
        line,
        object,
    })
}

pub(super) fn repositories_until(
    root: &Path,
    deadline: Instant,
    cancelled: &AtomicBool,
) -> Result<Vec<String>, String> {
    let remotes = local_git(root, &["remote"], deadline, cancelled)?;
    let mut result = Vec::new();
    for name in remotes.lines().take(40) {
        if name.starts_with('-') || name.chars().any(char::is_control) {
            continue;
        }
        match local_git(
            root,
            &["remote", "get-url", "--all", name],
            deadline,
            cancelled,
        ) {
            Ok(urls) => {
                for repository in urls.lines().filter_map(github_repository) {
                    if !result
                        .iter()
                        .any(|name: &String| name.eq_ignore_ascii_case(&repository))
                    {
                        result.push(repository);
                    }
                }
            }
            Err(error) if error == "deadline" || error == "cancelled" => return Err(error),
            Err(_) => {}
        }
    }
    Ok(result)
}

/// GitHub's own limit for one page.
const PAGE_TIMEOUT: Duration = Duration::from_secs(15);

pub(super) fn fetch(
    path: &str,
    limit: usize,
    deadline: Instant,
    cancelled: &AtomicBool,
) -> Result<Page, PageError> {
    use crate::llm::http::{self, Failure, Stop};
    if cancelled.load(Ordering::Acquire) {
        return Err(PageError::Cancelled);
    }
    let remaining = deadline
        .checked_duration_since(Instant::now())
        .ok_or(PageError::Deadline)?;
    let url = format!("https://api.github.com/repos/{path}");
    let headers = response::github_headers();
    #[expect(
        clippy::disallowed_methods,
        reason = "the app's own send; only the agent turn is held to `send_logged`"
    )]
    let answer = http::send(
        &public_call(&url, &headers, remaining.min(PAGE_TIMEOUT), limit),
        Stop::Flag(cancelled),
        Some(deadline),
    )
    .map_err(|failure| match failure {
        Failure::Cancelled => PageError::Cancelled,
        Failure::Deadline => PageError::Deadline,
        Failure::TooLarge => PageError::Oversized,
        _ => PageError::Unavailable,
    })?;
    let link = response::header(&answer.headers, "link");
    parse_response(
        &answer.body,
        link,
        &response::Meta::of(answer.status, &answer.headers),
        limit,
        answer.status < 400,
    )
}

/// An anonymous GET straight to GitHub: no proxy, no redirect, https only, at most `limit` bytes.
pub(super) fn public_call<'a>(
    url: &'a str,
    headers: &'a [(String, String)],
    timeout: Duration,
    limit: usize,
) -> crate::llm::http::Call<'a> {
    use crate::llm::http::{Call, Redirects, Route};
    Call {
        route: Route::Direct,
        redirects: Redirects::Refuse,
        https_only: true,
        max_body: limit as u64,
        ..Call::get(url).headers(headers).total(timeout)
    }
}

pub(super) fn parse_response(
    body: &[u8],
    link: &str,
    meta: &response::Meta<'_>,
    max: usize,
    success: bool,
) -> Result<Page, PageError> {
    if link.len() > LINK_BYTES || link.contains(['\n', '\r', '\t']) {
        return Err(PageError::Unavailable);
    }
    if body.len() > max {
        return Err(PageError::Oversized);
    }
    match response::parse(meta, body, max, success, crate::rfc3339::now_unix_seconds()) {
        Ok((value, size)) => Ok(Page {
            value,
            link: link.into(),
            bytes: size,
        }),
        Err(FetchError::RateLimited(at)) => Err(PageError::RateLimited(at)),
        Err(_) => Err(PageError::Unavailable),
    }
}
