//! What a browser tab may ask for: `http` and `https` with a host. A typed word is never sent to a search
//! engine, so nothing leaves the computer that the person did not write as an address.

mod keyboard_turn;
mod page_state;
mod standing;

use std::fmt;

use url::{Host, Url};

pub use keyboard_turn::KeyboardTurn;
pub use page_state::{PageState, PageTrouble};
pub use standing::StandingAddress;

/// Longer than any address a person types or a page needs, and short enough to hold and to show.
const LONGEST: usize = 8 * 1024;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct WebAddress(Url);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct NotAnAddress;

impl WebAddress {
    /// Reads what a person typed: a whole address, `example.com/path`, `localhost:3000`, or a port of this
    /// computer: `3000/cart`.
    pub fn typed(text: &str) -> Result<Self, NotAnAddress> {
        let text = text.trim();
        if text.is_empty() || text.len() > LONGEST || text.contains(is_no_part_of_an_address) {
            return Err(NotAnAddress);
        }
        let after = text.strip_prefix(':').unwrap_or(text);
        let (port, rest) = after.split_at(after.find(['/', '?', '#']).unwrap_or(after.len()));
        if port.bytes().all(|byte| byte.is_ascii_digit()) {
            return port
                .parse::<u16>()
                .ok()
                .filter(|port| *port > 0)
                .and_then(|port| Self::of(&format!("http://localhost:{port}{rest}")))
                .ok_or(NotAnAddress);
        }
        if has_a_scheme(text) {
            return Self::of(text).ok_or(NotAnAddress);
        }
        Self::without_a_scheme(text).ok_or(NotAnAddress)
    }

    /// A whole address, or none where it is no web page.
    pub fn of(url: &str) -> Option<Self> {
        let url = Url::parse(url).ok()?;
        let is_web = matches!(url.scheme(), "http" | "https") && url.has_host();
        // A name in front of the host is how one address is dressed as another.
        let has_a_name = !url.username().is_empty() || url.password().is_some();
        (is_web && !has_a_name).then_some(Self(url))
    }

    pub fn as_str(&self) -> &str {
        self.0.as_str()
    }

    fn without_a_scheme(text: &str) -> Option<Self> {
        let place = text.split(['/', '?', '#']).next()?;
        // `javascript:…`, `mailto:…` and the like end here: what follows a host is only a port.
        let has_a_port = match place.strip_prefix('[') {
            Some(rest) => rest.split_once(']')?.1.starts_with(':'),
            None => match place.split_once(':') {
                Some((_, port)) => port.parse::<u16>().is_ok().then_some(true)?,
                None => false,
            },
        };
        let plain = Self::of(&format!("http://{text}"))?;
        let is_here = is_an_address_of_a_machine(&plain.0);
        let has_a_dot = plain
            .0
            .host_str()
            .is_some_and(|host| host.trim_end_matches('.').contains('.'));
        if is_here || (has_a_port && plain.0.port() != Some(443)) {
            return Some(plain);
        }
        has_a_dot
            .then(|| Self::of(&format!("https://{text}")))
            .flatten()
    }
}

impl fmt::Display for WebAddress {
    fn fmt(&self, to: &mut fmt::Formatter<'_>) -> fmt::Result {
        to.write_str(self.as_str())
    }
}

/// Where a page may go by itself, one of its frames included: the web, and the empty pages that frames begin as.
pub fn may_go(url: &str) -> bool {
    if matches!(url, "about:blank" | "about:srcdoc") {
        return true;
    }
    Url::parse(url).is_ok_and(|url| matches!(url.scheme(), "http" | "https") && url.has_host())
}

/// As a person may read it: without a name and a password in front of the host, which look like the host
/// itself. Nothing for what cannot be read.
pub fn to_show(url: &str) -> String {
    let Ok(mut read) = Url::parse(url) else {
        return String::new();
    };
    if read.username().is_empty() && read.password().is_none() {
        return url.to_owned();
    }
    if read.set_username("").is_err() || read.set_password(None).is_err() {
        return String::new();
    }
    read.into()
}

fn is_no_part_of_an_address(character: char) -> bool {
    character.is_whitespace() || character.is_control()
}

fn has_a_scheme(text: &str) -> bool {
    let starts = |scheme: &str| {
        text.get(..scheme.len())
            .is_some_and(|start| start.eq_ignore_ascii_case(scheme))
    };
    starts("http:")
        || starts("https:")
        || text.split(['/', '?', '#']).next().is_some_and(|start| {
            start.ends_with(':')
                && text
                    .get(start.len()..)
                    .is_some_and(|rest| rest.starts_with("//"))
        })
}

/// This computer, or a machine named by its number: such a server seldom has a certificate.
fn is_an_address_of_a_machine(url: &Url) -> bool {
    match url.host() {
        Some(Host::Domain(name)) => name == "localhost" || name.ends_with(".localhost"),
        Some(Host::Ipv4(_) | Host::Ipv6(_)) => true,
        None => false,
    }
}

#[cfg(test)]
mod tests;
