//! The concepts and relations the map reads, each concept with its place among the domains, kept
//! in step with the rows a saved file changes.
//!
//! A concept's place is its [`Home`]. A change settles only the homes it can move: those of the
//! concepts whose kind or containment changed, of what such a concept contains, and of the
//! elements of a capability that moved.
#![expect(
    clippy::indexing_slicing,
    reason = "a `Slot` is made by this graph from its own lists and is freed only once nothing names it"
)]

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use answer_format::utf16;
use serde::{Deserialize, Serialize};

use crate::domain_order::{Joined, order_domains};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum ConceptKind {
    Project,
    Domain,
    Capability,
    Element,
    /// A kind the map does not draw.
    Other,
}

impl ConceptKind {
    /// The kind a note's `kind:` names.
    pub fn named(name: &str) -> Self {
        match name {
            "project" => Self::Project,
            "domain" => Self::Domain,
            "capability" => Self::Capability,
            "element" => Self::Element,
            _ => Self::Other,
        }
    }
}

/// A concept of the folder: the name is the one the reader's language shows.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Concept {
    pub id: Arc<str>,
    pub name: Arc<str>,
    pub kind: ConceptKind,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Deserialize, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum RelationType {
    Contains,
    DependsOn,
    Describes,
    RelatedTo,
    IsA,
}

/// A relation of the folder. No two relations of a folder have the same ends and type.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Relation {
    pub from: Arc<str>,
    pub to: Arc<str>,
    pub relation_type: RelationType,
}

/// A run of a list that gives way: `removed` rows from `position` on leave and `rows` take their
/// place. Splices come in order and never overlap, and every position is the list's own from
/// before any of them.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Splice<Row> {
    pub position: usize,
    pub removed: usize,
    pub rows: Vec<Row>,
}

impl<Row> Splice<Row> {
    /// Every row of a list that was empty.
    fn whole(rows: Vec<Row>) -> Self {
        Self {
            position: 0,
            removed: 0,
            rows,
        }
    }
}

/// What a batch of saved files changes of the folder's two lists. A row that changed leaves and
/// arrives again under its id.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct GraphChange {
    pub concepts: Vec<Splice<Concept>>,
    pub relations: Vec<Splice<Relation>>,
}

/// A concept's or relation's place in the graph's own storage; it stays while the row does.
pub(crate) type Slot = usize;

/// Where the map puts a concept: the domain it belongs to, directly or through the capability that
/// contains it. Of two parents of a kind the first by id holds it, and an element a capability
/// contains is never a domain's own.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) enum Home {
    /// The map does not draw it.
    #[default]
    Off,
    Project,
    Domain,
    Capability {
        domain: Slot,
    },
    ElementOfCapability {
        capability: Slot,
        domain: Slot,
    },
    ElementOfDomain {
        domain: Slot,
    },
    /// A capability or element in no domain.
    Loose,
}

/// A list the graph keeps in id order.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum Members {
    Projects,
    Domains,
    Loose,
    Capabilities(Slot),
    Elements(Slot),
}

impl Home {
    fn members(self) -> Option<Members> {
        Some(match self {
            Home::Off => return None,
            Home::Project => Members::Projects,
            Home::Domain => Members::Domains,
            Home::Loose => Members::Loose,
            Home::Capability { domain } => Members::Capabilities(domain),
            Home::ElementOfCapability { capability, .. } => Members::Elements(capability),
            Home::ElementOfDomain { domain } => Members::Elements(domain),
        })
    }
}

#[derive(Debug, Default)]
pub(crate) struct HeldConcept {
    pub id: Arc<str>,
    pub name: Arc<str>,
    /// `None` when only a relation names it.
    kind: Option<ConceptKind>,
    /// The relations that start or end here.
    relations: Vec<Slot>,
    pub home: Home,
    /// A domain's capabilities.
    pub capabilities: Vec<Slot>,
    /// A capability's elements, or the elements a domain holds outside any capability.
    pub elements: Vec<Slot>,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct HeldRelation {
    pub from: Slot,
    pub to: Slot,
    pub relation_type: RelationType,
    held: bool,
}

/// The relations between two domains, `a` before `b` by id. Both counts are 0 when only
/// `related_to` joins them.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct HeldFlow {
    pub a: Slot,
    pub b: Slot,
    /// `depends_on` relations from `a`'s side to `b`'s, and back.
    pub ab: u32,
    pub ba: u32,
}

impl HeldFlow {
    pub fn total(self) -> u32 {
        self.ab + self.ba
    }
}

/// A folder's graph as the map reads it.
#[derive(Debug, Default)]
pub struct MapGraph {
    concepts: Vec<HeldConcept>,
    by_id: HashMap<Arc<str>, Slot>,
    free_concepts: Vec<Slot>,
    /// The folder's list of concepts.
    listed: Vec<Slot>,
    relations: Vec<HeldRelation>,
    free_relations: Vec<Slot>,
    /// The folder's list of relations.
    stated: Vec<Slot>,
    projects: Vec<Slot>,
    domains: Vec<Slot>,
    loose: Vec<Slot>,
    flows: Vec<HeldFlow>,
    domain_order: Vec<Slot>,
}

/// What one change has touched so far.
#[derive(Default)]
struct Touched {
    /// Each concept that left or arrived, with its kind from before; the first entry of a concept
    /// is the one from before the change.
    kinds: Vec<(Slot, Option<ConceptKind>)>,
    /// Concepts whose home may have moved.
    unsettled: Vec<Slot>,
    /// Concepts a relation left.
    parted: Vec<Slot>,
    /// Lists a concept left or joined, and the concepts that joined one.
    lists: HashSet<Members>,
    joined: Vec<(Members, Slot)>,
    /// A home moved, or a relation that a flow counts came or went.
    flows: bool,
    /// A domain came, went or changed its name.
    domains: bool,
}

/// `list` after every splice, its new items made by `item`. O(list + rows), and one move of the
/// tail for the single run most saves are.
fn splice<Row>(list: &mut Vec<Slot>, splices: Vec<Splice<Row>>, mut item: impl FnMut(Row) -> Slot) {
    if splices.len() == 1 {
        for run in splices {
            let end = run.position + run.removed;
            list.splice(run.position..end, run.rows.into_iter().map(&mut item));
        }
        return;
    }
    let before = std::mem::take(list);
    let mut kept_from = 0;
    for run in splices {
        list.extend_from_slice(&before[kept_from..run.position]);
        list.extend(run.rows.into_iter().map(&mut item));
        kept_from = run.position + run.removed;
    }
    list.extend_from_slice(&before[kept_from..]);
}

/// The items of `list` that `splices` remove.
fn leaving<Row>(list: &[Slot], splices: &[Splice<Row>]) -> Vec<Slot> {
    splices
        .iter()
        .flat_map(|run| &list[run.position..run.position + run.removed])
        .copied()
        .collect()
}

impl MapGraph {
    /// The graph of a whole folder. O(N log N + E) beside the order of its domains.
    pub fn new(concepts: Vec<Concept>, relations: Vec<Relation>) -> Self {
        let mut graph = Self::default();
        graph.concepts.reserve(concepts.len());
        graph.by_id.reserve(concepts.len());
        graph.relations.reserve(relations.len());
        graph.apply(GraphChange {
            concepts: vec![Splice::whole(concepts)],
            relations: vec![Splice::whole(relations)],
        });
        graph
    }

    /// Takes in what a batch of saved files changed; the graph is then the one [`Self::new`] makes
    /// of the folder's lists as they are now. O(changed rows, and the relations of the concepts
    /// they name or move); a change of what depends on what counts the flows again, O(E), and the
    /// domains are ordered again only when a flow or a domain's name changed.
    ///
    /// # Panics
    /// When a splice names a position its list does not have.
    pub fn apply(&mut self, change: GraphChange) {
        let mut touched = Touched::default();
        self.part_relations(leaving(&self.stated, &change.relations), &mut touched);
        for slot in leaving(&self.listed, &change.concepts) {
            touched.kinds.push((slot, self.concepts[slot].kind.take()));
        }
        let mut listed = std::mem::take(&mut self.listed);
        splice(&mut listed, change.concepts, |row| {
            self.list(row, &mut touched)
        });
        self.listed = listed;
        let mut stated = std::mem::take(&mut self.stated);
        splice(&mut stated, change.relations, |row| {
            self.state(row, &mut touched)
        });
        self.stated = stated;

        self.unsettle_changed_kinds(&mut touched);
        self.settle_homes(&mut touched);
        self.sort_members(&mut touched);
        self.free_unnamed(&touched);
        if touched.flows || touched.domains {
            let flows = self.counted_flows();
            if touched.domains || flows != self.flows {
                self.flows = flows;
                self.domain_order = self.order_of_domains(None);
            }
        }
    }

    /// The slot of `id`, a new one when nothing names it yet.
    fn slot_of(&mut self, id: &Arc<str>) -> Slot {
        if let Some(&slot) = self.by_id.get(id) {
            return slot;
        }
        let concept = HeldConcept {
            id: Arc::clone(id),
            ..HeldConcept::default()
        };
        let slot = match self.free_concepts.pop() {
            Some(slot) => {
                self.concepts[slot] = concept;
                slot
            }
            None => {
                self.concepts.push(concept);
                self.concepts.len() - 1
            }
        };
        self.by_id.insert(Arc::clone(id), slot);
        slot
    }

    fn list(&mut self, row: Concept, touched: &mut Touched) -> Slot {
        let slot = self.slot_of(&row.id);
        let concept = &mut self.concepts[slot];
        touched.kinds.push((slot, concept.kind));
        touched.domains |= row.kind == ConceptKind::Domain && concept.name != row.name;
        concept.kind = Some(row.kind);
        concept.name = row.name;
        slot
    }

    fn state(&mut self, row: Relation, touched: &mut Touched) -> Slot {
        let relation = HeldRelation {
            from: self.slot_of(&row.from),
            to: self.slot_of(&row.to),
            relation_type: row.relation_type,
            held: true,
        };
        let slot = match self.free_relations.pop() {
            Some(slot) => {
                self.relations[slot] = relation;
                slot
            }
            None => {
                self.relations.push(relation);
                self.relations.len() - 1
            }
        };
        self.concepts[relation.from].relations.push(slot);
        if relation.to != relation.from {
            self.concepts[relation.to].relations.push(slot);
        }
        self.note_relation(relation, touched);
        slot
    }

    fn note_relation(&self, relation: HeldRelation, touched: &mut Touched) {
        match relation.relation_type {
            RelationType::Contains => touched.unsettled.push(relation.to),
            RelationType::DependsOn | RelationType::RelatedTo => touched.flows = true,
            RelationType::Describes | RelationType::IsA => {}
        }
    }

    /// Takes relations out of both their ends. O(the relations of the ends), each end once.
    fn part_relations(&mut self, leaving: Vec<Slot>, touched: &mut Touched) {
        for &slot in &leaving {
            let relation = self.relations[slot];
            self.relations[slot].held = false;
            touched.parted.extend([relation.from, relation.to]);
            self.note_relation(relation, touched);
        }
        touched.parted.sort_unstable();
        touched.parted.dedup();
        for &end in &touched.parted {
            let held = &self.relations;
            self.concepts[end].relations.retain(|&slot| held[slot].held);
        }
        self.free_relations.extend(leaving);
    }

    /// A concept of another kind moves itself and what it contains.
    fn unsettle_changed_kinds(&self, touched: &mut Touched) {
        // Stable, so the entry from before the change stays a concept's first.
        touched.kinds.sort_by_key(|&(slot, _)| slot);
        touched.kinds.dedup_by_key(|&mut (slot, _)| slot);
        for &(slot, before) in &touched.kinds {
            if self.concepts[slot].kind == before {
                continue;
            }
            touched.unsettled.push(slot);
            touched.unsettled.extend(self.contained_by(slot));
        }
    }

    fn contained_by(&self, slot: Slot) -> impl Iterator<Item = Slot> + '_ {
        self.concepts[slot]
            .relations
            .iter()
            .map(|&relation| self.relations[relation])
            .filter(move |relation| {
                relation.relation_type == RelationType::Contains && relation.from == slot
            })
            .map(|relation| relation.to)
    }

    /// The first concept of `kind`, by id, that contains `slot`. O(the concept's relations).
    fn parent(&self, slot: Slot, kind: ConceptKind) -> Option<Slot> {
        self.concepts[slot]
            .relations
            .iter()
            .map(|&relation| self.relations[relation])
            .filter(|relation| {
                relation.relation_type == RelationType::Contains
                    && relation.to == slot
                    && relation.from != slot
                    && self.concepts[relation.from].kind == Some(kind)
            })
            .map(|relation| relation.from)
            .min_by(|&one, &other| self.by_id_order(one, other))
    }

    fn by_id_order(&self, one: Slot, other: Slot) -> std::cmp::Ordering {
        utf16::compare(&self.concepts[one].id, &self.concepts[other].id)
    }

    /// Where `slot` belongs now; an element reads its capability's home, so capabilities settle
    /// first.
    fn home_of(&self, slot: Slot) -> Home {
        match self.concepts[slot].kind {
            None | Some(ConceptKind::Other) => Home::Off,
            Some(ConceptKind::Project) => Home::Project,
            Some(ConceptKind::Domain) => Home::Domain,
            Some(ConceptKind::Capability) => match self.parent(slot, ConceptKind::Domain) {
                Some(domain) => Home::Capability { domain },
                None => Home::Loose,
            },
            Some(ConceptKind::Element) => match self.parent(slot, ConceptKind::Capability) {
                Some(capability) => match self.concepts[capability].home {
                    Home::Capability { domain } => Home::ElementOfCapability { capability, domain },
                    _ => Home::Loose,
                },
                None => match self.parent(slot, ConceptKind::Domain) {
                    Some(domain) => Home::ElementOfDomain { domain },
                    None => Home::Loose,
                },
            },
        }
    }

    fn settle_homes(&mut self, touched: &mut Touched) {
        let is_element =
            |graph: &Self, slot: Slot| graph.concepts[slot].kind == Some(ConceptKind::Element);
        let mut unsettled = std::mem::take(&mut touched.unsettled);
        unsettled.sort_unstable();
        unsettled.dedup();
        let (mut elements, others): (Vec<Slot>, Vec<Slot>) = unsettled
            .into_iter()
            .partition(|&slot| is_element(self, slot));
        for slot in others {
            if self.settle(slot, touched) {
                elements.extend(
                    self.contained_by(slot)
                        .filter(|&member| is_element(self, member)),
                );
            }
        }
        elements.sort_unstable();
        elements.dedup();
        for slot in elements {
            self.settle(slot, touched);
        }
    }

    /// Gives a concept the home it has now; whether it moved.
    fn settle(&mut self, slot: Slot, touched: &mut Touched) -> bool {
        let before = self.concepts[slot].home;
        let after = self.home_of(slot);
        if before == after {
            return false;
        }
        self.concepts[slot].home = after;
        touched.flows = true;
        touched.domains |= before == Home::Domain || after == Home::Domain;
        touched.lists.extend(before.members());
        if let Some(members) = after.members() {
            touched.lists.insert(members);
            touched.joined.push((members, slot));
        }
        true
    }

    fn members_mut(&mut self, members: Members) -> &mut Vec<Slot> {
        match members {
            Members::Projects => &mut self.projects,
            Members::Domains => &mut self.domains,
            Members::Loose => &mut self.loose,
            Members::Capabilities(domain) => &mut self.concepts[domain].capabilities,
            Members::Elements(parent) => &mut self.concepts[parent].elements,
        }
    }

    /// Puts each list a concept left or joined in id order again. O(k log k) for lists of k.
    fn sort_members(&mut self, touched: &mut Touched) {
        for &members in &touched.lists {
            let mut list = std::mem::take(self.members_mut(members));
            list.retain(|&slot| self.concepts[slot].home.members() == Some(members));
            *self.members_mut(members) = list;
        }
        for (members, slot) in touched.joined.drain(..) {
            self.members_mut(members).push(slot);
        }
        for &members in &touched.lists {
            let mut list = std::mem::take(self.members_mut(members));
            list.sort_by(|&one, &other| self.by_id_order(one, other));
            list.dedup();
            *self.members_mut(members) = list;
        }
    }

    /// Frees the concepts that no list and no relation names any more.
    fn free_unnamed(&mut self, touched: &Touched) {
        for slot in touched
            .kinds
            .iter()
            .map(|&(slot, _)| slot)
            .chain(touched.parted.iter().copied())
        {
            let concept = &self.concepts[slot];
            if concept.kind.is_some() || !concept.relations.is_empty() {
                continue;
            }
            // A concept both lists touched is freed once: its id leaves with it.
            if self.by_id.get(&concept.id) == Some(&slot) {
                self.by_id.remove(&concept.id);
                self.concepts[slot] = HeldConcept::default();
                self.free_concepts.push(slot);
            }
        }
    }

    /// The relations between two concepts the map draws, in the folder's order. O(E).
    pub(crate) fn drawn_relations(&self) -> impl Iterator<Item = HeldRelation> + '_ {
        self.stated
            .iter()
            .map(|&slot| self.relations[slot])
            .filter(|relation| {
                relation.from != relation.to
                    && self.concepts[relation.from].home != Home::Off
                    && self.concepts[relation.to].home != Home::Off
            })
    }

    /// The domain a concept is, or is in.
    pub(crate) fn domain_of(&self, slot: Slot) -> Option<Slot> {
        match self.concepts[slot].home {
            Home::Domain => Some(slot),
            Home::Capability { domain }
            | Home::ElementOfCapability { domain, .. }
            | Home::ElementOfDomain { domain } => Some(domain),
            Home::Off | Home::Project | Home::Loose => None,
        }
    }

    /// The capability a concept is, or is in, when a domain holds it.
    pub(crate) fn capability_of(&self, slot: Slot) -> Option<Slot> {
        match self.concepts[slot].home {
            Home::Capability { .. } => Some(slot),
            Home::ElementOfCapability { capability, .. } => Some(capability),
            _ => None,
        }
    }

    /// The flows between domains, the fullest first, then by id. O(E + F log F).
    fn counted_flows(&self) -> Vec<HeldFlow> {
        let mut flows: HashMap<(Slot, Slot), HeldFlow> = HashMap::new();
        for relation in self.drawn_relations() {
            let depends = match relation.relation_type {
                RelationType::DependsOn => true,
                RelationType::RelatedTo => false,
                _ => continue,
            };
            let (Some(from), Some(to)) =
                (self.domain_of(relation.from), self.domain_of(relation.to))
            else {
                continue;
            };
            if from == to {
                continue;
            }
            let forward = self.by_id_order(from, to).is_lt();
            let (a, b) = if forward { (from, to) } else { (to, from) };
            let flow = flows
                .entry((a, b))
                .or_insert(HeldFlow { a, b, ab: 0, ba: 0 });
            match (depends, forward) {
                (true, true) => flow.ab += 1,
                (true, false) => flow.ba += 1,
                (false, _) => {}
            }
        }
        let mut flows: Vec<HeldFlow> = flows.into_values().collect();
        flows.sort_by(|one, other| {
            (other.total().cmp(&one.total()))
                .then_with(|| self.by_id_order(one.a, other.a))
                .then_with(|| self.by_id_order(one.b, other.b))
        });
        flows
    }

    fn order_of_domains(&self, previous: Option<&[usize]>) -> Vec<Slot> {
        let place: HashMap<Slot, usize> = self
            .domains
            .iter()
            .enumerate()
            .map(|(place, &slot)| (slot, place))
            .collect();
        let names: Vec<&str> = self
            .domains
            .iter()
            .map(|&slot| &*self.concepts[slot].name)
            .collect();
        let joined: Vec<Joined> = self
            .flows
            .iter()
            .map(|flow| Joined {
                a: place[&flow.a],
                b: place[&flow.b],
                total: flow.total(),
            })
            .collect();
        order_domains(&names, &joined, previous)
            .into_iter()
            .map(|place| self.domains[place])
            .collect()
    }

    /// The order the domains stand in round the circle for a map that already showed `previous`:
    /// that order, its missing domains put in, until another is clearly better. Ids the folder no
    /// longer has are left out. O(n log n + P log P) beside the bounded search.
    pub fn domain_order_after(&self, previous: &[&str]) -> Vec<&str> {
        let kept: Vec<usize> = previous
            .iter()
            .filter_map(|id| {
                self.domains
                    .binary_search_by(|&slot| utf16::compare(&self.concepts[slot].id, id))
                    .ok()
            })
            .collect();
        self.order_of_domains((!previous.is_empty()).then_some(kept.as_slice()))
            .into_iter()
            .map(|slot| &*self.concepts[slot].id)
            .collect()
    }

    pub(crate) fn concept(&self, slot: Slot) -> &HeldConcept {
        &self.concepts[slot]
    }

    pub(crate) fn project(&self) -> Option<Slot> {
        self.projects.first().copied()
    }

    pub(crate) fn domains(&self) -> &[Slot] {
        &self.domains
    }

    pub(crate) fn loose(&self) -> &[Slot] {
        &self.loose
    }

    pub(crate) fn flows(&self) -> &[HeldFlow] {
        &self.flows
    }

    pub(crate) fn domain_order(&self) -> &[Slot] {
        &self.domain_order
    }
}
