//! What a person pastes to clone from. An address goes to Git as an argument, so only the forms that name
//! another computer pass: Git reads others as a folder here, as a program to start or as an option.

pub(crate) const LONGEST_ADDRESS: usize = 2_000;

const SCHEMES: [&str; 3] = ["https://", "http://", "ssh://"];

#[derive(Clone, PartialEq, Eq)]
pub(crate) struct Address {
    /// It may hold a password, so it is never told back or logged.
    whole: String,
    host: String,
    /// The last part of its path, without `.git`.
    name: String,
}

impl Address {
    pub(crate) fn of(typed: &str) -> Option<Self> {
        let whole = typed.trim();
        // Git ends the host at any of these three too, and no address of a repository needs them.
        let is_odd =
            |sign: char| sign.is_whitespace() || sign.is_control() || "?#\\".contains(sign);
        if whole.chars().any(is_odd) {
            return None;
        }
        let scheme = SCHEMES.iter().find(|scheme| starts_with(whole, scheme));
        let (place, path) = match scheme {
            Some(scheme) => whole.get(scheme.len()..)?.split_once('/')?,
            None if whole.contains("://") => return None,
            // `git@github.com:owner/shop`. A colon behind a slash is part of a folder's name here.
            None => whole
                .split_once(':')
                .filter(|(place, path)| !place.contains('/') && !path.starts_with(':'))?,
        };
        // A password may hold a slash or a colon that was not escaped. What stands before it is then no
        // host, and what stands behind it no name.
        if path.contains('@') || place.matches('@').count() > 1 {
            return None;
        }
        let host = place.rsplit_once('@').map_or(place, |(_, host)| host);
        let host = if scheme.is_some() {
            without_port(host)
        } else {
            host
        };
        // `ssh` reads a host or a person that begins with a dash as an option.
        if !is_host(host) || place.starts_with('-') {
            return None;
        }
        let last = path.trim_end_matches('/').rsplit('/').next()?;
        let name = last.strip_suffix(".git").unwrap_or(last);
        (!name.is_empty()).then(|| Self {
            whole: whole.to_string(),
            host: host.to_lowercase(),
            name: name.to_string(),
        })
    }

    /// A repository of this computer, which no typed address names.
    #[cfg(test)]
    pub(super) fn of_folder(folder: &std::path::Path) -> Self {
        Self {
            whole: folder.to_string_lossy().into_owned(),
            host: "here".into(),
            name: "copy".into(),
        }
    }

    pub(crate) fn whole(&self) -> &str {
        &self.whole
    }

    pub(crate) fn host(&self) -> &str {
        &self.host
    }

    pub(crate) fn name(&self) -> &str {
        &self.name
    }
}

/// One letter is a Windows drive. Between brackets stands an address in numbers, which has colons.
fn is_host(host: &str) -> bool {
    let numbers = host
        .strip_prefix('[')
        .and_then(|rest| rest.strip_suffix(']'));
    if let Some(numbers) = numbers {
        let is_of_it = |sign: char| sign.is_ascii_hexdigit() || ":.".contains(sign);
        return numbers.contains(':') && numbers.chars().all(is_of_it);
    }
    let is_of_it = |sign: char| sign.is_alphanumeric() || "-._".contains(sign);
    host.chars().count() > 1 && !host.starts_with('-') && host.chars().all(is_of_it)
}

fn starts_with(text: &str, scheme: &str) -> bool {
    let start = text.get(..scheme.len());
    start.is_some_and(|start| start.eq_ignore_ascii_case(scheme))
}

fn without_port(host: &str) -> &str {
    let is_port = |port: &str| port.chars().all(|sign| sign.is_ascii_digit());
    let cut = host.rsplit_once(':').filter(|(_, port)| is_port(port));
    cut.map_or(host, |(host, _)| host)
}
