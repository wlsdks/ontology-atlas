//! Where a repository sends to, as a person may see it.

use std::path::Path;

use crate::runner::run_git;

/// The address of `origin` without what signs in with it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShownAddress {
    /// `None` where it cannot be told for certain which part signs in: there is an address, and its
    /// text is shown to nobody.
    pub address: Option<String>,
    /// It holds a user name, a token or a password, left out of `address`, or may hold one.
    pub hides_sign_in: bool,
}

impl ShownAddress {
    fn whole(url: &str) -> Self {
        Self {
            address: Some(url.to_string()),
            hides_sign_in: false,
        }
    }

    const fn unread() -> Self {
        Self {
            address: None,
            hides_sign_in: true,
        }
    }
}

/// The one address that `git remote set-url origin` would change; `None` where there is none, or where
/// `origin` has several, pushes to another one, or has one in settings that the press does not write.
pub fn origin_address(repo_root: &Path) -> Result<Option<ShownAddress>, String> {
    // As it stands in the settings: `git remote get-url` answers with `insteadOf` applied.
    let ask = [
        "config",
        "--show-scope",
        "--null",
        "--get-regexp",
        r"^remote\.origin\.(url|pushurl)$",
    ];
    let found = run_git(repo_root, &ask)?;
    let mut fields = found.stdout.split('\0').filter(|field| !field.is_empty());
    let only = match (fields.next(), fields.next(), fields.next()) {
        (Some("local"), Some(only), None) => only.strip_prefix("remote.origin.url\n"),
        _ => None,
    };
    Ok(only.map(without_sign_in))
}

/// Only an address read whole is shown, for one with a typing mistake may hold a password where no
/// address has one. `git@` of an address over SSH is nobody's name, and the address is none without it.
pub fn without_sign_in(url: &str) -> ShownAddress {
    if is_path(url) {
        return ShownAddress::whole(url);
    }
    let shown = match url.split_once("://") {
        Some((scheme, rest)) => of_a_url(&scheme.to_ascii_lowercase(), rest),
        None => of_an_ssh_place(url),
    };
    match shown {
        Some(address) if address == url => ShownAddress::whole(url),
        Some(address) => ShownAddress {
            address: Some(address),
            hides_sign_in: true,
        },
        None => ShownAddress::unread(),
    }
}

/// A folder of this computer.
fn is_path(url: &str) -> bool {
    let bytes = url.as_bytes();
    let is_on_drive =
        matches!(bytes, [drive, b':', b'\\' | b'/', ..] if drive.is_ascii_alphabetic());
    if is_on_drive {
        return true;
    }
    let path = url.strip_prefix("file://").unwrap_or(url);
    let starts_as_one = (path.starts_with('/') && !path.starts_with("//"))
        || ["./", "../", "~/"].iter().any(|it| url.starts_with(it));
    // `/name:password@host/…` is an address that lost its beginning.
    let may_sign_in = path
        .split_once(':')
        .is_some_and(|(_, after)| has_at_sign(after));
    starts_as_one && !may_sign_in
}

/// `<user>@<host>:<port>/<path>` after the scheme.
fn of_a_url(scheme: &str, rest: &str) -> Option<String> {
    let is_ssh = scheme == "ssh";
    if !(is_ssh || ["https", "http", "git"].contains(&scheme)) {
        return None;
    }
    let (authority, after) = rest.split_at(rest.find(['/', '?', '#']).unwrap_or(rest.len()));
    let (user, place) = match authority.rsplit_once('@') {
        Some((user, place)) => (Some(user), place),
        None => (None, authority),
    };
    // A password with an unescaped `/` ends the host early, and the rest of it stands in the path.
    if !is_host_and_port(place) || has_at_sign(after) {
        return None;
    }
    let after = after.split(['?', '#']).next().unwrap_or(after);
    let user = if is_ssh && user == Some("git") {
        "git@"
    } else {
        ""
    };
    Some(format!("{scheme}://{user}{place}{after}"))
}

/// `<user>@<host>:<path>`, as `ssh` takes it.
fn of_an_ssh_place(url: &str) -> Option<String> {
    let (place, path) = url.split_once(':')?;
    let (user, host) = match place.rsplit_once('@') {
        Some((user, host)) => (Some(user), host),
        None => (None, place),
    };
    // `https:/…` lost a slash, and `a:b` without an `@` may be a name and a password alike.
    let is_whole = user.is_some_and(|user| !user.contains(['/', '\\', '@']))
        && is_host(host)
        && !path.contains(['?', '#'])
        && !has_at_sign(path);
    let user = if user == Some("git") { "git@" } else { "" };
    is_whole.then(|| format!("{user}{host}:{path}"))
}

fn is_host_and_port(place: &str) -> bool {
    if place.starts_with('[') {
        let inside = |it: char| it.is_ascii_hexdigit() || ":.[]".contains(it);
        return place.chars().all(inside);
    }
    match place.split_once(':') {
        Some((host, port)) => is_host(host) && port.bytes().all(|it| it.is_ascii_digit()),
        None => is_host(place),
    }
}

fn is_host(host: &str) -> bool {
    let is_part = |it: char| it.is_alphanumeric() || "-._".contains(it);
    !host.is_empty() && host.chars().all(is_part)
}

/// An `@`, also one written in code, and that code written in code again.
fn has_at_sign(text: &str) -> bool {
    text.contains('@') || text.replace("%25", "%").contains("%40")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_is_shown_without_the_name_and_the_token_in_it() {
        for (url, shown) in [
            (
                "https://dana:madeup@host.example/shop.git",
                "https://host.example/shop.git",
            ),
            (
                "https://madeup@host.example:8443/shop.git",
                "https://host.example:8443/shop.git",
            ),
            (
                "https://dana%40work:madeup@host.example/shop.git",
                "https://host.example/shop.git",
            ),
            (
                "https://host.example/shop.git?token=madeup",
                "https://host.example/shop.git",
            ),
            (
                "ssh://dana@host.example/shop.git",
                "ssh://host.example/shop.git",
            ),
            ("dana@host.example:shop.git", "host.example:shop.git"),
        ] {
            let told = without_sign_in(url);
            assert_eq!(
                (told.address.as_deref(), told.hides_sign_in),
                (Some(shown), true)
            );
        }
        for url in [
            "https://host.example/shop.git",
            "git@host.example:me/shop.git",
            "ssh://git@host.example:22/shop.git",
            "/Users/dana/shop@home.git",
            "../shop.git",
            "file:///Users/dana/shop@home.git",
            r"C:\backup\shop.git",
        ] {
            assert_eq!(without_sign_in(url), ShownAddress::whole(url));
        }
    }

    #[test]
    fn an_address_that_cannot_be_read_whole_is_shown_to_nobody() {
        for url in [
            "https:/dana:madeup@host.example/shop.git",
            "https//dana:madeup@host.example/shop.git",
            "https:dana:madeup@host.example/shop.git",
            "//dana:madeup@host.example/shop.git",
            "/dana:madeup@host.example/shop.git",
            "dana:madeup@host.example/shop.git",
            "https://dana:made/up@host.example/shop.git",
            "https://dana:12/up@host.example/shop.git",
            "https://dana:12?up@host.example/shop.git",
            "https://dana:12/up%40host.example/shop.git",
            "https://dana:12/up%2540host.example/shop.git",
            "https://host.example/@team/shop.git",
            "https://dana:madeup host.example/shop.git",
            "file://dana:madeup@host.example/shop.git",
            "odd::https://dana:madeup@host.example/shop.git",
            "madeup",
        ] {
            assert_eq!(without_sign_in(url), ShownAddress::unread(), "{url}");
        }
    }
}
