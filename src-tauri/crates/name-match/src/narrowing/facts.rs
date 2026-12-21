//! What the palette's filters read of each concept, besides its names: where it sits, how its
//! review stands, who wrote it and what it depends on. The held folder works these out once per
//! revision (`open-folder`'s `search_facts.rs`); a keystroke only reads them.

use vault_document::CreatedBy;

/// How a person's review of a concept stands; one per concept.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default)]
pub enum Review {
    /// `review_state: human_decides`.
    NeedsDecision,
    /// Confirmed, and the recorded digest differs from the concept as written now.
    ChangedAfter,
    /// Confirmed, and the digest matches or none was recorded.
    Checked,
    /// Neither confirmed nor reserved for a person.
    #[default]
    NotChecked,
}

/// One concept's own facts.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ConceptFacts {
    pub review: Review,
    pub created_by: CreatedBy,
}

impl Default for ConceptFacts {
    fn default() -> Self {
        Self {
            review: Review::NotChecked,
            created_by: CreatedBy::Unknown,
        }
    }
}

/// A list of positions per concept, one allocation for every list.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Lists {
    /// Where each concept's list starts in `items`; one more entry than concepts.
    starts: Vec<u32>,
    items: Vec<u32>,
}

impl Lists {
    /// `lists` in concept order. O(total items).
    pub fn new<L: IntoIterator<Item = u32>>(lists: impl IntoIterator<Item = L>) -> Self {
        let mut starts = vec![0];
        let mut items = Vec::new();
        for list in lists {
            items.extend(list);
            starts.push(u32::try_from(items.len()).unwrap_or(u32::MAX));
        }
        Self { starts, items }
    }

    /// The list of concept `position`; empty past the end.
    pub fn of(&self, position: usize) -> &[u32] {
        let (Some(&start), Some(&end)) = (self.starts.get(position), self.starts.get(position + 1))
        else {
            return &[];
        };
        self.items
            .get(start as usize..end as usize)
            .unwrap_or_default()
    }

    pub fn contains(&self, position: usize, item: u32) -> bool {
        self.of(position).contains(&item)
    }
}

/// Every concept's facts at one revision, by the positions of the snapshot's concepts. A snapshot
/// that came as bytes has none: every concept then reads as not checked, written by nobody known,
/// in no domain and related to nothing.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SearchFacts {
    concepts: Vec<ConceptFacts>,
    /// The domains each concept sits in, the nearest first; a domain is not in its own list.
    domains: Lists,
    /// Every domain concept, in the folder's order: the Domain filter's values.
    listed_domains: Vec<u32>,
    /// What the concept panel lists as what each concept depends on, and what uses it.
    depends_on: Lists,
    used_by: Lists,
}

impl SearchFacts {
    /// `concepts`, `domains`, `depends_on` and `used_by` hold one entry per concept.
    pub fn new(
        concepts: Vec<ConceptFacts>,
        domains: Lists,
        listed_domains: Vec<u32>,
        depends_on: Lists,
        used_by: Lists,
    ) -> Self {
        Self {
            concepts,
            domains,
            listed_domains,
            depends_on,
            used_by,
        }
    }

    pub fn of(&self, position: usize) -> ConceptFacts {
        self.concepts.get(position).copied().unwrap_or_default()
    }

    /// Whether concept `position` sits in the domain at `domain`, directly or inside a domain it
    /// holds.
    pub fn is_in_domain(&self, position: usize, domain: u32) -> bool {
        self.domains.contains(position, domain)
    }

    pub fn listed_domains(&self) -> &[u32] {
        &self.listed_domains
    }

    pub fn depends_on(&self, position: usize) -> &[u32] {
        self.depends_on.of(position)
    }

    pub fn used_by(&self, position: usize) -> &[u32] {
        self.used_by.of(position)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_list_reads_back_per_concept_and_nothing_past_the_end() {
        let lists = Lists::new([vec![2, 3], vec![], vec![0]]);
        assert_eq!(lists.of(0), [2, 3]);
        assert!(lists.of(1).is_empty());
        assert_eq!(lists.of(2), [0]);
        assert!(lists.of(3).is_empty());
        assert!(lists.contains(0, 3));
        assert!(!lists.contains(1, 3));
    }

    #[test]
    fn a_snapshot_without_facts_reads_every_concept_as_unknown() {
        let facts = SearchFacts::default();
        assert_eq!(facts.of(4), ConceptFacts::default());
        assert!(!facts.is_in_domain(4, 0));
        assert!(facts.depends_on(4).is_empty());
    }
}
