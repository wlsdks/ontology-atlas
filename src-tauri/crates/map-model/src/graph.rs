//! The concepts and relations the map reads, each concept with its place among the domains, kept
//! in step with the rows a saved file changes.
//!
//! The folder says which concept holds each one (`open_folder::RelationRow::listed_only`); the map
//! reads a concept's [`Home`] off the chain of holders above it. A change settles only the homes it
//! can move: those of the concepts whose kind or holder changed, and of everything below them.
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
#[serde(rename_all = "snake_case")]
pub enum RelationType {
    /// `from` holds `to`: `to` sits under it and nowhere else.
    Contains,
    /// `from` lists `to`, which another concept holds.
    Lists,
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

/// Where the map puts a concept: in the nearest domain above it, an element in the nearest
/// capability on the way.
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
            Self::Off => return None,
            Self::Project => Members::Projects,
            Self::Domain => Members::Domains,
            Self::Loose => Members::Loose,
            Self::Capability { domain } => Members::Capabilities(domain),
            Self::ElementOfCapability { capability, .. } => Members::Elements(capability),
            Self::ElementOfDomain { domain } => Members::Elements(domain),
        })
    }
}

/// The nearest domain at or above a concept, and the nearest capability on the way to it.
#[derive(Clone, Copy, Debug, Default)]
struct Seat {
    domain: Option<Slot>,
    capability: Option<Slot>,
}

#[derive(Debug, Default)]
pub(crate) struct HeldConcept {
    pub id: Arc<str>,
    pub name: Arc<str>,
    /// `None` when only a relation names it.
    kind: Option<ConceptKind>,
    /// The relations that start or end here.
    relations: Vec<Slot>,
    seat: Seat,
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

/// A project and the domains it holds.
#[derive(Clone, Debug)]
pub(crate) struct ProjectGround {
    pub project: Slot,
    /// In their order round the project.
    pub domains: Vec<Slot>,
    /// Its domains and everything in them.
    pub concepts: usize,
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
            self.state(&row, &mut touched)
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
        let slot = if let Some(slot) = self.free_concepts.pop() {
            self.concepts[slot] = concept;
            slot
        } else {
            self.concepts.push(concept);
            self.concepts.len() - 1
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

    fn state(&mut self, row: &Relation, touched: &mut Touched) -> Slot {
        let relation = HeldRelation {
            from: self.slot_of(&row.from),
            to: self.slot_of(&row.to),
            relation_type: row.relation_type,
            held: true,
        };
        let slot = if let Some(slot) = self.free_relations.pop() {
            self.relations[slot] = relation;
            slot
        } else {
            self.relations.push(relation);
            self.relations.len() - 1
        };
        self.concepts[relation.from].relations.push(slot);
        if relation.to != relation.from {
            self.concepts[relation.to].relations.push(slot);
        }
        Self::note_relation(relation, touched);
        slot
    }

    fn note_relation(relation: HeldRelation, touched: &mut Touched) {
        match relation.relation_type {
            RelationType::Contains => touched.unsettled.push(relation.to),
            RelationType::DependsOn | RelationType::RelatedTo => touched.flows = true,
            RelationType::Lists | RelationType::Describes | RelationType::IsA => {}
        }
    }

    /// Takes relations out of both their ends. O(the relations of the ends), each end once.
    fn part_relations(&mut self, leaving: Vec<Slot>, touched: &mut Touched) {
        for &slot in &leaving {
            let relation = self.relations[slot];
            self.relations[slot].held = false;
            touched.parted.extend([relation.from, relation.to]);
            Self::note_relation(relation, touched);
        }
        touched.parted.sort_unstable();
        touched.parted.dedup();
        for &end in &touched.parted {
            let held = &self.relations;
            self.concepts[end].relations.retain(|&slot| held[slot].held);
        }
        self.free_relations.extend(leaving);
    }

    /// A concept of another kind moves itself and everything below it.
    fn unsettle_changed_kinds(&self, touched: &mut Touched) {
        // Stable, so the entry from before the change stays a concept's first.
        touched.kinds.sort_by_key(|&(slot, _)| slot);
        touched.kinds.dedup_by_key(|&mut (slot, _)| slot);
        for &(slot, before) in &touched.kinds {
            if self.concepts[slot].kind == before {
                continue;
            }
            touched.unsettled.push(slot);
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

    /// The concept that holds `slot`. A folder states one; of several, the first by id.
    /// O(the concept's relations).
    fn holder(&self, slot: Slot) -> Option<Slot> {
        self.concepts[slot]
            .relations
            .iter()
            .map(|&relation| self.relations[relation])
            .filter(|relation| {
                relation.relation_type == RelationType::Contains
                    && relation.to == slot
                    && relation.from != slot
            })
            .map(|relation| relation.from)
            .min_by(|&one, &other| self.by_id_order(one, other))
    }

    /// The domain that holds the domain `slot`, through any number of steps.
    pub(crate) fn domain_around(&self, slot: Slot) -> Option<Slot> {
        self.concepts[self.holder(slot)?].seat.domain
    }

    fn by_id_order(&self, one: Slot, other: Slot) -> std::cmp::Ordering {
        utf16::compare(&self.concepts[one].id, &self.concepts[other].id)
    }

    /// Where `slot` sits now, read off its holder, which settles first.
    fn seat_of(&self, slot: Slot) -> Seat {
        let above = self
            .holder(slot)
            .map_or_else(Seat::default, |holder| self.concepts[holder].seat);
        match self.concepts[slot].kind {
            Some(ConceptKind::Domain) => Seat {
                domain: Some(slot),
                capability: None,
            },
            Some(ConceptKind::Capability) => Seat {
                capability: Some(slot),
                ..above
            },
            _ => above,
        }
    }

    fn home_of(&self, slot: Slot) -> Home {
        let HeldConcept { kind, seat, .. } = &self.concepts[slot];
        match (kind, seat.domain, seat.capability) {
            (None | Some(ConceptKind::Other), ..) => Home::Off,
            (Some(ConceptKind::Project), ..) => Home::Project,
            (Some(ConceptKind::Domain), ..) => Home::Domain,
            (Some(_), None, _) => Home::Loose,
            (Some(ConceptKind::Capability), Some(domain), _) => Home::Capability { domain },
            (Some(ConceptKind::Element), Some(domain), Some(capability)) => {
                Home::ElementOfCapability { capability, domain }
            }
            (Some(ConceptKind::Element), Some(domain), None) => Home::ElementOfDomain { domain },
        }
    }

    /// Settles the concepts a change touched and everything below them, each after its holder.
    /// O(those concepts and their relations).
    fn settle_homes(&mut self, touched: &mut Touched) {
        let mut below = std::mem::take(&mut touched.unsettled);
        let mut waiting: HashSet<Slot> = HashSet::with_capacity(below.len());
        below.retain(|&slot| waiting.insert(slot));
        let mut at = 0;
        while let Some(&slot) = below.get(at) {
            self.concepts[slot].seat = Seat::default();
            let held: Vec<Slot> = self.contained_by(slot).collect();
            below.extend(held.into_iter().filter(|&held| waiting.insert(held)));
            at += 1;
        }
        let mut path = Vec::new();
        for slot in below {
            let mut above = Some(slot);
            while let Some(slot) = above.filter(|slot| waiting.remove(slot)) {
                path.push(slot);
                above = self.holder(slot);
            }
            while let Some(slot) = path.pop() {
                self.settle(slot, touched);
            }
        }
    }

    /// Gives a concept the home it has now.
    fn settle(&mut self, slot: Slot, touched: &mut Touched) {
        self.concepts[slot].seat = self.seat_of(slot);
        let before = self.concepts[slot].home;
        let after = self.home_of(slot);
        if before == after {
            return;
        }
        self.concepts[slot].home = after;
        touched.flows = true;
        touched.domains |= before == Home::Domain || after == Home::Domain;
        touched.lists.extend(before.members());
        if let Some(members) = after.members() {
            touched.lists.insert(members);
            touched.joined.push((members, slot));
        }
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

    /// Each project with the domains it holds through any number of steps and the concepts in them,
    /// the fullest project first, then by id. A domain no project holds is in none.
    /// O(domains · steps + flows + projects log projects) beside `order_domains` of each.
    pub(crate) fn project_grounds(&self) -> Vec<ProjectGround> {
        let mut grounds: Vec<ProjectGround> = (self.projects.iter())
            .map(|&project| ProjectGround {
                project,
                domains: Vec::new(),
                concepts: 0,
            })
            .collect();
        let place: HashMap<Slot, usize> = self.projects.iter().copied().zip(0..).collect();
        for &domain in &self.domains {
            let Some(ground) = (self.project_around(domain))
                .and_then(|project| place.get(&project))
                .and_then(|&at| grounds.get_mut(at))
            else {
                continue;
            };
            let held = &self.concepts[domain];
            let in_capabilities: usize = (held.capabilities.iter())
                .map(|&capability| self.concepts[capability].elements.len())
                .sum();
            ground.concepts += 1 + held.capabilities.len() + held.elements.len() + in_capabilities;
            ground.domains.push(domain);
        }
        // Stable, and the projects are in id order.
        grounds.sort_by_key(|ground| std::cmp::Reverse(ground.concepts));
        let groups: Vec<&[Slot]> = grounds.iter().map(|g| g.domains.as_slice()).collect();
        let ordered = self.orders_among(&groups);
        for (ground, ordered) in grounds.iter_mut().zip(ordered) {
            ground.domains = ordered;
        }
        grounds
    }

    /// The project that holds `slot`, through any number of steps.
    fn project_around(&self, slot: Slot) -> Option<Slot> {
        let mut above = self.holder(slot);
        // No folder states a circle; a request that does still ends.
        for _ in 0..self.concepts.len() {
            let at = above?;
            if self.concepts[at].kind == Some(ConceptKind::Project) {
                return Some(at);
            }
            above = self.holder(at);
        }
        None
    }

    /// The domains `project` lists and another concept holds, in id order.
    /// O(the project's relations).
    pub(crate) fn listed_domains(&self, project: Slot) -> Vec<Slot> {
        let mut listed: Vec<Slot> = (self.concepts[project].relations.iter())
            .map(|&relation| self.relations[relation])
            .filter(|relation| {
                relation.relation_type == RelationType::Lists
                    && relation.from == project
                    && self.concepts[relation.to].home == Home::Domain
                    && self.project_around(relation.to) != Some(project)
            })
            .map(|relation| relation.to)
            .collect();
        listed.sort_by(|&one, &other| self.by_id_order(one, other));
        listed
    }

    /// The order `domains` stand in round their own circle, read off the flows among them.
    pub(crate) fn order_among(&self, domains: &[Slot]) -> Vec<Slot> {
        self.orders_among(&[domains]).pop().unwrap_or_default()
    }

    /// `order_among` for each of `groups`, no domain in two of them. O(domains + flows) beside
    /// `order_domains` of each group.
    fn orders_among(&self, groups: &[&[Slot]]) -> Vec<Vec<Slot>> {
        let place: HashMap<Slot, (usize, usize)> = (groups.iter().enumerate())
            .flat_map(|(group, domains)| {
                (domains.iter().enumerate()).map(move |(at, &domain)| (domain, (group, at)))
            })
            .collect();
        let mut joined: Vec<Vec<Joined>> = groups.iter().map(|_| Vec::new()).collect();
        for flow in &self.flows {
            read_a_flow();
            if let (Some(&(group, a)), Some(&(other, b))) = (place.get(&flow.a), place.get(&flow.b))
                && group == other
            {
                let total = flow.total();
                joined[group].push(Joined { a, b, total });
            }
        }
        (groups.iter().zip(&joined))
            .map(|(domains, joined)| {
                let names: Vec<&str> = domains.iter().map(|&d| &*self.concepts[d].name).collect();
                let order = order_domains(&names, joined, None);
                order.into_iter().map(|at| domains[at]).collect()
            })
            .collect()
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

#[cfg(test)]
thread_local! {
    /// How many flows this thread has read to order domains.
    static FLOWS_READ: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

fn read_a_flow() {
    #[cfg(test)]
    FLOWS_READ.with(|count| count.set(count.get() + 1));
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `projects` projects of three domains with a capability each, every one needing the next, so
    /// each domain has a flow to the next one, of the next project too.
    fn folder(projects: usize) -> MapGraph {
        let (mut concepts, mut relations) = (Vec::new(), Vec::new());
        let mut list = |id: &str, kind| {
            concepts.push(Concept {
                id: id.into(),
                name: id.into(),
                kind,
            });
        };
        let relate = |from: &str, to: &str, relation_type| Relation {
            from: from.into(),
            to: to.into(),
            relation_type,
        };
        let domains = projects * 3;
        for project in 0..projects {
            list(&format!("p{project:04}"), ConceptKind::Project);
        }
        for k in 0..domains {
            let (domain, capability) = (format!("d{k:04}"), format!("c{k:04}"));
            list(&domain, ConceptKind::Domain);
            list(&capability, ConceptKind::Capability);
            let project = format!("p{:04}", k / 3);
            relations.push(relate(&project, &domain, RelationType::Contains));
            relations.push(relate(&domain, &capability, RelationType::Contains));
            let next = format!("c{:04}", (k + 1) % domains);
            relations.push(relate(&capability, &next, RelationType::DependsOn));
        }
        MapGraph::new(concepts, relations)
    }

    #[test]
    fn many_projects_read_every_flow_once_and_keep_the_order_each_has_alone() {
        let graph = folder(60);
        assert_eq!(graph.flows().len(), 180);
        FLOWS_READ.with(|count| count.set(0));
        let grounds = graph.project_grounds();
        assert_eq!(FLOWS_READ.with(std::cell::Cell::get), graph.flows().len());
        assert_eq!(grounds.len(), 60);
        for ground in grounds {
            let mut by_id = ground.domains.clone();
            by_id.sort_by(|&one, &other| graph.by_id_order(one, other));
            assert_eq!(ground.domains, graph.order_among(&by_id));
        }
    }
}
