//! `site-data graph`: the website's sample folder as the graph its page draws, in one language.
//! The folder is Atlas's own (`samples/storefront`), so a refusal names the note that is wrong.

use std::collections::HashSet;
use std::path::Path;
use std::sync::Arc;

use confined_files::{VaultRoot, VaultRootError};
use map_model::{sample_graph, Concept, ConceptKind, Relation, RelationType, SampleNode};
use vault_document::frontmatter::{Frontmatter, Value};
use vault_document::{
    DocumentCache, FileReadError, LoadedDocument, LoadedVault, ReferenceIndex, Resolution,
};

/// Where the sample is and the language its names are shown in. `translation` holds the same notes
/// in that language; a note it has stands in for the folder's.
pub(crate) struct Sample<'a> {
    pub vault: &'a Path,
    pub translation: Option<&'a Path>,
    pub locale: &'a str,
}

/// Why a folder is not a sample the page can draw.
#[derive(Debug, thiserror::Error)]
pub(crate) enum SampleRefusal {
    #[error(transparent)]
    Folder(#[from] VaultRootError),
    #[error(transparent)]
    Unreadable(#[from] FileReadError),
    #[error("{0} holds no concept, so /sample would draw an empty map")]
    NoConcept(String),
    #[error("{slug} has no description, so its panel would say nothing")]
    NoDescription { slug: String },
    #[error(
        "{slug} names {reference}, and no note of the sample, or more than one, has that name"
    )]
    UnknownReference { slug: String, reference: String },
    #[error("{0} is the id of two notes of the sample")]
    RepeatedId(String),
    #[error("the graph could not be written as JSON: {0}")]
    Json(#[from] serde_json::Error),
}

/// The keys that draw a relation, in the order the app reads a note's.
const RELATION_KEYS: [(&str, RelationType); 9] = [
    ("domains", RelationType::Contains),
    ("capabilities", RelationType::Contains),
    ("elements", RelationType::Contains),
    ("contains", RelationType::Contains),
    ("relates", RelationType::RelatedTo),
    ("describes", RelationType::Describes),
    ("dependencies", RelationType::DependsOn),
    ("depends_on", RelationType::DependsOn),
    ("broader", RelationType::IsA),
];

fn text<'a>(frontmatter: &'a Frontmatter, key: &str) -> Option<&'a str> {
    frontmatter
        .text(key)
        .map(str::trim)
        .filter(|text| !text.is_empty())
}

/// The name the map shows: the language's own, the note's short one, else its title without a
/// remark in brackets.
fn name_of<'a>(document: &'a LoadedDocument, locale: &str) -> &'a str {
    let frontmatter = document.frontmatter();
    let shown =
        text(frontmatter, &format!("display_{locale}")).or_else(|| text(frontmatter, "display"));
    shown.unwrap_or_else(|| {
        let title = text(frontmatter, "title").unwrap_or_else(|| document.slug());
        title.split(" (").next().map_or(title, str::trim)
    })
}

/// `<kind>:<file name>`; a project is known by the slug it declares.
fn id_of(document: &LoadedDocument, kind: &str) -> Arc<str> {
    let slug = document.slug();
    let tail = slug.rsplit('/').next().unwrap_or(slug);
    let declared = (kind == "project").then(|| text(document.frontmatter(), "slug"));
    format!("{kind}:{}", declared.flatten().unwrap_or(tail)).into()
}

fn node_of(
    document: &LoadedDocument,
    kind: &str,
    locale: &str,
) -> Result<SampleNode, SampleRefusal> {
    let concept = Concept {
        id: id_of(document, kind),
        name: name_of(document, locale).into(),
        kind: ConceptKind::named(kind),
    };
    let summary = text(document.frontmatter(), "description").map(str::to_string);
    if summary.is_none() && concept.kind != ConceptKind::Other {
        return Err(SampleRefusal::NoDescription {
            slug: document.slug().to_string(),
        });
    }
    Ok(SampleNode { concept, summary })
}

/// The relations a note states, its own place in the domain it names first.
fn references(frontmatter: &Frontmatter) -> impl Iterator<Item = (&str, RelationType, bool)> {
    let domain = text(frontmatter, "domain").map(|domain| (domain, RelationType::Contains, true));
    let listed = RELATION_KEYS.into_iter().flat_map(move |(key, relation)| {
        let items = frontmatter
            .get(key)
            .and_then(Value::as_list)
            .unwrap_or_default();
        items.iter().map(move |item| (item.trim(), relation, false))
    });
    domain.into_iter().chain(listed)
}

/// The notes of the sample by slug, translated ones in place: the order the page lists relations in,
/// and the one its committed positions were laid out from. The vault walk puts `refund-review.md`
/// before `refund.md`. O(notes²), for a sample of a hundred or so.
fn documents_of(sample: &Sample<'_>) -> Result<Vec<LoadedDocument>, SampleRefusal> {
    let cache = DocumentCache::new();
    let mut documents = LoadedVault::load(&VaultRoot::open(sample.vault)?, &cache)?
        .documents()
        .to_vec();
    documents.sort_by(|one, other| one.slug().cmp(other.slug()));
    if let Some(folder) = sample.translation {
        let translated = LoadedVault::load(&VaultRoot::open(folder)?, &cache)?;
        for document in &mut documents {
            let own = translated
                .documents()
                .iter()
                .find(|own| own.slug() == document.slug());
            if let Some(own) = own {
                *document = own.clone();
            }
        }
    }
    Ok(documents)
}

/// The sample's graph as JSON.
pub(crate) fn answer(sample: &Sample<'_>) -> Result<Vec<u8>, SampleRefusal> {
    let documents = documents_of(sample)?;
    let mut stated: Vec<&LoadedDocument> = Vec::with_capacity(documents.len());
    let mut nodes: Vec<SampleNode> = Vec::with_capacity(documents.len());
    for document in &documents {
        if let Some(kind) = document.node_kind() {
            nodes.push(node_of(document, kind.trim(), sample.locale)?);
            stated.push(document);
        }
    }
    let mut ids: HashSet<&str> = HashSet::with_capacity(nodes.len());
    if let Some(repeated) = nodes.iter().find(|node| !ids.insert(&node.concept.id)) {
        return Err(SampleRefusal::RepeatedId(repeated.concept.id.to_string()));
    }
    if nodes
        .iter()
        .all(|node| node.concept.kind == ConceptKind::Other)
    {
        return Err(SampleRefusal::NoConcept(sample.vault.display().to_string()));
    }

    let names = ReferenceIndex::of_documents(stated.iter().copied());
    let id_by_slug: std::collections::HashMap<&str, &Arc<str>> = stated
        .iter()
        .zip(&nodes)
        .map(|(document, node)| (document.slug(), &node.concept.id))
        .collect();
    let mut relations: Vec<Relation> = Vec::new();
    let mut seen: HashSet<(Arc<str>, Arc<str>, RelationType)> = HashSet::new();
    for (document, node) in stated.iter().zip(&nodes) {
        for (reference, relation_type, names_its_parent) in references(document.frontmatter()) {
            let named = match names.lookup(reference) {
                Resolution::Named(slug, _) => id_by_slug.get(slug),
                Resolution::Ambiguous(..) | Resolution::Unnamed => None,
            };
            let other = *named.ok_or_else(|| SampleRefusal::UnknownReference {
                slug: document.slug().to_string(),
                reference: reference.to_string(),
            })?;
            let own = &node.concept.id;
            let (from, to) = if names_its_parent {
                (other, own)
            } else {
                (own, other)
            };
            if seen.insert((from.clone(), to.clone(), relation_type)) {
                relations.push(Relation {
                    from: from.clone(),
                    to: to.clone(),
                    relation_type,
                });
            }
        }
    }
    Ok(serde_json::to_vec(&sample_graph(&nodes, &relations))?)
}
