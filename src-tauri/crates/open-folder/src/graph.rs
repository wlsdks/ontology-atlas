//! The graph the notes state: a concept for each note that names its `kind` and for each name a
//! relation uses that no note defines, and one relation per pair and type. `ontology-graph` compiles
//! what agents read.

use std::borrow::Cow;
use std::collections::hash_map::Entry;
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, LazyLock};

use answer_format::whitespace::trim;
use indexmap::IndexMap;
use rayon::prelude::*;
use vault_document::frontmatter::{Frontmatter, Scalar, Value};

use crate::concept_name::{code_path_name, display_title, slug_characters, slugify_name};
use crate::holders::{Holding, holders};
use crate::rows::{ConceptRow, DocumentRow, FolderCensus, RelationRow, RelationType};
use vault_document::{Names, ReferenceIndex, tail_of};

/// The frontmatter keys a note's relations are read from, with the notes on why.
const RELATION_KEYS: [&str; 11] = [
    "domain",
    "domains",
    "capabilities",
    "elements",
    "contains",
    "relates",
    "describes",
    "dependencies",
    "depends_on",
    "broader",
    "relation_notes",
];

#[derive(Debug, Clone, Default)]
pub(crate) struct Graph {
    pub concepts: Arc<Vec<Arc<ConceptRow>>>,
    pub relations: Arc<Vec<Arc<RelationRow>>>,
    pub census: Arc<FolderCensus>,
    /// Per note, the position of its own concept. `None` for a whole graph whose notes do not
    /// each have their own, where a single concept cannot be replaced.
    own_concepts: Option<Arc<Vec<Option<u32>>>>,
}

/// Which names a graph shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Scope {
    Whole,
    /// Of a folder still being read: a name no note defines yet may get its note with the next
    /// rows, so neither it nor a relation to it is shown.
    Arriving,
}

impl Graph {
    /// O(notes + relations) hash lookups, plus for each project the concepts it contains.
    pub fn of(notes: &[Arc<DocumentRow>], scope: Scope) -> Self {
        let mut assembly = Assembly::of_notes(notes);
        assembly.relate(notes, scope);
        assembly.finish()
    }

    /// The graph after the notes at `changed` were replaced, when none of them changes more than
    /// its own concept: O(concepts) pointers copied and O(changed) rows made. `None` asks for
    /// [`Graph::of`].
    pub fn with_own_concepts(
        &self,
        notes: &[Arc<DocumentRow>],
        changed: &[(usize, Arc<DocumentRow>)],
    ) -> Option<Self> {
        let own_concepts = self.own_concepts.as_ref()?;
        let mut concepts: Option<Vec<Arc<ConceptRow>>> = None;
        for (at, before) in changed {
            let note = notes.get(*at)?;
            if !has_same_shape(before, note) {
                return None;
            }
            let Some(position) = own_concepts.get(*at).copied().flatten() else {
                continue;
            };
            let held = self.concepts.get(position as usize)?;
            let row = ConceptRow {
                id: held.id.clone(),
                project_ids: held.project_ids.clone(),
                ..own_concept(note)?
            };
            if **held != row {
                let concepts = concepts.get_or_insert_with(|| self.concepts.to_vec());
                *concepts.get_mut(position as usize)? = Arc::new(row);
            }
        }
        Some(Self {
            concepts: concepts.map_or_else(|| self.concepts.clone(), Arc::new),
            ..self.clone()
        })
    }
}

/// Whether the notes differ only in what their own concepts say: the same id, aliases, relations
/// and reasons.
fn has_same_shape(before: &DocumentRow, after: &DocumentRow) -> bool {
    let (old, new) = (&before.frontmatter, &after.frontmatter);
    kind_of(old) == kind_of(new)
        && (kind_of(new).is_none()
            || (old.get("slug") == new.get("slug")
                && RELATION_KEYS.iter().all(|key| old.get(key) == new.get(key))))
}

/// The trimmed `kind`, when the note names one.
pub(crate) fn kind_of(frontmatter: &Frontmatter) -> Option<&str> {
    frontmatter
        .text("kind")
        .map(trim)
        .filter(|kind| !kind.is_empty())
}

/// The concept a note with a kind is, in no project yet.
fn own_concept(note: &DocumentRow) -> Option<ConceptRow> {
    let frontmatter = &note.frontmatter;
    let kind = kind_of(frontmatter)?;
    let title = Some(trim(&note.title))
        .filter(|title| !title.is_empty())
        .unwrap_or_else(|| tail_of(&note.slug));
    // A project is named by its frontmatter slug, the name its card and its links use; every
    // other kind by its file, which references point at.
    let name = frontmatter
        .text("slug")
        .map(trim)
        .filter(|slug| kind == "project" && !slug.is_empty())
        .unwrap_or_else(|| {
            Some(tail_of(&note.slug))
                .filter(|t| !t.is_empty())
                .unwrap_or(&note.slug)
        });
    let stated = display_title(Some(frontmatter), title);
    let readable = (kind == "element" && stated == title)
        .then(|| code_path_name(title))
        .flatten();
    let display = readable.as_deref().unwrap_or(stated);
    let description = note
        .description
        .as_deref()
        .map(trim)
        .filter(|description| !description.is_empty());
    Some(ConceptRow {
        id: format!("{kind}:{name}").into(),
        display: (display != title).then(|| display.into()),
        display_locales: display_locales(frontmatter),
        title: shared(title, &note.title),
        kind: shared_kind(kind),
        project_ids: Vec::new(),
        source: note.slug.clone(),
        has_own_document: true,
        summary: match description {
            Some(written) => note
                .description
                .as_ref()
                .map(|whole| shared(written, whole)),
            None => note.definition_preview.clone(),
        },
        summary_unread: note.definition_unread.filter(|_| description.is_none()),
        reference: None,
        created_by: frontmatter.text("created_by").map(trim).map(Arc::from),
    })
}

/// The kinds a folder is made of, one copy of each for every concept.
fn shared_kind(kind: &str) -> Arc<str> {
    static KNOWN: LazyLock<[Arc<str>; 6]> = LazyLock::new(|| {
        [
            "project",
            "domain",
            "capability",
            "element",
            "document",
            "unknown",
        ]
        .map(Arc::from)
    });
    KNOWN
        .iter()
        .find(|known| ***known == *kind)
        .map_or_else(|| kind.into(), Arc::clone)
}

/// `whole` where `part` is all of it, so a row repeats no string it can share.
fn shared(part: &str, whole: &Arc<str>) -> Arc<str> {
    if part.len() == whole.len() {
        whole.clone()
    } else {
        part.into()
    }
}

fn display_locales(frontmatter: &Frontmatter) -> Option<IndexMap<String, Arc<str>>> {
    let names: IndexMap<String, Arc<str>> = readable_locale_names(frontmatter)
        .map(|(locale, name)| (locale.to_string(), name.into()))
        .collect();
    (!names.is_empty()).then_some(names)
}

/// [`locale_names`] without a name whose text is broken: UTF-8 read as Latin-1 leaves C1 controls,
/// and a decoder leaves U+FFFD.
pub(crate) fn readable_locale_names(
    frontmatter: &Frontmatter,
) -> impl Iterator<Item = (&str, &str)> {
    let is_broken = |character| matches!(character, '\u{80}'..='\u{9f}' | '\u{fffd}');
    locale_names(frontmatter).filter(move |(_, name)| !name.contains(is_broken))
}

/// Every nonblank `display_<locale>` value, trimmed, by its two-letter locale.
pub(crate) fn locale_names(frontmatter: &Frontmatter) -> impl Iterator<Item = (&str, &str)> {
    frontmatter.iter().filter_map(|(key, value)| {
        let locale = key.as_str().strip_prefix("display_")?;
        let name = trim(value.as_text()?);
        (locale.len() == 2
            && locale.bytes().all(|byte| byte.is_ascii_lowercase())
            && !name.is_empty())
        .then_some((locale, name))
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum RelationKey {
    Domain,
    Domains,
    Capabilities,
    Elements,
    Contains,
    Relates,
    Describes,
    Dependencies,
    Broader,
}

/// The keys in the order a note's relations are listed; `depends_on` is another spelling of
/// `dependencies`.
const LIST_KEYS: [(&str, RelationKey); 9] = [
    ("domains", RelationKey::Domains),
    ("capabilities", RelationKey::Capabilities),
    ("elements", RelationKey::Elements),
    ("contains", RelationKey::Contains),
    ("relates", RelationKey::Relates),
    ("describes", RelationKey::Describes),
    ("dependencies", RelationKey::Dependencies),
    ("depends_on", RelationKey::Dependencies),
    ("broader", RelationKey::Broader),
];

impl RelationKey {
    fn relation_type(self) -> RelationType {
        match self {
            Self::Domain | Self::Domains | Self::Capabilities | Self::Elements | Self::Contains => {
                RelationType::Contains
            }
            Self::Relates => RelationType::RelatedTo,
            Self::Describes => RelationType::Describes,
            Self::Dependencies => RelationType::DependsOn,
            Self::Broader => RelationType::IsA,
        }
    }

    /// The one kind this key names.
    fn kind(self) -> Option<&'static str> {
        match self {
            Self::Domain | Self::Domains => Some("domain"),
            Self::Capabilities => Some("capability"),
            Self::Elements => Some("element"),
            _ => None,
        }
    }

    /// Whether a name with no letter to make an id of may still be another note's alias.
    fn may_have_no_id(self) -> bool {
        matches!(self, Self::Domains | Self::Relates | Self::Describes)
    }
}

/// The relations a note states, in the order the graph lists them. A relation key holds a list:
/// a scalar there is diagnosed by the parser and draws nothing.
fn references(frontmatter: &Frontmatter) -> impl Iterator<Item = (RelationKey, &str)> {
    let domain = frontmatter
        .text("domain")
        .map(|domain| (RelationKey::Domain, domain));
    let lists = LIST_KEYS.iter().flat_map(|(name, key)| {
        frontmatter
            .list(name)
            .unwrap_or_default()
            .iter()
            .map(|reference| (*key, reference.as_str()))
    });
    domain
        .into_iter()
        .chain(lists)
        .filter(|(_, reference)| !trim(reference).is_empty())
}

/// A reference that names its kind by a folder: `domains/payments`.
struct FolderReference<'a> {
    kind: &'static str,
    name: String,
    title: &'a str,
}

fn folder_reference(reference: &str) -> Option<FolderReference<'_>> {
    let (folder, rest) = trim(reference).split_once('/')?;
    let kind = match folder {
        "projects" => "project",
        "domains" => "domain",
        "capabilities" => "capability",
        "elements" => "element",
        "documents" => "document",
        _ => return None,
    };
    let name = slugify_name(rest);
    (!name.is_empty()).then(|| FolderReference {
        kind,
        name,
        title: trim(rest),
    })
}

/// The id of a concept only `reference` names, from a note of `note_kind`; `None` when the name
/// holds nothing an id could be made of.
fn id_of_reference(key: RelationKey, reference: &str, note_kind: &str) -> Option<String> {
    let in_folder = folder_reference(reference)
        .filter(|found| key.kind().is_none_or(|kind| kind == found.kind));
    if let Some(FolderReference { kind, name, .. }) = in_folder {
        return Some(format!("{kind}:{name}"));
    }
    let name = slugify_name(reference);
    let kind = key.kind().unwrap_or(match key {
        RelationKey::Dependencies | RelationKey::Broader => note_kind,
        _ => "unknown",
    });
    (!name.is_empty()).then(|| format!("{kind}:{name}"))
}

/// The concept `id` a relation of `note` names and no note defines.
fn named_concept(
    key: RelationKey,
    reference: &str,
    id: Arc<str>,
    note: &DocumentRow,
) -> ConceptRow {
    let in_folder = folder_reference(reference)
        .filter(|found| key.kind().is_none_or(|kind| kind == found.kind));
    let kind = key.kind().unwrap_or_else(|| match (key, &in_folder) {
        (RelationKey::Relates, _) => "unknown",
        (_, Some(found)) => found.kind,
        (RelationKey::Dependencies | RelationKey::Broader, None) => {
            kind_of(&note.frontmatter).unwrap_or_default()
        }
        _ => "unknown",
    });
    let title = match &in_folder {
        Some(found) if key != RelationKey::Relates => found.title,
        _ if key == RelationKey::Domain => trim(reference),
        _ => reference,
    };
    let readable = (key == RelationKey::Elements)
        .then(|| code_path_name(reference))
        .flatten();
    let display = readable
        .as_deref()
        .unwrap_or_else(|| display_title(None, title));
    ConceptRow {
        id,
        title: title.into(),
        display: (display != title).then(|| display.into()),
        display_locales: None,
        kind: shared_kind(kind),
        project_ids: Vec::new(),
        source: note.slug.clone(),
        has_own_document: false,
        summary: None,
        summary_unread: None,
        reference: Some(trim(reference).into()),
        created_by: None,
    }
}

/// Whether `reference` spells the name in the concept id `id`: whole, by its last part, or either
/// as a title.
fn spells_the_name_of(reference: &str, id: &str) -> bool {
    let name = id.rsplit(':').next().unwrap_or(id);
    let last = tail_of(reference);
    reference == name
        || last == name
        || slug_characters(reference).eq(name.chars())
        || (!last.is_empty() && slug_characters(last).eq(name.chars()))
}

/// One relation as a note states it.
struct Stated<'a> {
    key: RelationKey,
    reference: &'a str,
    target: Target,
    label: Option<&'a str>,
}

enum Target {
    /// The concept of the note that goes by this name.
    Concept(u32),
    /// The id of a name no note goes by.
    Named(Arc<str>),
}

struct Assembly<'a> {
    concepts: Vec<ConceptRow>,
    by_id: HashMap<Arc<str>, u32>,
    /// The notes that have a concept, by every name a reference may give them.
    names: ReferenceIndex<'a, u32>,
    own_concepts: Vec<Option<u32>>,
    each_note_has_its_concept: bool,
    relations: Vec<RelationRow>,
    /// Who contains whom, in the order the relations are listed.
    contains: Vec<(u32, u32)>,
    /// What each concept's own `domain:` names.
    own_domain: Vec<Option<u32>>,
    census: FolderCensus,
}

impl<'a> Assembly<'a> {
    /// Every note's own concept, before any relation, so a reference finds the note it names and
    /// makes no second concept.
    fn of_notes(notes: &'a [Arc<DocumentRow>]) -> Self {
        let mut assembly = Self {
            concepts: Vec::with_capacity(notes.len()),
            by_id: HashMap::with_capacity(notes.len()),
            names: ReferenceIndex::of_names([]),
            own_concepts: Vec::with_capacity(notes.len()),
            each_note_has_its_concept: true,
            relations: Vec::new(),
            contains: Vec::new(),
            own_domain: Vec::new(),
            census: FolderCensus::default(),
        };
        let own: Vec<Option<ConceptRow>> = notes.par_iter().map(|note| own_concept(note)).collect();
        for (note, concept) in notes.iter().zip(own) {
            let position = concept.map(|concept| assembly.add_own(note, concept));
            assembly.own_concepts.push(position);
        }
        let concepts = notes.iter().zip(&assembly.own_concepts);
        assembly.names = ReferenceIndex::of_names(concepts.filter_map(|(note, position)| {
            Some(Names {
                slug: Cow::Borrowed(&*note.slug),
                declared: note.frontmatter.text("slug").map(Cow::Borrowed),
                target: (*position)?,
            })
        }));
        assembly
    }

    fn add_own(&mut self, note: &'a DocumentRow, mut concept: ConceptRow) -> u32 {
        // Two notes of one kind and file name: the later is named by its whole path.
        if self.by_id.contains_key(&concept.id) {
            concept.id = format!("{}:{}", concept.kind, note.slug).into();
        }
        *self
            .census
            .source_kind_counts
            .entry(concept.kind.clone())
            .or_default() += 1;
        self.census.source_concept_count += 1;
        match self.by_id.get(&concept.id).copied() {
            Some(taken) => {
                self.each_note_has_its_concept = false;
                if let Some(held) = self.concepts.get_mut(taken as usize) {
                    *held = concept;
                }
                taken
            }
            None => self.push(concept),
        }
    }

    fn push(&mut self, concept: ConceptRow) -> u32 {
        let position = u32::try_from(self.concepts.len()).unwrap_or(u32::MAX);
        self.by_id.insert(concept.id.clone(), position);
        self.concepts.push(concept);
        self.own_domain.push(None);
        position
    }

    /// The relations `note` states and the concept each names, as far as the notes alone tell.
    fn stated_by<'n>(&self, at: usize, note: &'n DocumentRow) -> Vec<Stated<'n>> {
        let own = self.own_concepts.get(at).copied().flatten();
        let (Some(_), Some(kind)) = (own, kind_of(&note.frontmatter)) else {
            return Vec::new();
        };
        let reasons = note
            .frontmatter
            .get("relation_notes")
            .and_then(Value::as_map);
        references(&note.frontmatter)
            .filter_map(|(key, reference)| {
                let target = self.target(key, reference, kind)?;
                let label = reasons.and_then(|reasons| self.reason(reasons, reference, &target));
                Some(Stated {
                    key,
                    reference,
                    target,
                    label,
                })
            })
            .collect()
    }

    fn relate(&mut self, notes: &[Arc<DocumentRow>], scope: Scope) {
        let stated: Vec<Vec<Stated<'_>>> = notes
            .par_iter()
            .enumerate()
            .map(|(at, note)| self.stated_by(at, note))
            .collect();
        let mut listed: HashMap<(u32, u32, RelationType), usize> =
            HashMap::with_capacity(stated.iter().map(Vec::len).sum());
        let mut depended_on: HashSet<u32> = HashSet::new();
        for ((note, own), stated) in notes.iter().zip(self.own_concepts.clone()).zip(stated) {
            let Some(own) = own else { continue };
            depended_on.clear();
            for Stated {
                key,
                reference,
                target,
                label,
            } in stated
            {
                let target = match target {
                    Target::Concept(position) => position,
                    Target::Named(id) => match self.by_id.get(&id) {
                        Some(position) => *position,
                        None if scope == Scope::Arriving => continue,
                        None => self.push(named_concept(key, reference, id, note)),
                    },
                };
                if key == RelationKey::Dependencies && !depended_on.insert(target) {
                    continue;
                }
                // `domain: X` puts the note under X, so X contains it.
                let (from, to) = match key {
                    RelationKey::Domain => {
                        if let Some(domain) = self.own_domain.get_mut(own as usize) {
                            *domain = Some(target);
                        }
                        (target, own)
                    }
                    _ => (own, target),
                };
                self.list(&mut listed, (from, to, key.relation_type()), label, note);
            }
        }
    }

    /// Adds the relation, unless it is listed: of two that state it, the first that says why is
    /// kept.
    fn list(
        &mut self,
        listed: &mut HashMap<(u32, u32, RelationType), usize>,
        relation: (u32, u32, RelationType),
        label: Option<&str>,
        note: &DocumentRow,
    ) {
        let (from, to, relation_type) = relation;
        let (Some(from_id), Some(to_id)) = (self.id_at(from), self.id_at(to)) else {
            return;
        };
        let row = RelationRow {
            from: from_id,
            to: to_id,
            relation_type,
            label: label.map(Arc::from),
            source: note.slug.clone(),
            listed_only: None,
        };
        match listed.entry(relation) {
            Entry::Occupied(held) => {
                if let Some(held) = self.relations.get_mut(*held.get())
                    && held.label.is_none()
                    && row.label.is_some()
                {
                    *held = row;
                }
            }
            Entry::Vacant(place) => {
                place.insert(self.relations.len());
                self.relations.push(row);
                if relation_type == RelationType::Contains {
                    self.contains.push((from, to));
                }
            }
        }
    }

    /// Marks each containment whose concept sits under another one. O(E log E).
    fn mark_listed_only(&mut self) {
        let kinds: Vec<Holding> = self
            .concepts
            .iter()
            .map(|concept| Holding::of(&concept.kind))
            .collect();
        let holders = holders(&kinds, &self.contains, &self.own_domain);
        let contains = self
            .relations
            .iter_mut()
            .filter(|relation| relation.relation_type == RelationType::Contains);
        for (relation, &(from, to)) in contains.zip(&self.contains) {
            let holds = holders.get(to as usize) == Some(&Some(from));
            relation.listed_only = (!holds).then_some(true);
        }
    }

    fn id_at(&self, position: u32) -> Option<Arc<str>> {
        self.concepts
            .get(position as usize)
            .map(|concept| concept.id.clone())
    }

    /// Why a note relates to `target`, which it writes as `reference`, from its `relation_notes`: the
    /// note under the same name, else under another that means the same concept. A name that means
    /// another concept is never taken for it.
    fn reason<'n>(
        &self,
        notes: &'n IndexMap<String, Scalar>,
        reference: &str,
        target: &Target,
    ) -> Option<&'n str> {
        let said = |why: &'n Scalar| match why {
            Scalar::Text(why) => Some(trim(why)).filter(|why| !why.is_empty()),
            _ => None,
        };
        if let Some(why) = notes.get(trim(reference)).and_then(said) {
            return Some(why);
        }
        notes.iter().find_map(|(name, why)| {
            let means_it = match (self.names.resolve(name), target) {
                (Some(named), Target::Concept(position)) => named == *position,
                (Some(_), Target::Named(_)) => false,
                (None, Target::Concept(position)) => self
                    .id_at(*position)
                    .is_some_and(|id| spells_the_name_of(name, &id)),
                (None, Target::Named(id)) => spells_the_name_of(name, id),
            };
            means_it.then_some(why).and_then(said)
        })
    }

    /// `None` for a name that could be nobody's.
    fn target(&self, key: RelationKey, reference: &str, note_kind: &str) -> Option<Target> {
        if let Some(position) = self.names.resolve(reference) {
            return (key.may_have_no_id() || slug_characters(reference).next().is_some())
                .then_some(Target::Concept(position));
        }
        id_of_reference(key, reference, note_kind).map(|id| Target::Named(id.into()))
    }

    /// The names of the projects that contain each concept, through any number of steps: O(P)
    /// walks of what a project contains, each step once.
    fn add_projects(&mut self) {
        let projects: Vec<(u32, Arc<str>)> = (0u32..)
            .zip(&self.concepts)
            .filter(|(_, concept)| &*concept.kind == "project")
            .map(|(at, concept)| {
                let name = concept.id.strip_prefix("project:").unwrap_or(&concept.id);
                (at, name.into())
            })
            .collect();
        if projects.is_empty() {
            return;
        }
        // Children of a concept lie together: sorted by parent, kept in order.
        self.contains.sort_by_key(|(from, _)| *from);
        let children_of = |parent: u32| {
            let from = self.contains.partition_point(|(from, _)| *from < parent);
            self.contains
                .get(from..)
                .unwrap_or_default()
                .iter()
                .take_while(move |(from, _)| *from == parent)
                .map(|(_, to)| *to)
        };
        // The last walk that met each concept, counted from 1.
        let mut met = vec![0usize; self.concepts.len()];
        let mut queue: Vec<u32> = Vec::new();
        for (walk, (project, name)) in (1..).zip(&projects) {
            queue.clear();
            queue.push(*project);
            if let Some(met) = met.get_mut(*project as usize) {
                *met = walk;
            }
            while let Some(parent) = queue.pop() {
                for child in children_of(parent) {
                    let (Some(met), Some(concept)) = (
                        met.get_mut(child as usize),
                        self.concepts.get_mut(child as usize),
                    ) else {
                        continue;
                    };
                    if std::mem::replace(met, walk) != walk {
                        queue.push(child);
                        concept.project_ids.push(name.clone());
                    }
                }
            }
        }
    }

    fn finish(mut self) -> Graph {
        self.mark_listed_only();
        self.add_projects();
        Graph {
            concepts: Arc::new(self.concepts.into_iter().map(Arc::new).collect()),
            relations: Arc::new(self.relations.into_iter().map(Arc::new).collect()),
            census: Arc::new(self.census),
            own_concepts: self
                .each_note_has_its_concept
                .then(|| Arc::new(self.own_concepts)),
        }
    }
}
