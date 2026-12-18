//! Which documents each list of the documents page shows, and which concepts have a gap in their
//! meaning, each as a set of places in the folder's list.

use std::collections::HashSet;
use std::sync::Arc;

use answer_format::whitespace::trim;
use folder_views::{Collection, Document, FolderDocuments, document_address};
use open_folder::DocumentRow;
use serde::{Deserialize, Serialize};
use vault_document::schema::missing_expected_fields;

use super::position_set::PositionSet;

/// A list a person can choose.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum DocumentCollection {
    All,
    Guides,
    Ontology,
}

impl DocumentCollection {
    fn half(self) -> Option<Collection> {
        match self {
            Self::All => None,
            Self::Guides => Some(Collection::Guides),
            Self::Ontology => Some(Collection::Ontology),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ListCounts {
    pub all: u32,
    pub guides: u32,
    pub ontology: u32,
}

/// The first document of each list that may open unasked; an architecture profile never does.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct FirstDocuments {
    pub concepts: Option<String>,
    pub all: Option<String>,
    pub guides: Option<String>,
    pub ontology: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct DocumentLists {
    /// The documents that state one of the kinds a person may write.
    pub concepts: PositionSet,
    /// The ontology list; the guides are every other document.
    pub ontology: PositionSet,
    pub counts: ListCounts,
    pub first: FirstDocuments,
    /// The list to open on: the preferred one, or every document when it has none to read.
    pub opens_on: DocumentCollection,
    /// The document the address asked about names, or that address when it names none.
    pub address: Option<String>,
}

fn listed(row: &DocumentRow) -> Document<'_, Arc<str>> {
    Document {
        slug: &row.slug,
        path: &row.path,
        title: &row.title,
        summary: row.description.as_deref().unwrap_or_default(),
        tags: &row.tags,
        links_out: &row.links_out,
        frontmatter: &row.frontmatter,
    }
}

/// O(notes).
pub(super) fn document_lists(
    notes: &[Arc<DocumentRow>],
    preferred: DocumentCollection,
    address: Option<&str>,
) -> DocumentLists {
    let folder = FolderDocuments::new(notes.iter().map(|row| listed(row)));
    let places = || (0_u32..).zip(notes).map(|(place, _)| place);
    let first_of = |list: DocumentCollection| {
        let place = folder.first_readable(list.half())?;
        notes.get(place as usize).map(|row| row.slug.to_string())
    };
    let concepts: Vec<&DocumentRow> = (0_u32..)
        .zip(notes)
        .filter(|(place, _)| folder.is_authorable(*place))
        .map(|(_, row)| row.as_ref())
        .collect();
    let first_concept = FolderDocuments::new(concepts.iter().map(|row| listed(row)))
        .first_readable(None)
        .and_then(|place| concepts.get(place as usize));
    let counts = folder.collection_counts();
    let opens_on = match preferred.half() {
        Some(half) if folder.initial_collection(half).is_none() => DocumentCollection::All,
        _ => preferred,
    };
    DocumentLists {
        concepts: PositionSet::of(places().map(|place| folder.is_authorable(place))),
        ontology: PositionSet::of(
            places().map(|place| folder.collection(place) == Some(Collection::Ontology)),
        ),
        counts: ListCounts {
            all: counts.all,
            guides: counts.guides,
            ontology: counts.ontology,
        },
        first: FirstDocuments {
            concepts: first_concept.map(|row| row.slug.to_string()),
            all: first_of(DocumentCollection::All),
            guides: first_of(DocumentCollection::Guides),
            ontology: first_of(DocumentCollection::Ontology),
        },
        opens_on,
        address: address.map(|address| {
            let slugs: HashSet<&str> = notes.iter().map(|row| &*row.slug).collect();
            document_address(address, None, |slug| slugs.contains(slug))
        }),
    }
}

/// What a person can fill in once they know what a thing means.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct MeaningGaps {
    /// The documents whose body does not say what the concept is (`definition-missing`).
    pub definition: PositionSet,
    /// The documents whose kind needs a `domain:` they do not name.
    pub domain: PositionSet,
}

/// O(notes): the definition was judged when each note was read.
pub(super) fn meaning_gaps(notes: &[Arc<DocumentRow>]) -> MeaningGaps {
    let lacks_definition = |row: &DocumentRow| {
        let mut findings = row.meaning_findings.iter().flatten();
        findings.any(|code| *code == "definition-missing")
    };
    let lacks_domain = |row: &DocumentRow| {
        let kind = trim(row.frontmatter.text("kind").unwrap_or_default());
        missing_expected_fields(kind, &row.frontmatter).contains(&"domain")
    };
    MeaningGaps {
        definition: PositionSet::of(notes.iter().map(|row| lacks_definition(row))),
        domain: PositionSet::of(notes.iter().map(|row| lacks_domain(row))),
    }
}
