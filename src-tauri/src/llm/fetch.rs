//! What another module may ask of the network without a line in the transfer log: one GET over
//! https. It has no body and no way to be given one, so nothing of a folder can leave in it by
//! mistake; the address and headers are the caller's own words.

use std::time::{Duration, Instant};

use super::http::{self, Answer, Call, Failure, Receive, Redirects, Route, Stop};

/// One GET and every bound on it.
pub(crate) struct Get<'a>(Call<'a>);

impl<'a> Get<'a> {
    /// An `http` address is refused before connecting, and a redirect comes back as the answer.
    pub(crate) fn over_https(url: &'a str) -> Self {
        Self(Call {
            https_only: true,
            ..Call::get(url)
        })
    }

    pub(crate) fn headers(self, headers: &'a [(String, String)]) -> Self {
        Self(self.0.headers(headers))
    }

    /// Ends the whole exchange after this long.
    pub(crate) fn total(self, total: Duration) -> Self {
        Self(self.0.total(total))
    }

    /// Ends it once the answer stays silent this long.
    pub(crate) fn idle(self, idle: Duration) -> Self {
        Self(Call {
            idle: Some(idle),
            ..self.0
        })
    }

    /// An answer longer than this is refused, not cut short.
    pub(crate) fn max_body(self, bytes: u64) -> Self {
        Self(Call {
            max_body: bytes,
            ..self.0
        })
    }

    /// Straight to the host, whatever proxy the environment names.
    pub(crate) fn past_proxies(self) -> Self {
        Self(Call {
            route: Route::Direct,
            ..self.0
        })
    }

    /// Follows up to this many hops, each to https; refused for a request with headers.
    pub(crate) fn following(self, hops: usize) -> Self {
        Self(Call {
            redirects: Redirects::FollowHttps(hops),
            ..self.0
        })
    }

    /// The whole answer, any status.
    pub(crate) fn answer(
        &self,
        stop: Stop<'_>,
        deadline: Option<Instant>,
    ) -> Result<Answer, Failure> {
        #[expect(
            clippy::disallowed_methods,
            reason = "a GET with no body; only the agent turn is held to `send_logged`"
        )]
        http::send(&self.0, stop, deadline)
    }

    /// Hands the answer to `receive` as it arrives, and returns the status.
    pub(crate) fn stream(
        &self,
        stop: Stop<'_>,
        deadline: Option<Instant>,
        receive: &mut dyn Receive,
    ) -> Result<u16, Failure> {
        #[expect(
            clippy::disallowed_methods,
            reason = "a GET with no body; only the agent turn is held to `send_logged`"
        )]
        http::stream(&self.0, stop, deadline, receive)
    }

    /// The request in words, header names without their values.
    #[cfg(test)]
    pub(crate) fn described(&self) -> String {
        let call = &self.0;
        let names: Vec<&str> = call.headers.iter().map(|(name, _)| name.as_str()).collect();
        format!(
            "{:?} {:?} {:?} https_only={} max_body={} headers={names:?} body={:?}",
            call.method, call.route, call.redirects, call.https_only, call.max_body, call.body
        )
    }
}
