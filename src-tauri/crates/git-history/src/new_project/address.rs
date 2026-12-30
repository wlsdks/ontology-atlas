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
        if whole
            .chars()
            .any(|sign| sign.is_whitespace() || sign.is_control())
        {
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
        let host = place.rsplit_once('@').map_or(place, |(_, host)| host);
        let host = if scheme.is_some() {
            without_port(host)
        } else {
            host
        };
        // One letter is a Windows drive.
        let is_host = host.chars().count() > 1
            && host
                .chars()
                .all(|sign| sign.is_alphanumeric() || "-._[]:".contains(sign));
        // `ssh` reads a host or a person that begins with a dash as an option.
        if !is_host || host.starts_with('-') || place.starts_with('-') {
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

fn starts_with(text: &str, scheme: &str) -> bool {
    let start = text.get(..scheme.len());
    start.is_some_and(|start| start.eq_ignore_ascii_case(scheme))
}

fn without_port(host: &str) -> &str {
    let is_port = |port: &str| port.chars().all(|sign| sign.is_ascii_digit());
    let cut = host.rsplit_once(':').filter(|(_, port)| is_port(port));
    cut.map_or(host, |(host, _)| host)
}
