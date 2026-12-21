//! The open folder's names as the searches read them (`name_match::wire`), which the held folder
//! prepares for each revision (`session.rs`), and a kind as a request names it. The app reads no
//! snapshot body; the bytes format remains for the programs that stand in for the app in tests
//! (`site-data serve`).

#[cfg(test)]
pub(crate) use name_match::wire::{GraphSnapshot, SnapshotMessage};
pub(crate) use name_match::wire::{NodeKind, PreparedSnapshot};

use serde::{Deserialize, Deserializer, Serialize, Serializer};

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

impl Serialize for KindByName {
    fn serialize<S: Serializer>(&self, json: S) -> Result<S::Ok, S::Error> {
        json.serialize_str(self.0.as_str())
    }
}

/// A kind as TypeScript spells it. `name_match` stays free of serialization; this copy converts into
/// its type kind by kind, so a kind added there fails to compile here until it is added.
#[cfg(test)]
pub(crate) mod typescript {
    use serde::Deserialize;
    use ts_rs::TS;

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
