//! What the WebView and the open folder say to each other, written once here; the TypeScript
//! copy in `src/shared/lib/open-vault/open-vault-protocol.ts` is generated from these types
//! (`bindings_tests.rs`).

use serde::{Deserialize, Serialize};
#[cfg(test)]
use ts_rs::TS;

/// One open of one folder in one window, at one state of that folder. Every message carries it,
/// and the WebView drops a message of an open that is not its own.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct OpenVaultIdentity {
    pub open_id: u32,
    /// Goes up by one for each state of the folder Rust holds.
    pub revision: u32,
}

/// What a search request carries and its reply repeats: the open and revision it was asked on,
/// and its number, which a newer request of the same kind outdates. A layout request carries its
/// own input and is numbered per window instead (`layout.rs`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct RequestStamp {
    pub open_id: u32,
    pub revision: u32,
    pub request: u32,
}

/// The requests a newer one of the same kind cancels. A request of one kind never cancels
/// another kind, so typing never restarts the layout, and the INDEX filter and the documents tree
/// filter, which can be on screen together, never cancel each other. Each view of the map is a
/// kind, so one view's layout never stops another's. Layouts carry their own input and are
/// numbered per window; the others per open.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "kebab-case")]
pub(crate) enum RequestKind {
    Layout,
    HexLayout,
    NeuralLayout,
    BranchLayout,
    Search,
    IndexFilter,
    DocumentsFilter,
    SimilarTitle,
    Projects,
    /// The documents palette ranked by names, summary, slug and tags.
    Documents,
    /// The documents palette ranked with the text of the documents the folder's index found.
    DocumentBodies,
    /// The question desk reading the pages and sources it searches, beside search by meaning.
    DeskRead,
    /// The question desk's list for a question.
    Desk,
}

impl RequestKind {
    #[cfg(test)]
    pub(crate) const ALL: [RequestKind; 13] = [
        RequestKind::Layout,
        RequestKind::HexLayout,
        RequestKind::NeuralLayout,
        RequestKind::BranchLayout,
        RequestKind::Search,
        RequestKind::IndexFilter,
        RequestKind::DocumentsFilter,
        RequestKind::SimilarTitle,
        RequestKind::Projects,
        RequestKind::Documents,
        RequestKind::DocumentBodies,
        RequestKind::DeskRead,
        RequestKind::Desk,
    ];
}

/// Every way an open-folder command fails. A command rejects with the code alone, which the
/// screen localizes (`coded_error.rs`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "kebab-case")]
pub(crate) enum OpenVaultError {
    /// A snapshot body does not follow the format `name_match::wire` reads. The app reads none since
    /// it holds the folder itself; the programs that stand in for it in tests still give it.
    #[cfg_attr(
        not(test),
        expect(
            dead_code,
            reason = "kept in the page's codes while the test programs read snapshot bodies"
        )
    )]
    SnapshotMalformed,
    /// The message names an open this window has since replaced or never had.
    StaleOpen,
    /// The request was asked on a revision the open folder has moved past.
    StaleRevision,
    /// A newer request of the same kind, a new open or a closed window outdated this one; or a
    /// layout outlived its deadline.
    Cancelled,
    /// The layout request bytes do not follow the format `map_layout::wire` reads, or exceed the
    /// size a layout request may have.
    LayoutMalformed,
    LayoutFailed,
    SearchFailed,
    /// A query or title is over its size limit.
    SearchMalformed,
    ReadFailed,
    /// The folder is not one the person gave Atlas.
    VaultRootNotGranted,
}

impl OpenVaultError {
    #[cfg(test)]
    pub(crate) const ALL: [OpenVaultError; 10] = [
        OpenVaultError::SnapshotMalformed,
        OpenVaultError::StaleOpen,
        OpenVaultError::StaleRevision,
        OpenVaultError::Cancelled,
        OpenVaultError::LayoutMalformed,
        OpenVaultError::LayoutFailed,
        OpenVaultError::SearchFailed,
        OpenVaultError::SearchMalformed,
        OpenVaultError::ReadFailed,
        OpenVaultError::VaultRootNotGranted,
    ];

    pub(crate) fn code(self) -> &'static str {
        match self {
            OpenVaultError::SnapshotMalformed => "snapshot-malformed",
            OpenVaultError::StaleOpen => "stale-open",
            OpenVaultError::StaleRevision => "stale-revision",
            OpenVaultError::Cancelled => "cancelled",
            OpenVaultError::LayoutMalformed => "layout-malformed",
            OpenVaultError::LayoutFailed => "layout-failed",
            OpenVaultError::SearchFailed => "search-failed",
            OpenVaultError::SearchMalformed => "search-malformed",
            OpenVaultError::ReadFailed => "read-failed",
            OpenVaultError::VaultRootNotGranted => "vault-root-not-granted",
        }
    }
}

impl From<OpenVaultError> for String {
    fn from(error: OpenVaultError) -> Self {
        error.code().to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::OpenVaultError;

    /// The screen reads the rejection text and the generated union names the same codes.
    #[test]
    fn every_error_code_is_its_serialized_name() {
        for error in OpenVaultError::ALL {
            assert_eq!(
                serde_json::to_value(error).unwrap(),
                serde_json::Value::String(error.code().to_string())
            );
        }
    }
}
