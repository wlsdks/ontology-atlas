//! `library-collections.json`: the concept sets a person saved, and the folders of the Library. The
//! page writes it (`src/entities/library-collection/lib/library-collection-store.ts`);
//! `saved-constellations` judges it, as it does for agents.

use std::io::{self, Read};

use atlas_contract::{Count, Moment, OtherFields, wire};
use saved_constellations::{
    COLLECTIONS_MAX_BYTES, COLLECTIONS_SCHEMA, Collections, FILE_NAME, FileSays, Folder, Item,
    Target, judge,
};

use crate::VaultRecord;
use crate::log::Pass;
use crate::record::{OneObject, OwnFormat};

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CollectionsFile {
    /// Nothing was saved yet.
    Absent,
    /// White space alone, which a first save cut short leaves.
    Blank {
        /// As it stands in the file, for the save to compare.
        text: String,
    },
    Ready {
        /// As it stands in the file, for the save to compare.
        text: String,
        folders: Vec<CollectionFolder>,
        items: Vec<CollectionItem>,
        other: OtherFields,
    },
    /// A newer Atlas wrote it.
    Newer,
    /// Its schema is none of Atlas's.
    Unsupported,
    /// It does not read, or is too large.
    Damaged,
}

/// A lowercase UUID.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CollectionId(String);

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CollectionFolder {
    pub id: CollectionId,
    pub name: String,
    pub parent_id: Option<CollectionId>,
    pub order: Count,
    /// What a concept set has more than a folder.
    pub constellation: Option<ConstellationFacts>,
    pub other: OtherFields,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConstellationFacts {
    /// Why the person collected it.
    pub purpose: Option<String>,
    pub created_at: Moment,
    pub updated_at: Moment,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CollectionItem {
    pub id: CollectionId,
    pub folder_id: Option<CollectionId>,
    pub order: Count,
    pub label: String,
    pub target: CollectionTarget,
    pub other: OtherFields,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CollectionTarget {
    Source {
        path: String,
        other: OtherFields,
    },
    Wiki {
        path: String,
        other: OtherFields,
    },
    Ontology {
        uid: String,
        last_known_path: String,
        other: OtherFields,
    },
}

impl VaultRecord for CollectionsFile {
    const FILE: &'static str = FILE_NAME;
    const ABSENT: Self = Self::Absent;

    fn read(from: impl Read, _: impl FnMut() -> bool) -> io::Result<Pass<Self>> {
        let own = OwnFormat::Schema(COLLECTIONS_SCHEMA);
        let read = OneObject::read(from, COLLECTIONS_MAX_BYTES, own, Self::of)?;
        Ok(Pass::ToTheEnd(match read {
            OneObject::Blank(text) => {
                String::from_utf8(text).map_or(Self::Damaged, |text| Self::Blank { text })
            }
            OneObject::Read(told) => told,
            OneObject::Newer => Self::Newer,
            OneObject::Damaged => Self::Damaged,
        }))
    }
}

impl CollectionsFile {
    fn of(text: &[u8]) -> Option<Self> {
        let text = std::str::from_utf8(text).ok()?;
        match judge(text) {
            FileSays::Ready(saved) => Self::ready(text.to_owned(), saved),
            FileSays::Unsupported => Some(Self::Unsupported),
            FileSays::Damaged(_) | FileSays::Newer => None,
        }
    }

    fn ready(text: String, saved: Collections) -> Option<Self> {
        Some(Self::Ready {
            text,
            folders: saved
                .folders
                .into_iter()
                .map(folder)
                .collect::<Option<_>>()?,
            items: saved.items.into_iter().map(item).collect(),
            other: saved.other,
        })
    }
}

fn folder(folder: Folder) -> Option<CollectionFolder> {
    let constellation = match folder.constellation {
        None => None,
        Some(facts) => Some(ConstellationFacts {
            purpose: facts.purpose,
            created_at: Moment::parse(&facts.created_at)?,
            updated_at: Moment::parse(&facts.updated_at)?,
        }),
    };
    Some(CollectionFolder {
        id: CollectionId(folder.id),
        name: folder.name,
        parent_id: folder.parent_id.map(CollectionId),
        order: Count::of(folder.order),
        constellation,
        other: folder.other,
    })
}

fn item(item: Item) -> CollectionItem {
    let other = item.target_other;
    CollectionItem {
        id: CollectionId(item.id),
        folder_id: item.folder_id.map(CollectionId),
        order: Count::of(item.order),
        label: item.label,
        target: match item.target {
            Target::Ontology {
                uid,
                last_known_path,
                ..
            } => CollectionTarget::Ontology {
                uid,
                last_known_path,
                other,
            },
            Target::Reference { kind, path } if kind == "wiki" => {
                CollectionTarget::Wiki { path, other }
            }
            Target::Reference { path, .. } => CollectionTarget::Source { path, other },
        },
        other: item.other,
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    fn read(text: &str) -> Value {
        match CollectionsFile::read(text.as_bytes(), || false).expect("reads") {
            Pass::ToTheEnd(file) => serde_json::to_value(file).expect("writes"),
            Pass::OutOfTime => panic!("it asks no time"),
        }
    }

    #[test]
    fn a_ready_file_is_told_with_its_own_text_and_what_another_build_added() {
        let id = |digit: &str| {
            format!(
                "{0}-{1}-4{2}-8{2}-{3}",
                digit.repeat(8),
                digit.repeat(4),
                digit.repeat(3),
                digit.repeat(12)
            )
        };
        let text = json!({
            "note": "kept", "schema": "ontology-atlas/library-collections/v1",
            "folders": [{
                "id": id("1"), "name": "A", "parentId": null, "order": 0, "colour": "red",
                "presentation": "constellation", "createdAt": "2026-09-15T00:00:00Z",
                "updatedAt": "2026-09-15T01:00:00.000Z",
            }],
            "items": [{
                "id": id("2"), "folderId": id("1"), "order": 3, "label": "B", "pinned": true,
                "target": { "kind": "wiki", "path": "wiki/a.md", "line": 3 },
            }],
        })
        .to_string();
        assert_eq!(
            read(&text),
            json!({
                "kind": "ready", "text": text, "other": { "note": "kept" },
                "folders": [{
                    "id": id("1"), "name": "A", "parentId": null, "order": 0, "other": { "colour": "red" },
                    "constellation": { "purpose": null, "createdAt": "2026-09-15T00:00:00.000Z", "updatedAt": "2026-09-15T01:00:00.000Z" },
                }],
                "items": [{
                    "id": id("2"), "folderId": id("1"), "order": 3, "label": "B", "other": { "pinned": true },
                    "target": { "kind": "wiki", "path": "wiki/a.md", "other": { "line": 3 } },
                }],
            })
        );
    }

    #[test]
    fn a_file_that_is_not_ready_says_why() {
        let newer =
            include_str!("../../../tests/fixtures/format-plus-one/library-collections.json");
        let large = "x".repeat(1024 * 1024 + 1);
        let large_newer = newer.replacen('{', &format!(r#"{{"note":"{large}","#), 1);
        for (text, kind) in [
            (newer, "newer"),
            (large_newer.as_str(), "newer"),
            (r#"{"schema":"another/v2"}"#, "unsupported"),
            ("{oops", "damaged"),
            (large.as_str(), "damaged"),
        ] {
            assert_eq!(read(text), json!({ "kind": kind }));
        }
        assert_eq!(read(" \n"), json!({ "kind": "blank", "text": " \n" }));
    }
}
