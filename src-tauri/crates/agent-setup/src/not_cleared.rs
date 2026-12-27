//! Why a press of Remove or Reconnect did not finish.

use crate::isolation::NotRemoved;

/// Why the press did not finish. The page matches `code`.
#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(
    tag = "code",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Why {
    Unsupported,
    /// This agent's program, or Node.js is being installed. Nothing was touched.
    Installing {
        runtime_id: String,
    },
    /// A conversation works, starts or waits for the person in `folder`. Nothing was touched.
    Busy {
        folder: String,
    },
    /// A conversation that should have ended did not, so nothing was deleted.
    ChatStillRunning {
        detail: String,
    },
    /// The sign-in is, or may be, still stored, and so is everything deleted after it.
    SignInKept {
        by: KeptBy,
        detail: String,
    },
    /// The sign-in is gone; what `detail` names is not.
    LeftBehind {
        detail: String,
    },
    Failed {
        detail: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum KeptBy {
    #[cfg(target_os = "macos")]
    Keychain,
    /// The sign-in's own file.
    File,
}

impl From<NotRemoved> for Why {
    fn from(kept: NotRemoved) -> Self {
        let detail = kept.to_string();
        match kept {
            #[cfg(target_os = "macos")]
            NotRemoved::KeychainUnanswered | NotRemoved::KeychainRefused => Self::SignInKept {
                by: KeptBy::Keychain,
                detail,
            },
            NotRemoved::SignIn(_) => Self::SignInKept {
                by: KeptBy::File,
                detail,
            },
            NotRemoved::Leftover(_) => Self::LeftBehind { detail },
        }
    }
}
