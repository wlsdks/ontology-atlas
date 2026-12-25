use atlas_contract::coded_error::coded;

/// Keyless connect-by-address: any OpenAI-compatible runner (Ollama, LM Studio,
/// vLLM) without naming vendors. No keychain and no auth header on this branch.
pub(super) const LOCAL_PROVIDER: &str = "local";
pub const LOCAL_DEFAULT_BASE_URL: &str = "http://localhost:11434";
/// The OpenAI-compatible list, not Ollama's `/api/tags`, so any runner verifies the same way.
pub(super) const LOCAL_MODELS_PATH: &str = "models";
pub(super) const LOCAL_CHAT_PATH: &str = "chat/completions";

/// Rejects `http` beyond loopback (no plaintext vault excerpts on the internet),
/// userinfo (URL secrets leak into logs), whitespace or quotes (an address that reads
/// differently in a log than on the wire) and query or fragment (an unconfigured endpoint).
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
    let authority = rest.split('/').next().unwrap_or("");
    refuse_unsafe_authority(scheme, authority)?;
    Ok(trimmed.to_string())
}

/// Where the app sends anything of the person's: over https, or to this computer, and never with an
/// id or a password in the address. `Err` is coded, in words the page has.
pub(super) fn refuse_unsafe_authority(scheme: &str, authority: &str) -> Result<(), String> {
    if scheme != "http" && scheme != "https" {
        return Err(coded("endpoint-scheme-unsupported", ""));
    }
    if authority.is_empty() {
        return Err(coded("endpoint-host-missing", ""));
    }
    if authority.contains('@') {
        return Err(coded("endpoint-credentials-in-url", ""));
    }
    if scheme == "http" && !is_loopback_authority(authority) {
        return Err(coded("endpoint-plaintext-blocked", ""));
    }
    Ok(())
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
