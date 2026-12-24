use serde::Serialize;

use crate::vault::grants::SourceRefusal;

/// Why nothing was read of a repository.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "kebab-case")]
pub(crate) enum Unread {
    Ungranted,
    /// A newer Atlas wrote the grants, so choosing the folder holds until Atlas quits.
    UngrantedNewer,
    Unreadable,
    NotRepository,
    /// Git refused a folder that holds a `.git`.
    GitRefused,
    GitMissing,
}

impl Unread {
    #[cfg(any(not(windows), test))]
    pub(super) fn code(self) -> &'static str {
        match self {
            Self::Ungranted => "ungranted",
            Self::UngrantedNewer => "ungranted-newer",
            Self::Unreadable => "unreadable",
            Self::NotRepository => "not-repository",
            Self::GitRefused => "git-refused",
            Self::GitMissing => "git-missing",
        }
    }
}

impl From<SourceRefusal> for Unread {
    fn from(refusal: SourceRefusal) -> Self {
        match refusal {
            SourceRefusal::Ungranted => Self::Ungranted,
            SourceRefusal::UngrantedNewer => Self::UngrantedNewer,
            SourceRefusal::Unreadable => Self::Unreadable,
        }
    }
}
