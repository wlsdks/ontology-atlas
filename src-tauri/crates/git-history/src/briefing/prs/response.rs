use serde::Serialize;
use serde_json::Value;

/// The rate-limit headers together may not exceed this.
const META_LIMIT: usize = 512;

/// The anonymous, read-only request every GitHub lookup sends.
pub(crate) fn github_headers() -> Vec<(String, String)> {
    vec![
        ("Accept".into(), "application/vnd.github+json".into()),
        ("X-GitHub-Api-Version".into(), "2022-11-28".into()),
    ]
}

/// What a GitHub answer says besides its body.
#[derive(Debug, Default)]
pub(crate) struct Meta<'a> {
    pub status: u16,
    pub remaining: &'a str,
    pub reset: &'a str,
    pub retry_after: &'a str,
}

/// A header's first value as text; absent or not text reads as empty.
pub(super) fn header<'h>(headers: &'h reqwest::header::HeaderMap, name: &str) -> &'h str {
    headers
        .get(name)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("")
}

impl<'a> Meta<'a> {
    pub(crate) fn of(status: u16, headers: &'a reqwest::header::HeaderMap) -> Self {
        Self {
            status,
            remaining: header(headers, "x-ratelimit-remaining"),
            reset: header(headers, "x-ratelimit-reset"),
            retry_after: header(headers, "retry-after"),
        }
    }

    /// The requests that this internet address has left, told with every answer.
    pub(crate) fn requests_left(&self) -> Option<u64> {
        self.remaining.parse().ok()
    }

    /// When GitHub counts anew, in Unix seconds: a later moment, and within a day.
    pub(crate) fn counts_anew_at(&self, now: i64) -> Option<i64> {
        self.reset.parse().ok().filter(|at| is_soon(*at, now))
    }
}

const fn is_soon(at: i64, now: i64) -> bool {
    at > now && at <= now.saturating_add(86_400)
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PullLookupFailure {
    pub kind: &'static str,
    pub retry_at: Option<String>,
}

#[derive(Debug)]
pub(crate) enum FetchError {
    /// It is private, or there is none: without a sign-in GitHub answers both alike.
    NotFound,
    Unavailable,
    RateLimited(Option<String>),
}
impl From<&str> for FetchError {
    fn from(_: &str) -> Self {
        Self::Unavailable
    }
}
impl FetchError {
    #[expect(
        clippy::unnecessary_wraps,
        reason = "its signature matches the functions it stands beside, which can fail"
    )]
    pub(super) fn failure(self) -> Option<PullLookupFailure> {
        match self {
            Self::RateLimited(retry_at) => Some(PullLookupFailure {
                kind: "rate-limited",
                retry_at,
            }),
            Self::NotFound | Self::Unavailable => Some(PullLookupFailure {
                kind: "unavailable",
                retry_at: None,
            }),
        }
    }
}

/// `success` is false for any status from 400 up, whose body is not read as an answer.
pub(crate) fn parse(
    meta: &Meta<'_>,
    body: &[u8],
    max: usize,
    success: bool,
    now: i64,
) -> Result<(Value, usize), FetchError> {
    let meta_length = meta.remaining.len() + meta.reset.len() + meta.retry_after.len();
    if body.len() > max || meta_length > META_LIMIT {
        return Err(FetchError::Unavailable);
    }
    let status = meta.status;
    let remaining = meta.requests_left();
    let retry_after = meta
        .retry_after
        .parse::<i64>()
        .ok()
        .filter(|v| *v > 0 && *v <= 86_400);
    if status == 429 || (status == 403 && (remaining == Some(0) || retry_after.is_some())) {
        let reset = if remaining == Some(0) {
            meta.reset.parse::<i64>().ok()
        } else {
            None
        };
        let retry_at = reset
            .into_iter()
            .chain(retry_after.and_then(|v| now.checked_add(v)))
            .filter(|at| is_soon(*at, now))
            .max()
            .and_then(rfc3339_time::Timestamp::from_unix_seconds)
            .map(rfc3339_time::Timestamp::to_text);
        return Err(FetchError::RateLimited(retry_at));
    }
    if status == 404 {
        return Err(FetchError::NotFound);
    }
    if !success || !(200..300).contains(&status) {
        return Err(FetchError::Unavailable);
    }
    serde_json::from_slice(body)
        .map(|v| (v, body.len()))
        .map_err(|_| FetchError::Unavailable)
}

#[cfg(test)]
mod tests {
    use super::*;
    const NOW: i64 = 1_790_000_000;

    /// `status<TAB>remaining<TAB>reset<TAB>retry-after`, as the headers would hold them.
    fn meta(fields: &str) -> Meta<'_> {
        let mut parts = fields.split('\t');
        Meta {
            status: parts.next().unwrap().parse().unwrap(),
            remaining: parts.next().unwrap_or(""),
            reset: parts.next().unwrap_or(""),
            retry_after: parts.next().unwrap_or(""),
        }
    }

    #[test]
    fn recognizes_only_rate_limit_evidence_and_bounds_retry_times() {
        for fields in [
            "403\t0\t1790000060\t",
            "429\t\t\t60",
            "403\t58\t1790000001\t60",
        ] {
            let Err(FetchError::RateLimited(Some(at))) = parse(&meta(fields), b"", 20, false, NOW)
            else {
                panic!("missing rate limit: {fields}");
            };
            assert_eq!(
                at,
                rfc3339_time::Timestamp::from_unix_seconds(NOW + 60)
                    .unwrap()
                    .to_text()
            );
        }
        for fields in ["403\t58\t1790000060\t", "500\t0\t1790000060\t"] {
            assert!(matches!(
                parse(&meta(fields), b"", 20, false, NOW),
                Err(FetchError::Unavailable)
            ));
        }
        assert!(matches!(
            parse(&meta("404\t0\t1790000060\t"), b"", 20, false, NOW),
            Err(FetchError::NotFound)
        ));
        for reset in [
            "invalid",
            "1790000000",
            "999999999999999999999",
            "1791000000",
        ] {
            assert!(matches!(
                parse(&meta(&format!("403\t0\t{reset}\t")), b"", 20, false, NOW),
                Err(FetchError::RateLimited(None))
            ));
        }
        assert!(matches!(
            parse(&meta("429\t\t\t"), b"", 20, false, NOW),
            Err(FetchError::RateLimited(None))
        ));
    }

    #[test]
    fn keeps_successful_json_and_rejects_oversized_bodies_or_metadata() {
        assert_eq!(
            parse(&meta("200\t0\t1790000060\t"), b"{}", 2, true, NOW).unwrap(),
            (serde_json::json!({}), 2)
        );
        let long = format!("200\t{}\t\t", "0".repeat(600));
        assert!(matches!(
            parse(&meta(&long), b"{}", 2, true, NOW),
            Err(FetchError::Unavailable)
        ));
        assert!(parse(&meta("200\t0\t\t"), b"{\"x\":1}", 2, true, NOW).is_err());
        assert!(parse(&meta("302\t\t\t"), b"{}", 2, true, NOW).is_err());
    }

    #[test]
    fn reads_the_rate_limit_headers_of_an_answer() {
        let mut headers = reqwest::header::HeaderMap::new();
        headers.insert("x-ratelimit-remaining", "0".parse().unwrap());
        headers.insert("x-ratelimit-reset", "1790000060".parse().unwrap());
        let read = Meta::of(403, &headers);
        assert_eq!(
            (read.remaining, read.reset, read.retry_after),
            ("0", "1790000060", "")
        );
        assert_eq!(read.requests_left(), Some(0));
        assert_eq!(read.counts_anew_at(NOW), Some(NOW + 60));
        assert_eq!(read.counts_anew_at(NOW + 60), None);
    }
}
