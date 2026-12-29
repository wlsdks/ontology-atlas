//! Which host `origin` names. A user name or a password in its address is dropped before anything else
//! reads it.

use super::shown::GithubOrigin;
use super::shown_text::shown_text;
use crate::briefing::prs::github_repository;

const LONGEST_HOST: usize = 253;

/// GitHub answers SSH on port 443 under the second name.
const GITHUB_HOSTS: [&str; 3] = ["github.com", "ssh.github.com", "www.github.com"];

pub(super) fn origin_at(address: &str) -> GithubOrigin {
    let Some(named) = Named::read(address.trim()) else {
        return GithubOrigin::None;
    };
    let host = named.host.to_ascii_lowercase();
    if GITHUB_HOSTS.contains(&host.as_str()) {
        let path = named.path.trim_start_matches('/');
        if let Some(repository) = github_repository(&format!("https://github.com/{path}")) {
            return GithubOrigin::Github { repository };
        }
        return GithubOrigin::Unclear { host };
    }
    let host = shown_text(named.host, LONGEST_HOST);
    if named.is_ssh && !host.contains('.') {
        GithubOrigin::Unclear { host }
    } else {
        GithubOrigin::Other { host }
    }
}

struct Named<'a> {
    host: &'a str,
    path: &'a str,
    is_ssh: bool,
}

impl<'a> Named<'a> {
    /// `None` for a folder.
    fn read(address: &'a str) -> Option<Self> {
        if let Some((scheme, rest)) = address.split_once("://") {
            let (place, path) = rest.split_once('/').unwrap_or((rest, ""));
            let host = without_port(without_user(place));
            return (scheme != "file" && !host.is_empty()).then_some(Self {
                host,
                path,
                is_ssh: scheme.contains("ssh"),
            });
        }
        // As Git reads it: a colon before the first slash parts a host from a path.
        let (place, path) = address.split_once(':')?;
        let host = without_user(place);
        let is_drive = host.len() == 1;
        (!place.contains(['/', '\\']) && !is_drive && !host.is_empty()).then_some(Self {
            host,
            path,
            is_ssh: true,
        })
    }
}

fn without_user(place: &str) -> &str {
    place.rsplit_once('@').map_or(place, |(_, host)| host)
}

fn without_port(host: &str) -> &str {
    host.rsplit_once(':')
        .filter(|(_, port)| port.bytes().all(|digit| digit.is_ascii_digit()))
        .map_or(host, |(host, _)| host)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn origin_on_github_is_read_from_every_address_git_takes_for_it() {
        for address in [
            "https://github.com/owner/name.git",
            "https://github.com/owner/name",
            "https://someone:ghp_secret@github.com/owner/name.git",
            "git@github.com:owner/name.git",
            "ssh://git@github.com/owner/name.git",
            "ssh://git@ssh.github.com:443/owner/name.git",
            "https://GitHub.com/owner/name/",
        ] {
            let repository = "owner/name".into();
            assert_eq!(
                origin_at(address),
                GithubOrigin::Github { repository },
                "{address}"
            );
        }
    }

    #[test]
    fn origin_elsewhere_says_its_host_and_never_who_signs_in_there() {
        let other = |host: &str| GithubOrigin::Other { host: host.into() };
        let unclear = |host: &str| GithubOrigin::Unclear { host: host.into() };
        for (address, told) in [
            ("git@github-work:owner/name", unclear("github-work")),
            ("ssh://me@github-work/owner/name", unclear("github-work")),
            ("https://gitlab.com/owner/name.git", other("gitlab.com")),
            ("https://me:secret@gitlab.com:8443/a/b", other("gitlab.com")),
            ("http://localhost:3000/a/b.git", other("localhost")),
            (
                "https://github.com.evil.test/a/b",
                other("github.com.evil.test"),
            ),
            ("https://github.com@evil.test/a/b", other("evil.test")),
            ("https://github.com/owner", unclear("github.com")),
            ("/srv/git/name.git", GithubOrigin::None),
            ("../name", GithubOrigin::None),
            ("C:\\git\\name", GithubOrigin::None),
            ("file:///srv/git/name.git", GithubOrigin::None),
        ] {
            assert_eq!(origin_at(address), told, "{address}");
        }
    }
}
