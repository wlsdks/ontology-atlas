//! The open folder's names as the searches read them (`name_match::wire`), which the held folder
//! prepares for each revision (`session.rs`), and a kind as a request names it. The app reads no
//! snapshot body; the bytes format remains for the programs that stand in for the app in tests
//! (`site-data serve`), whose TypeScript types are generated here.

#[cfg(test)]
pub(crate) use name_match::wire::{
    GraphSnapshot, SNAPSHOT_BYTES_MAX, SNAPSHOT_CHANGE_VERSION, SNAPSHOT_FORMAT_VERSION,
    SnapshotMessage,
};
pub(crate) use name_match::wire::{NodeKind, PreparedSnapshot};

use serde::{Deserialize, Deserializer};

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

#[cfg(test)]
mod tests {
    use super::typescript::NodeKindName;
    use super::{KindByName, NodeKind};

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
}
