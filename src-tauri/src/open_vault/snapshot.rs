//! The open folder's graph as indexes and kind bytes: node `i` is position `i` of every node
//! array, a relation names its two ends by position, and layout replies follow the same order.
//! Until Rust reads the folder itself, the WebView sends one snapshot per revision as the bytes
//! `decode_snapshot` reads (writer: `src/shared/lib/open-vault/encode-snapshot.ts`).
//!
//! Format, little-endian, version [`SNAPSHOT_FORMAT_VERSION`]:
//! `u8` version, `u32` open id (0 asks for a new open), `u32` node, relation and project counts;
//! one kind byte per node; one kind byte per relation; `u32` from and to per relation; each
//! project id; then per node its id, `u32` name count and names (title first), summary, `u32`
//! project count and project positions. A string is a `u32` byte length and UTF-8.

#[cfg(test)]
use serde::Deserialize;
use serde::Serialize;
#[cfg(test)]
use ts_rs::TS;

use super::protocol::OpenVaultError;

pub(crate) const SNAPSHOT_FORMAT_VERSION: u8 = 1;

/// A node's kind; in a snapshot one byte, its position in `NODE_KINDS` (Rust: `NodeKind::ALL`).
/// `Other` is a kind the vault format does not name.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(Deserialize, TS))]
#[serde(rename_all = "kebab-case")]
#[repr(u8)]
pub(crate) enum NodeKind {
    Project,
    Domain,
    Capability,
    Element,
    Document,
    VaultReadme,
    Other,
}

impl NodeKind {
    pub(crate) const ALL: [NodeKind; 7] = [
        NodeKind::Project,
        NodeKind::Domain,
        NodeKind::Capability,
        NodeKind::Element,
        NodeKind::Document,
        NodeKind::VaultReadme,
        NodeKind::Other,
    ];
}

/// A relation's kind; in a snapshot one byte, its position in `RELATION_KINDS` (Rust:
/// `RelationKind::ALL`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(Deserialize, TS))]
#[serde(rename_all = "snake_case")]
#[repr(u8)]
pub(crate) enum RelationKind {
    Contains,
    BelongsTo,
    DependsOn,
    Implements,
    Uses,
    Describes,
    RelatedTo,
    IsA,
    Other,
}

impl RelationKind {
    pub(crate) const ALL: [RelationKind; 9] = [
        RelationKind::Contains,
        RelationKind::BelongsTo,
        RelationKind::DependsOn,
        RelationKind::Implements,
        RelationKind::Uses,
        RelationKind::Describes,
        RelationKind::RelatedTo,
        RelationKind::IsA,
        RelationKind::Other,
    ];
}

/// The graph of one revision. Every array of a node has one entry per node, every array of a
/// relation one per relation.
#[derive(Debug, Clone, PartialEq, Default)]
#[cfg_attr(test, derive(Deserialize, TS))]
#[cfg_attr(test, serde(rename_all = "camelCase"))]
pub(crate) struct GraphSnapshot {
    pub node_ids: Vec<String>,
    pub node_kinds: Vec<NodeKind>,
    /// Every name search matches, the title first.
    pub node_names: Vec<Vec<String>>,
    pub node_summaries: Vec<String>,
    /// Positions in the project ids.
    pub node_projects: Vec<Vec<u32>>,
    pub project_ids: Vec<String>,
    pub relation_from: Vec<u32>,
    pub relation_to: Vec<u32>,
    pub relation_kinds: Vec<RelationKind>,
}

impl GraphSnapshot {
    #[cfg_attr(
        not(test),
        expect(dead_code, reason = "the layout and search jobs are its first readers")
    )]
    pub(crate) fn node_count(&self) -> usize {
        self.node_kinds.len()
    }
}

/// One `open_vault_snapshot` body: the snapshot and the open it continues (0 for a new one).
#[derive(Debug)]
pub(crate) struct SnapshotMessage {
    pub open_id: u32,
    pub snapshot: GraphSnapshot,
}

/// Reads a snapshot body in one pass, O(bytes). A count is never trusted beyond the bytes left,
/// so a forged count cannot reserve memory the body does not carry.
pub(crate) fn decode_snapshot(body: &[u8]) -> Result<SnapshotMessage, OpenVaultError> {
    let mut reader = Reader { rest: body };
    if reader.u8()? != SNAPSHOT_FORMAT_VERSION {
        return Err(OpenVaultError::SnapshotMalformed);
    }
    let open_id = reader.u32()?;
    let node_count = reader.count()?;
    let relation_count = reader.count()?;
    let project_count = reader.count()?;

    let node_kinds = reader.kinds(node_count, &NodeKind::ALL)?;
    let relation_kinds = reader.kinds(relation_count, &RelationKind::ALL)?;
    let mut relation_from = reader.vec(relation_count, 8);
    let mut relation_to = reader.vec(relation_count, 8);
    for _ in 0..relation_count {
        relation_from.push(reader.position(node_count)?);
        relation_to.push(reader.position(node_count)?);
    }
    let mut project_ids = reader.vec(project_count, 4);
    for _ in 0..project_count {
        project_ids.push(reader.string()?);
    }

    let mut snapshot = GraphSnapshot {
        node_ids: reader.vec(node_count, 16),
        node_kinds,
        node_names: reader.vec(node_count, 16),
        node_summaries: reader.vec(node_count, 16),
        node_projects: reader.vec(node_count, 16),
        project_ids,
        relation_from,
        relation_to,
        relation_kinds,
    };
    for _ in 0..node_count {
        snapshot.node_ids.push(reader.string()?);
        let name_count = reader.count()?;
        let mut names = reader.vec(name_count, 4);
        for _ in 0..name_count {
            names.push(reader.string()?);
        }
        snapshot.node_names.push(names);
        snapshot.node_summaries.push(reader.string()?);
        let membership = reader.count()?;
        let mut projects = reader.vec(membership, 4);
        for _ in 0..membership {
            projects.push(reader.position(project_count)?);
        }
        snapshot.node_projects.push(projects);
    }
    if !reader.rest.is_empty() {
        return Err(OpenVaultError::SnapshotMalformed);
    }
    Ok(SnapshotMessage { open_id, snapshot })
}

struct Reader<'a> {
    rest: &'a [u8],
}

impl<'a> Reader<'a> {
    fn take(&mut self, length: usize) -> Result<&'a [u8], OpenVaultError> {
        let (taken, rest) = self
            .rest
            .split_at_checked(length)
            .ok_or(OpenVaultError::SnapshotMalformed)?;
        self.rest = rest;
        Ok(taken)
    }

    fn u8(&mut self) -> Result<u8, OpenVaultError> {
        Ok(u8::from_le_bytes(self.array()?))
    }

    fn u32(&mut self) -> Result<u32, OpenVaultError> {
        Ok(u32::from_le_bytes(self.array()?))
    }

    fn array<const N: usize>(&mut self) -> Result<[u8; N], OpenVaultError> {
        self.take(N)?
            .try_into()
            .map_err(|_| OpenVaultError::SnapshotMalformed)
    }

    fn count(&mut self) -> Result<usize, OpenVaultError> {
        usize::try_from(self.u32()?).map_err(|_| OpenVaultError::SnapshotMalformed)
    }

    /// A position below `limit`, as the `u32` it was written as.
    fn position(&mut self, limit: usize) -> Result<u32, OpenVaultError> {
        let position = self.u32()?;
        match usize::try_from(position) {
            Ok(index) if index < limit => Ok(position),
            _ => Err(OpenVaultError::SnapshotMalformed),
        }
    }

    fn string(&mut self) -> Result<String, OpenVaultError> {
        let length = self.count()?;
        let bytes = self.take(length)?;
        String::from_utf8(bytes.to_vec()).map_err(|_| OpenVaultError::SnapshotMalformed)
    }

    fn kinds<K: Copy>(&mut self, count: usize, table: &[K]) -> Result<Vec<K>, OpenVaultError> {
        self.take(count)?
            .iter()
            .map(|byte| {
                table
                    .get(usize::from(*byte))
                    .copied()
                    .ok_or(OpenVaultError::SnapshotMalformed)
            })
            .collect()
    }

    /// Room for `count` items of at least `item_bytes` each, capped by what the body still holds.
    fn vec<T>(&self, count: usize, item_bytes: usize) -> Vec<T> {
        Vec::with_capacity(count.min(self.rest.len() / item_bytes.max(1)))
    }
}

#[cfg(test)]
mod tests {
    use super::{decode_snapshot, GraphSnapshot, NodeKind, RelationKind};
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
        assert!(!message.snapshot.relation_kinds.is_empty());
    }

    #[test]
    fn a_kind_byte_is_its_position_in_the_table() {
        for (position, kind) in NodeKind::ALL.iter().enumerate() {
            assert_eq!(*kind as usize, position);
        }
        for (position, kind) in RelationKind::ALL.iter().enumerate() {
            assert_eq!(*kind as usize, position);
        }
    }

    #[test]
    fn refuses_every_cut_short_body() {
        let body = bytes(&fixture().bytes_hex);
        for length in 0..body.len() {
            assert_eq!(
                decode_snapshot(&body[..length]).err(),
                Some(OpenVaultError::SnapshotMalformed),
                "a body cut at {length} bytes was read"
            );
        }
    }

    #[test]
    fn refuses_trailing_bytes_another_version_and_unknown_kinds() {
        let body = bytes(&fixture().bytes_hex);
        let mut trailing = body.clone();
        trailing.push(0);
        let mut version = body.clone();
        version[0] = 2;
        let mut kind = body.clone();
        kind[17] = NodeKind::ALL.len() as u8;
        for malformed in [trailing, version, kind] {
            assert_eq!(
                decode_snapshot(&malformed).err(),
                Some(OpenVaultError::SnapshotMalformed)
            );
        }
    }

    #[test]
    fn refuses_a_relation_to_a_node_that_is_not_there() {
        let mut body = vec![1u8];
        body.extend(0u32.to_le_bytes());
        body.extend(1u32.to_le_bytes());
        body.extend(1u32.to_le_bytes());
        body.extend(0u32.to_le_bytes());
        body.push(NodeKind::Domain as u8);
        body.push(RelationKind::Contains as u8);
        body.extend(0u32.to_le_bytes());
        body.extend(1u32.to_le_bytes());
        assert_eq!(
            decode_snapshot(&body).err(),
            Some(OpenVaultError::SnapshotMalformed)
        );
    }

    #[test]
    fn a_forged_count_reserves_nothing_the_body_lacks() {
        let mut body = vec![1u8];
        body.extend(0u32.to_le_bytes());
        body.extend(u32::MAX.to_le_bytes());
        body.extend(u32::MAX.to_le_bytes());
        body.extend(u32::MAX.to_le_bytes());
        assert_eq!(
            decode_snapshot(&body).err(),
            Some(OpenVaultError::SnapshotMalformed)
        );
    }

    #[test]
    fn an_empty_folder_is_a_snapshot_of_nothing() {
        let mut body = vec![1u8];
        body.extend(7u32.to_le_bytes());
        body.extend([0u8; 12]);
        let message = decode_snapshot(&body).unwrap();
        assert_eq!(message.open_id, 7);
        assert_eq!(message.snapshot, GraphSnapshot::default());
    }
}
