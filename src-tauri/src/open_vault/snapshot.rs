//! The open folder's names as the WebView sends them, one snapshot per revision. The format and
//! its reader live in `name_match::wire`, so the app and every program that stands in for it
//! read the same bytes (writer: `src/shared/lib/open-vault/encode-snapshot.ts`).

use std::sync::{Mutex, PoisonError};

use name_match::wire;
pub(crate) use name_match::wire::{ChangeHead, NodeKind, PreparedSnapshot, SNAPSHOT_BYTES_MAX};
#[cfg(test)]
pub(crate) use name_match::wire::{
    GraphSnapshot, SNAPSHOT_CHANGE_VERSION, SNAPSHOT_FORMAT_VERSION, SnapshotMessage,
};

use serde::{Deserialize, Deserializer};

use super::protocol::OpenVaultError;

/// A kind in a request's JSON, by the name the app gives it (`NodeKind::as_str`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct KindByName(pub NodeKind);

impl<'de> Deserialize<'de> for KindByName {
    fn deserialize<D: Deserializer<'de>>(json: D) -> Result<Self, D::Error> {
        let name = String::deserialize(json)?;
        NodeKind::from_name(&name)
            .map(KindByName)
            .ok_or_else(|| serde::de::Error::custom(format!("unknown node kind {name:?}")))
    }
}

/// The snapshot types as TypeScript and the fixtures spell them. `name_match` stays free of
/// serialization; these copies convert into its types field by field, so a field added there
/// fails to compile here until it is added.
#[cfg(test)]
pub(crate) mod typescript {
    use serde::Deserialize;
    use ts_rs::TS;

    use name_match::SearchProject;

    use name_match::wire::GraphSnapshot;

    use super::NodeKind;

    /// A concept's kind; in a snapshot one byte, its position in [`NodeKind::ALL`] (TypeScript:
    /// `NODE_KINDS`). `Other` is a kind the vault format does not name; `Unknown` a concept a relation
    /// names and no file defines.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
    #[serde(rename_all = "kebab-case")]
    #[ts(rename = "NodeKind")]
    pub(crate) enum NodeKindName {
        Project,
        Domain,
        Capability,
        Element,
        Document,
        VaultReadme,
        Other,
        Unknown,
    }

    impl From<NodeKindName> for NodeKind {
        fn from(kind: NodeKindName) -> Self {
            match kind {
                NodeKindName::Project => NodeKind::Project,
                NodeKindName::Domain => NodeKind::Domain,
                NodeKindName::Capability => NodeKind::Capability,
                NodeKindName::Element => NodeKind::Element,
                NodeKindName::Document => NodeKind::Document,
                NodeKindName::VaultReadme => NodeKind::VaultReadme,
                NodeKindName::Other => NodeKind::Other,
                NodeKindName::Unknown => NodeKind::Unknown,
            }
        }
    }

    /// One project as the ranking reads it.
    #[derive(Debug, Clone, Deserialize, TS)]
    #[serde(rename_all = "camelCase")]
    pub(crate) struct ProjectCard {
        pub slug: String,
        pub name: String,
        #[ts(optional)]
        pub name_en: Option<String>,
        /// Every `display_<locale>` value.
        pub display_names: Vec<String>,
        #[ts(optional)]
        pub description: Option<String>,
        pub tags: Vec<String>,
        pub stack: Vec<String>,
        #[ts(optional)]
        pub category: Option<String>,
        /// Milliseconds since the epoch; ties go to the later one. Absent for a date that is not
        /// one, which counts as the oldest.
        #[ts(optional)]
        pub updated_at_ms: Option<f64>,
        pub is_hub: bool,
    }

    impl From<ProjectCard> for SearchProject {
        fn from(card: ProjectCard) -> Self {
            SearchProject {
                slug: card.slug,
                name: card.name,
                name_en: card.name_en,
                display_names: card.display_names,
                description: card.description,
                tags: card.tags,
                stack: card.stack,
                category: card.category,
                updated_at_ms: card.updated_at_ms,
                is_hub: card.is_hub,
            }
        }
    }

    /// The names of one revision. Every concept array has one entry per concept, every document
    /// array one per document, `projects` one per project the palettes list.
    #[derive(Debug, Clone, Deserialize, TS)]
    #[serde(rename_all = "camelCase")]
    #[ts(rename = "GraphSnapshot")]
    pub(crate) struct GraphSnapshotJson {
        pub node_ids: Vec<String>,
        pub node_kinds: Vec<NodeKindName>,
        /// Every name search matches, the title first.
        pub node_names: Vec<Vec<String>>,
        pub node_summaries: Vec<String>,
        /// Positions in the project ids.
        pub node_projects: Vec<Vec<u32>>,
        pub project_ids: Vec<String>,
        pub document_kinds: Vec<NodeKindName>,
        pub document_slugs: Vec<String>,
        pub document_paths: Vec<String>,
        /// The title first, then every `display_<locale>` value.
        pub document_names: Vec<Vec<String>>,
        /// The description, else the definition's first sentence, else empty.
        pub document_summaries: Vec<String>,
        pub document_tags: Vec<Vec<String>>,
        pub projects: Vec<ProjectCard>,
    }

    impl From<GraphSnapshotJson> for GraphSnapshot {
        fn from(json: GraphSnapshotJson) -> Self {
            GraphSnapshot {
                node_ids: json.node_ids,
                node_kinds: json.node_kinds.into_iter().map(NodeKind::from).collect(),
                node_names: json.node_names,
                node_summaries: json.node_summaries,
                node_projects: json.node_projects,
                project_ids: json.project_ids,
                document_kinds: json
                    .document_kinds
                    .into_iter()
                    .map(NodeKind::from)
                    .collect(),
                document_slugs: json.document_slugs,
                document_paths: json.document_paths,
                document_names: json.document_names,
                document_summaries: json.document_summaries,
                document_tags: json.document_tags,
                projects: json.projects.into_iter().map(SearchProject::from).collect(),
            }
        }
    }
}

/// Held while a body is read and its names prepared, so two bodies never take their memory at once.
static PREPARING: Mutex<()> = Mutex::new(());

/// A whole body's open id and its names, each prepared once: O(bytes), refusing a body over
/// `SNAPSHOT_BYTES_MAX` before reading it and never reserving memory for a count it does not carry.
pub(crate) fn prepare(body: &[u8]) -> Result<(u32, PreparedSnapshot), OpenVaultError> {
    let _one_at_a_time = PREPARING.lock().unwrap_or_else(PoisonError::into_inner);
    let message = decode_snapshot(body)?;
    Ok((message.open_id, PreparedSnapshot::new(&message.snapshot)))
}

/// The revision a change makes of `base`, which stays as it is: O(bytes), and O(rows) pointers.
pub(crate) fn changed(
    base: &PreparedSnapshot,
    body: &[u8],
) -> Result<PreparedSnapshot, OpenVaultError> {
    let _one_at_a_time = PREPARING.lock().unwrap_or_else(PoisonError::into_inner);
    base.changed(body)
        .map_err(|_| OpenVaultError::SnapshotMalformed)
}

/// The revision `body` changes, or `None` for a whole body.
pub(crate) fn change_head(body: &[u8]) -> Result<Option<ChangeHead>, OpenVaultError> {
    wire::change_head(body).map_err(|_| OpenVaultError::SnapshotMalformed)
}

/// Reads a whole body in one pass, O(bytes).
pub(crate) fn decode_snapshot(body: &[u8]) -> Result<wire::SnapshotMessage, OpenVaultError> {
    wire::decode_snapshot(body).map_err(|_| OpenVaultError::SnapshotMalformed)
}

#[cfg(test)]
mod tests {
    use super::typescript::{GraphSnapshotJson, NodeKindName};
    use super::{
        GraphSnapshot, KindByName, NodeKind, PreparedSnapshot, SNAPSHOT_BYTES_MAX,
        SNAPSHOT_FORMAT_VERSION, change_head, changed, decode_snapshot, prepare,
    };
    use crate::open_vault::protocol::OpenVaultError;
    use name_match::SearchFilter;
    use name_match::wire::{Ask, NameList, answer};

    /// The one fixture both sides read: the TypeScript writer must produce `bytesHex` from
    /// `snapshot`, and this reader must turn `bytesHex` back into `snapshot`.
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Fixture {
        open_id: u32,
        snapshot: GraphSnapshotJson,
        bytes_hex: String,
        change: FixtureChange,
    }

    /// The fixture's change of its snapshot, and the snapshot it makes.
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct FixtureChange {
        after: GraphSnapshotJson,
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

    /// TypeScript's kind names, a request's and the snapshot's kind bytes all name one kind.
    #[test]
    fn every_kind_reads_by_the_name_typescript_gives_it() {
        for kind in NodeKind::ALL {
            let name = serde_json::Value::String(kind.as_str().into());
            let typed: NodeKindName = serde_json::from_value(name.clone()).unwrap();
            assert_eq!(NodeKind::from(typed), kind);
            let asked: KindByName = serde_json::from_value(name).unwrap();
            assert_eq!(asked, KindByName(kind));
        }
        assert!(serde_json::from_value::<KindByName>(serde_json::json!("concept")).is_err());
    }

    #[test]
    fn reads_the_bytes_the_webview_writes() {
        let fixture = fixture();
        let message = decode_snapshot(&bytes(&fixture.bytes_hex)).unwrap();
        assert_eq!(message.open_id, fixture.open_id);
        assert_eq!(message.snapshot, GraphSnapshot::from(fixture.snapshot));
        assert!(message.snapshot.node_count() > 1);
        assert!(message.snapshot.node_kinds.contains(&NodeKind::Unknown));
        assert!(message.snapshot.document_count() > 1);
        assert!(
            message
                .snapshot
                .projects
                .iter()
                .any(|project| project.is_hub)
        );
        assert!(
            message
                .snapshot
                .projects
                .iter()
                .any(|project| project.updated_at_ms.is_none())
        );
    }

    /// The change `encode-snapshot-change.ts` writes makes the same names a whole snapshot would.
    #[test]
    fn reads_the_change_the_webview_writes() {
        let fixture = fixture();
        let (open_id, base) = prepare(&bytes(&fixture.bytes_hex)).unwrap();
        let body = bytes(&fixture.change.bytes_hex);
        let head = change_head(&body).unwrap().unwrap();
        assert_eq!((head.open_id, head.base_revision), (open_id, 1));
        let next = changed(&base, &body).unwrap();
        let whole = PreparedSnapshot::new(&GraphSnapshot::from(fixture.change.after));
        let mut matched = 0;
        for query in [
            "",
            "ledger",
            "\u{cc3e}",
            "caf\u{e9}",
            "search",
            "x",
            "food",
            "settlement",
        ] {
            let mut asks = vec![
                Ask::Search {
                    query: query.into(),
                    filter: SearchFilter {
                        project_ids: ["caf\u{e9}".to_string()].into(),
                        ..SearchFilter::default()
                    },
                    limit: 9,
                },
                Ask::Search {
                    query: query.into(),
                    filter: SearchFilter::default(),
                    limit: 9,
                },
                Ask::Projects {
                    query: query.into(),
                    is_hub: None,
                    limit: 9,
                },
            ];
            for list in [NameList::Concepts, NameList::Documents] {
                asks.push(Ask::NameFilter {
                    list,
                    query: query.into(),
                });
                asks.push(Ask::SimilarTitle {
                    list,
                    title: query.into(),
                    kind: NodeKind::Element,
                });
            }
            for ask in asks {
                let found = answer(&next, &ask, || false).unwrap();
                matched += usize::from(format!("{found:?}").contains("score"));
                assert_eq!(found, answer(&whole, &ask, || false).unwrap(), "{ask:?}");
            }
        }
        assert!(matched > 10, "only {matched} questions matched anything");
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
        forged.extend(0u32.to_le_bytes());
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
