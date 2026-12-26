//! Why a check gave no answer.

use atlas_contract::{Late, wire};

/// What stood in the way of a check. The page says each in a sentence of its own.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum GrayAreaStop {
    BindingMissing,
    BindingInvalid,
    BindingAmbiguous,
    BindingRecordInvalid,
    BindingRecordNewer,
    BindingUnreadable,
    BindingIdentityChanged,
    BindingChanged,
    /// The connected folder is one no check may read, whoever chose it.
    SourceRejected,
    SourceNotGranted,
    SourceMissing,
    SourceUnavailable,
    #[cfg_attr(
        not(unix),
        expect(dead_code, reason = "a check reads code only on Unix")
    )]
    SourceFilenameUnsupported,
    #[cfg_attr(
        not(unix),
        expect(dead_code, reason = "a check reads code only on Unix")
    )]
    SourceChangedDuringRead,
    /// The person chose another folder than the connected one.
    SourceSelectionMismatch,
    GitUnavailable,
    ScopeLimit,
    ScopeNoCode,
    ScopeInvalid,
    ScopeChanged,
    ChangedDuringRead,
    UnsupportedPlatform,
    VaultLimit,
    VaultLink,
    VaultUnavailable,
    GraphLimit,
    ReaderRefused,
    ReaderTimeout,
    ReaderUnavailable,
    ReaderBoundaryUnavailable,
    /// A folder was refused for a reason the check has no word for; the app log holds it.
    Unexplained,
}

/// Its caller has heard by then that the time is up, so nobody reads which word this is.
impl From<Late> for GrayAreaStop {
    fn from(Late: Late) -> Self {
        Self::ReaderTimeout
    }
}

/// Reads the code `granted-vault` refuses a connected folder or one of its files with.
impl From<String> for GrayAreaStop {
    fn from(code: String) -> Self {
        match code.as_str() {
            "binding_missing" => Self::BindingMissing,
            "binding_invalid" => Self::BindingInvalid,
            "binding_ambiguous" => Self::BindingAmbiguous,
            "binding_record_invalid" => Self::BindingRecordInvalid,
            "binding_record_newer" => Self::BindingRecordNewer,
            "binding_unreadable" => Self::BindingUnreadable,
            "binding_identity_changed" => Self::BindingIdentityChanged,
            "source-root-not-granted" => Self::SourceNotGranted,
            "source_missing" => Self::SourceMissing,
            "source_unavailable" => Self::SourceUnavailable,
            "unsupported_platform" => Self::UnsupportedPlatform,
            _ => {
                log::warn!("a check stopped for a reason it has no word for: {code}");
                Self::Unexplained
            }
        }
    }
}
