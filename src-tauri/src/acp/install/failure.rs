//! Why an install did not finish: one enum the page matches, and the reading of npm's own codes
//! into it. npm words its failures differently from version to version, so only its codes decide,
//! and its text travels along for the page's Details.

use super::child_run::ChildFailure;

/// Whose answer stopped a download.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum Server {
    /// `nodejs.org`, which Atlas asks itself.
    Nodejs,
    /// The person's npm registry, which npm asks.
    Npm,
}

/// The disk a step needs room on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum Disk {
    App,
    NpmCache,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum Program {
    Node,
    Cli,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(
    tag = "code",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum Reason {
    /// Atlas has no Node.js or no pinned package for this computer or agent.
    Unsupported,
    PlanChanged,
    Stopped,
    /// Measured before the first byte.
    NoRoom {
        need: u64,
        free: u64,
        disk: Disk,
    },
    /// The disk filled up while the install wrote.
    DiskFull,
    Offline {
        server: Server,
    },
    Refused {
        server: Server,
        status: u16,
    },
    /// The registry answered, and does not have the pinned version.
    NotFound {
        server: Server,
    },
    TimedOut {
        server: Server,
    },
    Dropped {
        server: Server,
    },
    Certificate {
        server: Server,
    },
    Proxy {
        server: Server,
    },
    NoPermission,
    HashMismatch {
        server: Server,
    },
    /// Installed, and does not answer when it is started.
    DoesNotStart {
        program: Program,
    },
    #[serde(rename = "installFailed")]
    Failed,
}

impl Reason {
    /// What an answer other than success says, whoever asked.
    pub(crate) fn of_status(server: Server, status: u16) -> Self {
        match status {
            404 | 410 => Self::NotFound { server },
            407 => Self::Proxy { server },
            408 | 504 => Self::TimedOut { server },
            _ => Self::Refused { server, status },
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub(crate) struct InstallError {
    #[serde(flatten)]
    pub reason: Reason,
    /// What the program or the system said, for the page's Details; never its sentence.
    pub detail: Option<String>,
}

impl InstallError {
    pub(crate) fn new(reason: Reason, detail: impl Into<String>) -> Self {
        Self {
            reason,
            detail: Some(detail.into()),
        }
    }

    pub(crate) fn failed(detail: impl Into<String>) -> Self {
        Self::new(Reason::Failed, detail)
    }

    /// `path`, a file or folder of Atlas's own, could not be written.
    pub(crate) fn writing(path: &std::path::Path, err: &std::io::Error) -> Self {
        use std::io::ErrorKind::{
            PermissionDenied, QuotaExceeded, ReadOnlyFilesystem, StorageFull,
        };
        let reason = match err.kind() {
            StorageFull | QuotaExceeded => Reason::DiskFull,
            PermissionDenied | ReadOnlyFilesystem => Reason::NoPermission,
            _ => Reason::Failed,
        };
        Self::new(reason, format!("{}: {err}", path.display()))
    }

    /// npm or npx ended without finishing.
    pub(crate) fn npm(failure: ChildFailure) -> Self {
        match failure {
            ChildFailure::Exited(lines) => Self::new(npm_reason(&lines), npm_text(&lines)),
            other => Self::child(other, Server::Npm),
        }
    }

    /// A child that waits on `server` was ended or never ran.
    pub(crate) fn child(failure: ChildFailure, server: Server) -> Self {
        match failure {
            ChildFailure::Stopped => Reason::Stopped.into(),
            ChildFailure::TimedOut => {
                Self::new(Reason::TimedOut { server }, "the time limit passed")
            }
            ChildFailure::NotStarted(err) | ChildFailure::Lost(err) => Self::failed(err),
            ChildFailure::Exited(lines) => Self::failed(npm_text(&lines)),
        }
    }
}

impl From<Reason> for InstallError {
    fn from(reason: Reason) -> Self {
        Self {
            reason,
            detail: None,
        }
    }
}

impl std::fmt::Display for InstallError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match &self.detail {
            Some(detail) => write!(f, "{:?}: {detail}", self.reason),
            None => write!(f, "{:?}", self.reason),
        }
    }
}

/// npm's error lines without its closing note on a log file, else the last line of all.
fn npm_text(lines: &[String]) -> String {
    let errors: Vec<&str> = lines
        .iter()
        .map(|line| line.trim())
        .filter(|line| {
            npm_error(line).is_some_and(|said| !said.contains("complete log of this run"))
        })
        .collect();
    if !errors.is_empty() {
        return errors.join("\n");
    }
    lines
        .iter()
        .rev()
        .map(|line| line.trim())
        .find(|line| !line.is_empty())
        .unwrap_or("exit-without-output")
        .to_string()
}

fn npm_error(line: &str) -> Option<&str> {
    let line = line.trim();
    line.strip_prefix("npm error")
        .or_else(|| line.strip_prefix("npm ERR!"))
}

/// The code npm names, else the first code any of its error lines holds: when a package's own
/// script failed, npm names that script's exit status and quotes the reason below it.
fn npm_reason(lines: &[String]) -> Reason {
    let errors = || lines.iter().filter_map(|line| npm_error(line));
    let named = errors()
        .filter_map(|line| line.trim().strip_prefix("code "))
        .find_map(|code| code_reason(code.trim()));
    let quoted = || {
        errors()
            .flat_map(|line| line.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_')))
            .filter(|word| http_status(word).is_none())
            .find_map(code_reason)
    };
    named.or_else(quoted).unwrap_or(Reason::Failed)
}

fn http_status(code: &str) -> Option<u16> {
    let digits = code.strip_prefix('E').filter(|digits| digits.len() == 3)?;
    digits
        .parse()
        .ok()
        .filter(|status| (400..600).contains(status))
}

fn code_reason(code: &str) -> Option<Reason> {
    let server = Server::Npm;
    if let Some(status) = http_status(code) {
        return Some(Reason::of_status(server, status));
    }
    Some(match code {
        "ENOSPC" | "EDQUOT" => Reason::DiskFull,
        "EACCES" | "EPERM" | "EROFS" => Reason::NoPermission,
        "ENEEDAUTH" => Reason::Refused {
            server,
            status: 401,
        },
        "ETARGET" => Reason::NotFound { server },
        "ENOTFOUND" | "EAI_AGAIN" | "ENETUNREACH" | "ENETDOWN" | "EHOSTUNREACH"
        | "ECONNREFUSED" | "ENOTCACHED" => Reason::Offline { server },
        "ETIMEDOUT" | "ESOCKETTIMEDOUT" | "ERR_SOCKET_TIMEOUT" | "ECONNECTIONTIMEOUT"
        | "EIDLETIMEOUT" | "ERESPONSETIMEOUT" | "ETRANSFERTIMEOUT" => Reason::TimedOut { server },
        "ECONNRESET" | "ECONNABORTED" | "EPIPE" | "ERR_STREAM_PREMATURE_CLOSE" => {
            Reason::Dropped { server }
        }
        "EINVALIDPROXY" | "EINVALIDRESPONSE" => Reason::Proxy { server },
        "EINTEGRITY" => Reason::HashMismatch { server },
        code if is_certificate(code) => Reason::Certificate { server },
        _ => return None,
    })
}

/// Node.js names each way a certificate can fail; all of them hold one of these.
fn is_certificate(code: &str) -> bool {
    code.starts_with("CERT_")
        || code.starts_with("ERR_TLS_CERT_")
        || code.contains("_CERT_")
        || code.ends_with("_CERT")
        || code == "UNABLE_TO_VERIFY_LEAF_SIGNATURE"
}

#[cfg(test)]
mod tests {
    use super::*;

    const NPM: Server = Server::Npm;

    fn reason(lines: &[&str]) -> Reason {
        InstallError::npm(ChildFailure::Exited(
            lines.iter().map(|line| (*line).to_string()).collect(),
        ))
        .reason
    }

    #[test]
    fn each_npm_code_has_its_own_reason() {
        for (code, expected) in [
            ("ENOSPC", Reason::DiskFull),
            ("EACCES", Reason::NoPermission),
            ("EPERM", Reason::NoPermission),
            (
                "E401",
                Reason::Refused {
                    server: NPM,
                    status: 401,
                },
            ),
            (
                "E403",
                Reason::Refused {
                    server: NPM,
                    status: 403,
                },
            ),
            (
                "E503",
                Reason::Refused {
                    server: NPM,
                    status: 503,
                },
            ),
            ("E404", Reason::NotFound { server: NPM }),
            ("ETARGET", Reason::NotFound { server: NPM }),
            ("E407", Reason::Proxy { server: NPM }),
            ("ENOTFOUND", Reason::Offline { server: NPM }),
            ("ETIMEDOUT", Reason::TimedOut { server: NPM }),
            ("ECONNRESET", Reason::Dropped { server: NPM }),
            (
                "SELF_SIGNED_CERT_IN_CHAIN",
                Reason::Certificate { server: NPM },
            ),
            (
                "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
                Reason::Certificate { server: NPM },
            ),
            ("CERT_HAS_EXPIRED", Reason::Certificate { server: NPM }),
            ("EINTEGRITY", Reason::HashMismatch { server: NPM }),
            ("EBADPLATFORM", Reason::Failed),
        ] {
            assert_eq!(reason(&[&format!("npm error code {code}")]), expected);
            assert_eq!(reason(&[&format!("npm ERR! code {code}")]), expected);
        }
    }

    /// npm suggests a proxy after every network failure, and prints addresses and hashes: only a
    /// code decides, and a warning is not the failure.
    #[test]
    fn only_a_code_decides_and_the_text_stays_for_details() {
        let lines = [
            "npm warn deprecated something ENOTFOUND",
            "npm error code ECONNRESET",
            "npm error network aborted",
            "npm error network If you are behind a proxy, please make sure that the",
        ];
        assert_eq!(reason(&lines), Reason::Dropped { server: NPM });
        let script = [
            "npm error code 1",
            "npm error path /app/x",
            "npm error Error: ENOSPC: no space left on device, write",
        ];
        assert_eq!(reason(&script), Reason::DiskFull);
        assert_eq!(
            reason(&["npm error code 1", "npm error exit E404"]),
            Reason::Failed
        );
        let lines: Vec<String> = script.iter().map(|line| (*line).to_string()).collect();
        assert_eq!(npm_text(&lines), script.join("\n"));
    }

    #[test]
    fn details_hold_what_npm_said_and_not_where_it_logged_it() {
        let text = |lines: &[&str]| {
            let lines: Vec<String> = lines.iter().map(|line| (*line).to_string()).collect();
            npm_text(&lines)
        };
        assert_eq!(
            text(&[
                "npm warn deprecated something",
                "npm error code EACCES",
                "npm error path /Users/me/.npm",
                "npm error A complete log of this run can be found in: /Users/me/.npm/_logs/x.log",
            ]),
            "npm error code EACCES\nnpm error path /Users/me/.npm"
        );
        assert_eq!(text(&["  killed  "]), "killed");
        assert_eq!(text(&[]), "exit-without-output");
    }

    /// The shape `agent-setup.ts` reads.
    #[test]
    fn the_page_matches_a_code_and_its_values() {
        let refused = InstallError::new(
            Reason::Refused {
                server: Server::Nodejs,
                status: 403,
            },
            "HTTP 403",
        );
        assert_eq!(
            serde_json::to_value(refused).unwrap(),
            serde_json::json!({ "code": "refused", "server": "nodejs", "status": 403, "detail": "HTTP 403" })
        );
        let no_room = InstallError::from(Reason::NoRoom {
            need: 2,
            free: 1,
            disk: Disk::NpmCache,
        });
        assert_eq!(
            serde_json::to_value(no_room).unwrap(),
            serde_json::json!({ "code": "noRoom", "need": 2, "free": 1, "disk": "npm-cache", "detail": null })
        );
    }

    #[test]
    fn a_full_disk_is_told_from_a_folder_atlas_may_not_write() {
        let of = |kind: std::io::ErrorKind| {
            InstallError::writing(std::path::Path::new("/app"), &kind.into()).reason
        };
        assert_eq!(of(std::io::ErrorKind::StorageFull), Reason::DiskFull);
        assert_eq!(
            of(std::io::ErrorKind::PermissionDenied),
            Reason::NoPermission
        );
        assert_eq!(of(std::io::ErrorKind::BrokenPipe), Reason::Failed);
    }
}
