//! The open folder's names as the WebView sends them, one snapshot per revision. The format and
//! its reader live in `name_match::wire`, so the app and every program that stands in for it
//! read the same bytes (writer: `src/shared/lib/open-vault/encode-snapshot.ts`).

pub(crate) use name_match::wire::{GraphSnapshot, NodeKind, SnapshotMessage};
#[cfg(test)]
pub(crate) use name_match::wire::{SNAPSHOT_BYTES_MAX, SNAPSHOT_FORMAT_VERSION};

use super::protocol::OpenVaultError;

/// Reads a snapshot body in one pass, O(bytes), refusing a body over `SNAPSHOT_BYTES_MAX` before
/// reading it and never reserving memory for a count the body does not carry.
pub(crate) fn decode_snapshot(body: &[u8]) -> Result<SnapshotMessage, OpenVaultError> {
    name_match::wire::decode_snapshot(body).map_err(|_| OpenVaultError::SnapshotMalformed)
}

#[cfg(test)]
mod tests {
    use super::{
        decode_snapshot, GraphSnapshot, NodeKind, SNAPSHOT_BYTES_MAX, SNAPSHOT_FORMAT_VERSION,
    };
    use crate::open_vault::protocol::OpenVaultError;

    /// The one fixture both sides read: the TypeScript writer must produce `bytesHex` from
    /// `snapshot`, and this reader must turn `bytesHex` back into `snapshot`.
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Fixture {
        open_id: u32,
        snapshot: GraphSnapshot,
        bytes_hex: String,
    }

    fn fixture() -> Fixture {
        serde_json::from_str(include_str!(
            "../../../src/shared/lib/open-vault/snapshot-fixture.json"
        ))
        .unwrap()
    }

    fn bytes(hex: &str) -> Vec<u8> {
        (0..hex.len())
            .step_by(2)
            .map(|at| u8::from_str_radix(&hex[at..at + 2], 16).unwrap())
            .collect()
    }

    #[test]
    fn reads_the_bytes_the_webview_writes() {
        let fixture = fixture();
        let message = decode_snapshot(&bytes(&fixture.bytes_hex)).unwrap();
        assert_eq!(message.open_id, fixture.open_id);
        assert_eq!(message.snapshot, fixture.snapshot);
        assert!(message.snapshot.node_count() > 1);
        assert!(message.snapshot.node_kinds.contains(&NodeKind::Unknown));
        assert!(message.snapshot.document_count() > 1);
    }

    #[test]
    fn refuses_every_cut_short_body_as_snapshot_malformed() {
        let body = bytes(&fixture().bytes_hex);
        for length in 0..body.len() {
            assert_eq!(
                decode_snapshot(&body[..length]).err(),
                Some(OpenVaultError::SnapshotMalformed),
                "a body cut at {length} bytes was read"
            );
        }
    }

    /// A forged document count of `u32::MAX` behind an empty folder: refused, nothing reserved.
    #[test]
    fn a_forged_documents_count_is_refused() {
        let mut forged = vec![SNAPSHOT_FORMAT_VERSION];
        forged.extend(0u32.to_le_bytes());
        forged.extend(0u32.to_le_bytes());
        forged.extend(0u32.to_le_bytes());
        forged.extend(u32::MAX.to_le_bytes());
        assert_eq!(
            decode_snapshot(&forged).err(),
            Some(OpenVaultError::SnapshotMalformed)
        );
    }

    #[test]
    fn refuses_a_body_over_the_size_limit() {
        let mut body = bytes(&fixture().bytes_hex);
        body.resize(SNAPSHOT_BYTES_MAX + 1, 0);
        assert_eq!(
            decode_snapshot(&body).err(),
            Some(OpenVaultError::SnapshotMalformed)
        );
    }
}
