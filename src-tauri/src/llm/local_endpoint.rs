use crate::coded_error::coded;
use std::process::Command;

/// Keyless connect-by-address: any OpenAI-compatible runner (Ollama, LM Studio,
/// vLLM) without naming vendors. No keychain and no auth header on this branch.
pub(super) const LOCAL_PROVIDER: &str = "local";
pub(super) const LOCAL_DEFAULT_BASE_URL: &str = "http://localhost:11434";
/// The OpenAI-compatible list, not Ollama's `/api/tags`, so any runner verifies the same way.
pub(super) const LOCAL_MODELS_PATH: &str = "models";
pub(super) const LOCAL_CHAT_PATH: &str = "chat/completions";

/// Rejects `http` beyond loopback (no plaintext vault excerpts on the internet),
/// userinfo (URL secrets leak into logs), whitespace or quotes (a new curl config
/// line) and query or fragment (an unconfigured endpoint).
pub(super) fn normalize_base_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err(coded("endpoint-empty", ""));
    }
    if trimmed.len() > 300 {
        return Err(coded("endpoint-too-long", ""));
    }
    if trimmed
        .chars()
        .any(|ch| ch.is_whitespace() || ch.is_control() || matches!(ch, '"' | '\\' | '?' | '#'))
    {
        return Err(coded("endpoint-invalid-characters", ""));
    }
    let (scheme, rest) = trimmed
        .split_once("://")
        .ok_or_else(|| coded("endpoint-scheme-unsupported", ""))?;
    if scheme != "http" && scheme != "https" {
        return Err(coded("endpoint-scheme-unsupported", ""));
    }
    let authority = rest.split('/').next().unwrap_or("");
    if authority.is_empty() {
        return Err(coded("endpoint-host-missing", ""));
    }
    if authority.contains('@') {
        return Err(coded("endpoint-credentials-in-url", ""));
    }
    if scheme == "http" && !is_loopback_authority(authority) {
        return Err(coded("endpoint-plaintext-blocked", ""));
    }
    Ok(trimmed.to_string())
}

pub(super) fn is_loopback_authority(authority: &str) -> bool {
    // `localhost:1@elsewhere` connects to `elsewhere`: a name with userinfo is never this computer.
    if authority.contains('@') {
        return false;
    }
    let host = match authority.strip_prefix('[') {
        Some(rest) => rest.split(']').next().unwrap_or(""),
        None => authority.split(':').next().unwrap_or(""),
    };
    host.eq_ignore_ascii_case("localhost")
        || host
            .parse::<std::net::IpAddr>()
            .is_ok_and(|address| address.is_loopback())
}

/// Whether a full URL's host is this computer, read as `normalize_base_url` reads one.
pub(super) fn is_loopback_url(url: &str) -> bool {
    url.split_once("://")
        .map(|(_, rest)| rest.split(['/', '?', '#']).next().unwrap_or(""))
        .is_some_and(is_loopback_authority)
}

/// Every variable curl reads a proxy or a proxy exception from.
const PROXY_VARIABLES: [&str; 8] = [
    "http_proxy",
    "HTTP_PROXY",
    "https_proxy",
    "HTTPS_PROXY",
    "all_proxy",
    "ALL_PROXY",
    "no_proxy",
    "NO_PROXY",
];

/// A GUI app inherits the session's proxy variables, and curl sends even a
/// `localhost` request through them; the screen promises a loopback request
/// stays on this computer, so it goes direct whatever the environment says.
pub(super) fn keep_on_this_computer(command: &mut Command) {
    command.args(["--noproxy", "*"]);
    for key in PROXY_VARIABLES {
        command.env_remove(key);
    }
}

/// Accepts both Ollama's bare address and LM Studio's `/v1` as pasted.
pub(super) fn local_endpoint(base_url: &str, path: &str) -> String {
    if base_url.ends_with("/v1") {
        format!("{base_url}/{path}")
    } else {
        format!("{base_url}/v1/{path}")
    }
}

#[cfg(test)]
mod tests;
