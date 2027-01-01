//! Where a repository sends to, as a person may see it.

use std::path::Path;

use crate::runner::run_git;

/// The address of `origin` without what signs in with it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShownAddress {
    pub address: String,
    /// It holds a user name, a token or a password, left out of `address`.
    pub hides_sign_in: bool,
}

/// The one address that `git remote set-url origin` would change; `None` where there is none, or where
/// `origin` has several or pushes to another one.
pub fn origin_address(repo_root: &Path) -> Result<Option<ShownAddress>, String> {
    // As it stands in the settings: `git remote get-url` answers with `insteadOf` applied.
    let ask = [
        "config",
        "--local",
        "--null",
        "--get-regexp",
        r"^remote\.origin\.(url|pushurl)$",
    ];
    let found = run_git(repo_root, &ask)?;
    let mut lines = found.stdout.split('\0').filter(|line| !line.is_empty());
    let only = match (lines.next(), lines.next()) {
        (Some(only), None) => only.strip_prefix("remote.origin.url\n"),
        _ => None,
    };
    Ok(only.map(without_sign_in))
}

/// `git@` of an address over SSH is nobody's name, and the address is none without it.
pub fn without_sign_in(url: &str) -> ShownAddress {
    let as_it_is = || ShownAddress {
        address: url.to_string(),
        hides_sign_in: false,
    };
    let (scheme, rest) = match url.split_once("://") {
        Some((scheme, rest)) => (format!("{scheme}://"), rest),
        // `<user>@<host>:<path>`, and not a folder of this computer.
        None => match url.split_once('@') {
            Some((user, _)) if !user.contains(['/', '\\']) => (String::new(), url),
            _ => return as_it_is(),
        },
    };
    if scheme == "file://" {
        return as_it_is();
    }
    let is_ssh = scheme.is_empty() || scheme == "ssh://";
    // An unescaped `/` in a password ends the host for Git, so all before the last `@` goes.
    let (user, place) = rest
        .rsplit_once('@')
        .map_or((None, rest), |(user, place)| (Some(user), place));
    let place_alone = if is_ssh {
        place
    } else {
        place.split(['?', '#']).next().unwrap_or(place)
    };
    let hides_sign_in =
        user.is_some_and(|user| !(is_ssh && user == "git")) || place_alone.len() < place.len();
    if !hides_sign_in {
        return as_it_is();
    }
    ShownAddress {
        address: format!("{scheme}{place_alone}"),
        hides_sign_in,
    }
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
                "https://madeup@host.example/shop.git",
                "https://host.example/shop.git",
            ),
            (
                "https://dana:made/up@host.example/shop.git",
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
            assert_eq!((told.address.as_str(), told.hides_sign_in), (shown, true));
        }
        for url in [
            "https://host.example/shop.git",
            "git@host.example:me/shop.git",
            "ssh://git@host.example/shop.git",
            "/Users/dana/shop@home.git",
            "file:///Users/dana/shop@home.git",
            r"C:\backup\shop.git",
        ] {
            let told = without_sign_in(url);
            assert_eq!((told.address.as_str(), told.hides_sign_in), (url, false));
        }
    }
}
