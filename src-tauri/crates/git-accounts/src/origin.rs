//! Where `origin` is, as far as the way of signing in hangs on it.

use std::path::Path;

use atlas_contract::wire;
use git_calls::remote_address::without_sign_in;

use super::reached::fetched_and_pushed;
use crate::identity::settings::{Settings, Source};

/// The hosts whose SSH address follows from the HTTPS one.
const KNOWN: [&str; 3] = ["github.com", "gitlab.com", "bitbucket.org"];

/// Why a choice leaves the address and the sign-in as they are.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum SignInKept {
    /// The address signs in by itself, or may: Atlas may neither keep that text nor lose it.
    InAddress,
    /// This repository pushes to another address, or `origin` has several.
    OtherPushAddress,
}

/// What carries the sign-in to the remote.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Transport {
    Ssh,
    Https,
    /// A sign-in saved for `https://` is not given to it.
    Http,
    /// One that nobody signs in by.
    Other,
}

/// `origin` as Git fetches from it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Origin {
    Absent,
    Kept(SignInKept),
    Ssh {
        host: String,
    },
    Web {
        /// As the settings hold it.
        url: String,
        is_encrypted: bool,
        host: String,
        /// `None` for a host whose SSH address Atlas does not know.
        ssh: Option<String>,
    },
    /// A folder, or a way that nobody signs in by.
    NoSignIn,
}

/// `origin` for both ways, by what Git's own rules make of its address.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Remote {
    pub(crate) origin: Origin,
    pushes_over: Option<Transport>,
    /// A rule leads one of the ways over another transport than the address in the settings names.
    pub(crate) is_turned: bool,
}

impl Remote {
    /// `config` is the one file that Atlas may write.
    pub(crate) fn of(settings: &Settings<'_>, config: &Path) -> Self {
        let plain = |origin: Origin| Self {
            origin,
            pushes_over: None,
            is_turned: false,
        };
        let kept = |why| plain(Origin::Kept(why));
        if settings.last("remote.origin.pushurl").is_some() {
            return kept(SignInKept::OtherPushAddress);
        }
        let mut urls = settings.all("remote.origin.url");
        let (first, second) = (urls.next(), urls.next());
        let Some(first) = first else {
            return plain(Origin::Absent);
        };
        if second.is_some() || first.source != Source::Repository || !first.is_in(config) {
            return kept(SignInKept::OtherPushAddress);
        }
        let Some(url) = first.text() else {
            return kept(SignInKept::InAddress);
        };
        let [fetched, pushed] = fetched_and_pushed(settings, url);
        let set = Origin::of_address(url);
        // `gh:acme/app` says nothing by itself, and holds no sign-in of its own.
        let is_short = fetched != url && !url.contains(['@', '%']);
        if set.kept().is_some() && !is_short {
            return Self {
                is_turned: fetched != url,
                ..plain(set)
            };
        }
        let (mut origin, push) = (Origin::of_address(&fetched), Origin::of_address(&pushed));
        let is_turned = [&origin, &push].iter().any(|way| {
            let set = if is_short && set.kept().is_some() {
                origin.transport()
            } else {
                set.transport()
            };
            way.transport() != set
        });
        if origin.kept().is_some() || push.kept().is_some() {
            return Self {
                is_turned,
                ..kept(SignInKept::InAddress)
            };
        }
        if origin.host() != push.host() {
            return Self {
                is_turned,
                ..kept(SignInKept::OtherPushAddress)
            };
        }
        if let Origin::Web { url: as_set, .. } = &mut origin {
            *as_set = url.to_string();
        }
        Self {
            origin,
            pushes_over: push.transport(),
            is_turned,
        }
    }

    /// Whether both ways go over `transport`.
    pub(crate) fn is_over(&self, transport: Transport) -> bool {
        [self.origin.transport(), self.pushes_over] == [Some(transport); 2]
    }

    /// Whether either way does.
    pub(crate) fn has_a_way_over(&self, transport: Transport) -> bool {
        [self.origin.transport(), self.pushes_over].contains(&Some(transport))
    }
}

impl Origin {
    pub(crate) fn of_address(url: &str) -> Self {
        let shown = without_sign_in(url);
        let Some(address) = shown.address else {
            return Self::Kept(SignInKept::InAddress);
        };
        let scheme = address.split_once("://").map(|(scheme, rest)| {
            let host = rest.split('/').next().unwrap_or_default();
            (scheme, rest, host)
        });
        match scheme {
            // A user name before the host of an SSH address is no secret, a password there is.
            Some(("ssh", _, host)) => match url.split_once("://") {
                Some((_, rest)) if has_password(rest) => Self::Kept(SignInKept::InAddress),
                _ => Self::ssh(host),
            },
            Some((scheme @ ("https" | "http"), rest, host)) => {
                if shown.hides_sign_in {
                    return Self::Kept(SignInKept::InAddress);
                }
                Self::Web {
                    url: url.to_string(),
                    is_encrypted: scheme == "https",
                    host: host.to_ascii_lowercase(),
                    ssh: ssh_form(rest),
                }
            }
            None if is_scp(&address) => Self::ssh(address.split(':').next().unwrap_or_default()),
            Some(_) | None => Self::NoSignIn,
        }
    }

    fn ssh(host: &str) -> Self {
        let host = host.strip_prefix("git@").unwrap_or(host);
        let host = host.split(':').next().unwrap_or(host).to_ascii_lowercase();
        Self::Ssh { host }
    }

    pub(crate) fn kept(&self) -> Option<SignInKept> {
        match self {
            Self::Kept(why) => Some(*why),
            _ => None,
        }
    }

    pub(crate) fn host(&self) -> Option<&str> {
        match self {
            Self::Ssh { host } | Self::Web { host, .. } => Some(host),
            _ => None,
        }
    }

    fn transport(&self) -> Option<Transport> {
        match self {
            Self::Absent | Self::Kept(_) => None,
            Self::Ssh { .. } => Some(Transport::Ssh),
            Self::Web { is_encrypted, .. } => Some(if *is_encrypted {
                Transport::Https
            } else {
                Transport::Http
            }),
            Self::NoSignIn => Some(Transport::Other),
        }
    }
}

fn has_password(rest: &str) -> bool {
    let authority = rest.split('/').next().unwrap_or_default();
    let user = authority.rsplit_once('@').map(|(user, _)| user);
    user.is_some_and(|user| user.contains(':'))
}

/// `<host>:<path>`, which a folder of this computer is not.
fn is_scp(address: &str) -> bool {
    let bytes = address.as_bytes();
    let is_on_drive = matches!(bytes, [drive, b':', ..] if drive.is_ascii_alphabetic());
    let starts_as_path = address.starts_with(['/', '.', '~']);
    !is_on_drive && !starts_as_path && address.contains(':')
}

/// `<host>/<owner>/<repository>` as the SSH address of one of [`KNOWN`].
fn ssh_form(rest: &str) -> Option<String> {
    let (host, path) = rest.trim_end_matches('/').split_once('/')?;
    let host = host.to_ascii_lowercase();
    (KNOWN.contains(&host.as_str()) && path.contains('/')).then(|| format!("git@{host}:{path}"))
}

/// An SSH address as the person typed it for a host Atlas does not know.
pub(crate) fn typed_ssh_address(text: &str) -> Option<String> {
    let text = text.trim();
    let is_plain = !text.starts_with('-') && !text.contains(char::is_whitespace);
    let is_ssh = matches!(Origin::of_address(text), Origin::Ssh { ref host } if super::account::is_host(host));
    (is_plain && is_ssh).then(|| text.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn https(url: &str, host: &str, ssh: Option<&str>) -> Origin {
        Origin::Web {
            url: url.into(),
            is_encrypted: true,
            host: host.into(),
            ssh: ssh.map(str::to_string),
        }
    }

    #[test]
    fn an_address_tells_how_it_signs_in() {
        let kept = || Origin::Kept(SignInKept::InAddress);
        let ssh = |host: &str| Origin::Ssh { host: host.into() };
        for (url, is) in [
            (
                "https://github.com/acme/app.git",
                https(
                    "https://github.com/acme/app.git",
                    "github.com",
                    Some("git@github.com:acme/app.git"),
                ),
            ),
            (
                "https://gitlab.com/acme/team/app/",
                https(
                    "https://gitlab.com/acme/team/app/",
                    "gitlab.com",
                    Some("git@gitlab.com:acme/team/app"),
                ),
            ),
            (
                "https://git.acme.example:8443/app.git",
                https(
                    "https://git.acme.example:8443/app.git",
                    "git.acme.example:8443",
                    None,
                ),
            ),
            ("https://kim:token@github.com/acme/app.git", kept()),
            ("https://token@github.com/acme/app.git", kept()),
            ("https:/kim:token@github.com/acme/app.git", kept()),
            ("ssh://kim:token@github.com/acme/app.git", kept()),
            ("git@github.com:acme/app.git", ssh("github.com")),
            ("git@github-work:acme/app.git", ssh("github-work")),
            ("kim@host.example:app.git", ssh("host.example")),
            ("ssh://git@host.example:22/app.git", ssh("host.example")),
            ("git://host.example/app.git", Origin::NoSignIn),
            ("../app.git", Origin::NoSignIn),
            ("/srv/app.git", Origin::NoSignIn),
            (r"C:\srv\app.git", Origin::NoSignIn),
            ("file:///srv/app.git", Origin::NoSignIn),
        ] {
            assert_eq!(Origin::of_address(url), is, "{url}");
        }
    }

    #[test]
    fn only_an_ssh_address_is_taken_where_one_was_asked_for() {
        for typed in [
            "git@host.example:app.git",
            " ssh://git@host.example/app.git ",
        ] {
            assert_eq!(typed_ssh_address(typed).as_deref(), Some(typed.trim()));
        }
        for typed in [
            "",
            "https://host.example/app.git",
            "../app.git",
            "-oProxyCommand=touch@host:app",
            "git@127.0.0.1,github.com:app.git",
            "ssh://kim:secret@host.example/app.git",
            "git@host.example:a b",
        ] {
            assert_eq!(typed_ssh_address(typed), None, "{typed}");
        }
    }
}
