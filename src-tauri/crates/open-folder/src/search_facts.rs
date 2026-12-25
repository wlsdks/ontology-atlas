//! What the palette's filters read of each concept of the held folder, worked out once per revision
//! beside its names: how its review stands, who wrote it, the domains it sits in and what the
//! concept panel lists as what it depends on and what uses it. O(concepts + relations).
//!
//! Where a concept sits follows the folder's holding rule (`holders.rs`, read off
//! `RelationRow::listed_only`); one hop of relations follows the map's (`map-model`): a
//! capability or element lists the concepts its `depends_on` and `describes` lines join, a domain
//! the domains its concepts' `depends_on` lines reach. Both are checked against `map-model` on
//! real folders (`src-tauri/crates/vault-screens/src/open_vault/search_tests.rs`).

use std::collections::HashMap;

use answer_format::whitespace::trim;
use name_match::narrowing::{ConceptFacts, CreatedBy, Lists, Review, SearchFacts};
use vault_document::schema::{Currentness, REVIEW_STATE_HUMAN_DECIDES, REVIEW_STATE_KEY};

use crate::held_rows::HeldRows;
use crate::rows::{ConceptRow, DocumentRow, RelationType};

/// How the note behind a concept stands on review; a concept no note of its own defines was
/// never checked.
fn review_of(note: Option<&DocumentRow>) -> Review {
    let Some(note) = note else {
        return Review::NotChecked;
    };
    if note.frontmatter.text(REVIEW_STATE_KEY).map(trim) == Some(REVIEW_STATE_HUMAN_DECIDES) {
        return Review::NeedsDecision;
    }
    match note.review {
        Currentness::Current | Currentness::Unknown => Review::Checked,
        Currentness::ChangedSinceReview => Review::ChangedAfter,
        Currentness::NotConfirmed => Review::NotChecked,
    }
}

/// Whether the map draws a concept of this kind.
fn is_drawn(kind: &str) -> bool {
    matches!(kind, "project" | "domain" | "capability" | "element")
}

/// Appends `item` unless the list holds it.
fn add_once(list: &mut Vec<u32>, item: u32) {
    if !list.contains(&item) {
        list.push(item);
    }
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
pub(crate) fn search_facts(rows: &HeldRows) -> SearchFacts {
    let concepts: &[std::sync::Arc<ConceptRow>] = &rows.graph.concepts;
    let count = concepts.len();
    let at: HashMap<&str, u32> = concepts
        .iter()
        .zip(0u32..)
        .map(|(concept, position)| (&*concept.id, position))
        .collect();
    let notes: HashMap<&str, &DocumentRow> = rows
        .notes
        .iter()
        .map(|note| (&*note.slug, &**note))
        .collect();
    let facts = concepts
        .iter()
        .map(|concept| ConceptFacts {
            review: review_of(
                concept
                    .has_own_document
                    .then(|| notes.get(&*concept.source).copied())
                    .flatten(),
            ),
            created_by: CreatedBy::of(concept.created_by.as_deref()),
        })
        .collect();
    let kind_at = |position: u32| -> &str {
        concepts
            .get(position as usize)
            .map_or("", |concept| &concept.kind)
    };

    // The one containment the folder marks as holding each concept.
    let mut holder: Vec<Option<u32>> = vec![None; count];
    for relation in rows.graph.relations.iter() {
        if relation.relation_type != RelationType::Contains || relation.listed_only.is_some() {
            continue;
        }
        if let (Some(&from), Some(&to)) = (at.get(&*relation.from), at.get(&*relation.to))
            && let Some(held) = holder.get_mut(to as usize)
            && held.is_none()
        {
            *held = Some(from);
        }
    }
    let domains: Vec<Vec<u32>> = (0u32..)
        .take(count)
        .map(|position| {
            let mut found = Vec::new();
            let mut above = holder.get(position as usize).copied().flatten();
            // Nothing holds what holds it; the bound keeps a folder that broke that finite.
            for _ in 0..count {
                let Some(next) = above else { break };
                if kind_at(next) == "domain" {
                    add_once(&mut found, next);
                }
                above = holder.get(next as usize).copied().flatten();
            }
            found
        })
        .collect();
    let listed_domains: Vec<u32> = (0u32..)
        .take(count)
        .filter(|&position| kind_at(position) == "domain")
        .collect();
    let domain_of = |position: u32| -> Option<u32> {
        match kind_at(position) {
            "domain" => Some(position),
            "capability" | "element" => domains.get(position as usize)?.first().copied(),
            _ => None,
        }
    };

    let mut depends_on: Vec<Vec<u32>> = vec![Vec::new(); count];
    let mut used_by: Vec<Vec<u32>> = vec![Vec::new(); count];
    for relation in rows.graph.relations.iter() {
        let (Some(&from), Some(&to)) = (at.get(&*relation.from), at.get(&*relation.to)) else {
            continue;
        };
        if from == to || !is_drawn(kind_at(from)) || !is_drawn(kind_at(to)) {
            continue;
        }
        // A capability's or element's own lines; a domain's are its domain's flows below.
        if matches!(
            relation.relation_type,
            RelationType::DependsOn | RelationType::Describes
        ) {
            if !matches!(kind_at(from), "domain" | "project")
                && let Some(list) = depends_on.get_mut(from as usize)
            {
                add_once(list, to);
            }
            if !matches!(kind_at(to), "domain" | "project")
                && let Some(list) = used_by.get_mut(to as usize)
            {
                add_once(list, from);
            }
        }
        if relation.relation_type == RelationType::DependsOn
            && let (Some(from), Some(to)) = (domain_of(from), domain_of(to))
            && from != to
        {
            if let Some(list) = depends_on.get_mut(from as usize) {
                add_once(list, to);
            }
            if let Some(list) = used_by.get_mut(to as usize) {
                add_once(list, from);
            }
        }
    }
    SearchFacts::new(
        facts,
        Lists::new(domains),
        listed_domains,
        Lists::new(depends_on),
        Lists::new(used_by),
    )
}
