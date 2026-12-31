const SLUG_PART_MAX_LEN: usize = 100;

/// What the repository's settings say of its remotes.
#[derive(Default)]
pub(super) struct Remotes {
    /// Whether one is set, whatever its name.
    pub(super) is_any: bool,
    /// The host and `owner/name` of `origin`, never its user information.
    pub(super) host: Option<String>,
    pub(super) slug: Option<String>,
}

pub(super) fn remotes(read: &dyn Fn(&[&str]) -> Option<String>) -> Remotes {
    let Some(set) = read(&["config", "--get-regexp", r"^remote\..*\.url$"]) else {
        return Remotes::default();
    };
    let of_origin = |line: &str| line.strip_prefix("remote.origin.url ").map(str::to_string);
    let origin = set.lines().filter_map(of_origin).next_back();
    let (host, slug) = origin.map_or((None, None), |url| host_and_slug(url.trim()));
    Remotes {
        is_any: true,
        host,
        slug,
    }
}

/// Reads `https://[user@]host[:port]/owner/name(.git)`, `ssh://…` and scp-like `[user@]host:owner/name`.
pub(crate) fn host_and_slug(url: &str) -> (Option<String>, Option<String>) {
    let (authority, path) = if let Some((_, rest)) = url.split_once("://") {
        rest.split_once('/').unwrap_or((rest, ""))
    } else if let Some((authority, path)) = url.split_once(':') {
        let windows_drive =
            authority.len() == 1 && authority.chars().all(|c| c.is_ascii_alphabetic());
        if authority.contains('/') || authority.contains('\\') || windows_drive {
            return (None, None);
        }
        (authority, path)
    } else {
        return (None, None);
    };
    let host_and_port = authority
        .rsplit_once('@')
        .map_or(authority, |(_, host)| host);
    let host = host_and_port
        .split(':')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    let host = (!host.is_empty()
        && host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-'))
    .then_some(host);
    let mut parts = path.trim_matches('/').trim_end_matches(".git").split('/');
    let slug = match (parts.next(), parts.next(), parts.next()) {
        (Some(owner), Some(name), None) if is_slug_part(owner) && is_slug_part(name) => {
            Some(format!("{owner}/{name}"))
        }
        _ => None,
    };
    (host, slug)
}

fn is_slug_part(part: &str) -> bool {
    !part.is_empty()
        && part.len() <= SLUG_PART_MAX_LEN
        && part
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'))
}
