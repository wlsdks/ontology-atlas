//! What each note counts as, kept per note so that a saved one changes only its own counts.

use std::borrow::Cow;
use std::collections::HashMap;

use answer_format::key_order::in_object_order;
use answer_format::whitespace::trim;
use vault_document::frontmatter::{Frontmatter, Value};

use super::Document;
use crate::concepts::ConceptKind;
use crate::splice::{self, Splice};

/// The two halves of the documents list.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Collection {
    Guides,
    Ontology,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct CollectionCounts {
    pub all: u32,
    pub guides: u32,
    pub ontology: u32,
}

/// What a chooser calls a folder.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FolderKind {
    Code,
    /// An organization's folder.
    Fde,
}

#[expect(
    clippy::struct_excessive_bools,
    reason = "each flag is an independent fact the answer reports, not a state of one machine"
)]
/// Which parts a folder has, read from its notes alone.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct FolderShape {
    /// A note that states a `kind:` outside `wiki/`, `organization/` and `deliverables/`.
    pub map: bool,
    /// Anything under `wiki/`, its template included.
    pub wiki: bool,
    /// Anything under `organization/`, its template included.
    pub organization: bool,
    /// An organization note the Map can draw.
    pub organization_documents: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FolderContents {
    pub documents: u32,
    /// The map's count of concepts that have a note.
    pub concepts: u32,
    /// `None` for a folder without notes.
    pub kind: Option<FolderKind>,
    pub shape: FolderShape,
}

#[expect(
    clippy::struct_excessive_bools,
    reason = "each flag is an independent fact the answer reports, not a state of one machine"
)]
/// What one note counts as.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Traits {
    collection: Collection,
    /// States one of the five kinds a person may write.
    is_authorable: bool,
    /// An architecture profile, which is never the note opened unasked.
    is_profile: bool,
    place: Place,
    counts_as_concept: bool,
    is_on_map: bool,
    /// An organization note with one of the seven types.
    is_drawn: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Place {
    Wiki,
    Organization,
    /// What an organization's folder wrote for people; nothing there is a concept.
    Deliverables,
    Elsewhere,
}

impl Place {
    fn of(slug: &str) -> Self {
        match slug.split_once('/') {
            Some(("wiki", _)) => Self::Wiki,
            Some(("organization", _)) => Self::Organization,
            Some(("deliverables", _)) => Self::Deliverables,
            _ => Self::Elsewhere,
        }
    }
}

/// The types of an organization note the Map draws (`organization-documents`, `DocumentType`).
const ORGANIZATION_TYPES: [&str; 7] = [
    "unit",
    "role",
    "system",
    "work",
    "decision",
    "commitment",
    "goal",
];

impl Traits {
    fn of(slug: &str, path: &str, frontmatter: &Frontmatter) -> Self {
        let kind = frontmatter.text("kind").unwrap_or_default();
        let place = Place::of(slug);
        let states_concept = ConceptKind::of(kind).is_on_map();
        let is_map_kind = !trim(kind).is_empty() && kind != "vault-readme";
        Self {
            collection: collection_of(slug, path, frontmatter),
            is_authorable: matches!(
                ConceptKind::of(trim(kind)),
                ConceptKind::Project
                    | ConceptKind::Domain
                    | ConceptKind::Capability
                    | ConceptKind::Element
                    | ConceptKind::Document
            ),
            is_profile: frontmatter.text("architecture_schema") == Some("architecture-profile/v1"),
            place,
            counts_as_concept: place != Place::Wiki && states_concept,
            is_on_map: place == Place::Elsewhere && is_map_kind,
            is_drawn: place == Place::Organization
                && !slug.starts_with("organization/rules/")
                && !slug.rsplit('/').next().unwrap_or(slug).starts_with('_')
                && frontmatter
                    .text("type")
                    .is_some_and(|kind| ORGANIZATION_TYPES.contains(&kind)),
        }
    }
}

fn collection_of(slug: &str, path: &str, frontmatter: &Frontmatter) -> Collection {
    let kind = match frontmatter.get("kind") {
        Some(Value::Text(kind)) => Cow::Borrowed(kind.as_str()),
        Some(value) => Cow::Owned(value.display_text()),
        None => Cow::Borrowed(""),
    };
    let describes = frontmatter
        .list("describes")
        .is_some_and(|named| !named.is_empty());
    if ConceptKind::of(&kind).is_on_map()
        || describes
        || path.starts_with("docs/ontology/")
        || slug.starts_with("ontology/")
    {
        Collection::Ontology
    } else {
        Collection::Guides
    }
}

/// The folder's notes, counted. A change costs O(changed) and, when notes arrive or leave, one move
/// per note.
#[derive(Debug, Default)]
pub struct FolderDocuments {
    notes: Vec<Traits>,
    counts: Counts,
}

#[derive(Debug, Default)]
struct Counts {
    ontology: u32,
    concepts: u32,
    on_map: u32,
    wiki: u32,
    organization: u32,
    drawn: u32,
}

impl Counts {
    /// Each count the note takes part in.
    fn of(&mut self, note: Traits) -> impl Iterator<Item = &mut u32> {
        [
            (note.collection == Collection::Ontology, &mut self.ontology),
            (note.counts_as_concept, &mut self.concepts),
            (note.is_on_map, &mut self.on_map),
            (note.place == Place::Wiki, &mut self.wiki),
            (note.place == Place::Organization, &mut self.organization),
            (note.is_drawn, &mut self.drawn),
        ]
        .into_iter()
        .filter_map(|(counts, count)| counts.then_some(count))
    }
}

impl FolderDocuments {
    pub fn new<'a, Text: 'a>(documents: impl IntoIterator<Item = Document<'a, Text>>) -> Self {
        let mut folder = Self::default();
        folder.update(vec![Splice {
            position: 0,
            removed: 0,
            rows: documents.into_iter().collect(),
        }]);
        folder
    }

    /// Follows a change of the folder's notes.
    pub fn update<Text>(&mut self, splices: Vec<Splice<Document<'_, Text>>>) {
        let counts = &mut self.counts;
        let splices = splices
            .into_iter()
            .map(|splice| {
                splice.map(|note| {
                    let traits = Traits::of(note.slug, note.path, note.frontmatter);
                    counts.of(traits).for_each(|count| *count += 1);
                    traits
                })
            })
            .collect();
        for gone in splice::apply(&mut self.notes, splices) {
            self.counts.of(gone).for_each(|count| *count -= 1);
        }
    }

    pub fn contents(&self) -> FolderContents {
        let counts = &self.counts;
        let documents = self.len();
        let shape = FolderShape {
            map: counts.on_map > 0,
            wiki: counts.wiki > 0,
            organization: counts.organization > 0,
            organization_documents: counts.drawn > 0,
        };
        let kind = if shape.map {
            Some(FolderKind::Code)
        } else {
            shape.organization.then_some(FolderKind::Fde)
        };
        FolderContents {
            documents,
            concepts: counts.concepts,
            kind,
            shape,
        }
    }

    pub fn collection_counts(&self) -> CollectionCounts {
        let all = self.len();
        CollectionCounts {
            all,
            guides: all - self.counts.ontology,
            ontology: self.counts.ontology,
        }
    }

    fn len(&self) -> u32 {
        u32::try_from(self.notes.len()).unwrap_or(u32::MAX)
    }

    pub fn collection(&self, document: u32) -> Option<Collection> {
        let note = self.notes.get(document as usize);
        note.map(|note| note.collection)
    }

    /// Whether the note states a kind a person may write: what the ontology's own list holds.
    pub fn is_authorable(&self, document: u32) -> bool {
        let note = self.notes.get(document as usize);
        note.is_some_and(|note| note.is_authorable)
    }

    /// The notes of a collection, or all of them, in the folder's order. O(notes).
    pub fn listed(&self, collection: Option<Collection>) -> impl Iterator<Item = u32> + '_ {
        (0..)
            .zip(&self.notes)
            .filter(move |(_, note)| collection.is_none_or(|wanted| note.collection == wanted))
            .map(|(position, _)| position)
    }

    /// The first note to open unasked.
    pub fn first_readable(&self, collection: Option<Collection>) -> Option<u32> {
        self.listed(collection).find(|&document| {
            let note = self.notes.get(document as usize);
            note.is_some_and(|note| !note.is_profile)
        })
    }

    /// The collection a folder opens on: the preferred one when it has something to read, else
    /// `None` for all. A folder without notes keeps the preference.
    pub fn initial_collection(&self, preferred: Collection) -> Option<Collection> {
        (self.notes.is_empty() || self.first_readable(Some(preferred)).is_some())
            .then_some(preferred)
    }
}

/// The notes of each tag, for the notes given by position, in the order a JavaScript object lists
/// its keys. O(tags), so a caller asks for the collection on screen and holds nothing.
pub fn tag_index<'a, Text: AsRef<str> + 'a>(
    documents: impl IntoIterator<Item = (u32, &'a [Text])>,
) -> Vec<(&'a str, Vec<u32>)> {
    let mut place: HashMap<&str, usize> = HashMap::new();
    let mut tags: Vec<(&str, Vec<u32>)> = Vec::new();
    for (document, named) in documents {
        for tag in named {
            let tag = tag.as_ref();
            let next = tags.len();
            let at = *place.entry(tag).or_insert(next);
            match tags.get_mut(at) {
                Some((_, notes)) => notes.push(document),
                None => tags.push((tag, vec![document])),
            }
        }
    }
    in_object_order(tags.into_iter())
}
