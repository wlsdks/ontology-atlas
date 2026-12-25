//! Where a body goes, read once: the transport connects to the parsed address its line was held to,
//! so no second reading can find another host in the same text.

use reqwest::Url;

use super::local_endpoint::refuse_unsafe_authority;
use atlas_contract::coded_error::coded;

/// An address a body may go to: https, or this computer, and no id or password in it.
pub(super) struct Address(Url);

impl Address {
    /// `Err` is why, coded: nothing is sent there.
    pub(super) fn read(text: &str) -> Result<Self, String> {
        let url = Url::parse(text).map_err(|_| coded("endpoint-invalid-characters", ""))?;
        if !url.username().is_empty() || url.password().is_some() {
            return Err(coded("endpoint-credentials-in-url", ""));
        }
        refuse_unsafe_authority(url.scheme(), &authority(&url))?;
        Ok(Self(url))
    }

    /// The host, with a port that is not the scheme's own: what a line of the transfer log names.
    pub(super) fn host(&self) -> String {
        authority(&self.0)
    }

    pub(super) fn url(&self) -> &Url {
        &self.0
    }
}

/// The host a request to `url` connects to, as a line names it; empty for an address no request can
/// be made to.
pub(super) fn host_of(url: &str) -> String {
    Url::parse(url).map_or_default(|url| authority(&url))
}

fn authority(url: &Url) -> String {
    let host = url.host_str().unwrap_or_default();
    match url.port() {
        Some(port) => format!("{host}:{port}"),
        None => host.to_string(),
    }
}

#[cfg(test)]
mod tests;
