//! Changes cut into messages a WebView takes one at a time without a long frame.

use std::sync::Arc;

use crate::message::{KeyedSplice, RowChanges, RowsPart, SavedTime, Splice};
use crate::splices::position;

/// Rows of one message: notes, concepts, projects, files and tree lines together.
const ROWS_PER_PART: usize = 2_000;
/// Relations of one message, with the slugs under a backlink or a tag.
const RELATIONS_PER_PART: usize = 8_000;

/// `changes` as numbered parts that apply together, at least one. O(splices) beside the pointers
/// it moves.
pub(crate) fn parts_of(changes: RowChanges) -> Vec<RowsPart> {
    let RowChanges {
        documents,
        saved,
        concepts,
        relations,
        projects,
        sources,
        images,
        tree,
        backlinks,
        tags,
        census,
        contents,
        walk,
        own_writes,
    } = changes;
    let mut parts = Parts::default();
    parts.add(documents, Weight::Row, |part| &mut part.documents);
    parts.add(saved, Weight::Relation, |part| &mut part.saved);
    parts.add(concepts, Weight::Row, |part| &mut part.concepts);
    parts.add(relations, Weight::Relation, |part| &mut part.relations);
    parts.add(projects, Weight::Row, |part| &mut part.projects);
    parts.add(sources, Weight::Row, |part| &mut part.sources);
    parts.add(images, Weight::Row, |part| &mut part.images);
    parts.add(tree, Weight::Row, |part| &mut part.tree);
    parts.add(backlinks, Weight::Relation, |part| &mut part.backlinks);
    parts.add(tags, Weight::Relation, |part| &mut part.tags);
    parts.last.census = census;
    parts.last.contents = contents;
    parts.last.walk = walk;
    parts.last.own_writes = own_writes;
    parts.full.push(parts.last);
    let count = position(parts.full.len());
    (1..)
        .zip(parts.full)
        .map(|(part, rows)| RowsPart {
            part,
            parts: count,
            rows,
        })
        .collect()
}

/// How many rows `changes` brings or takes away, a save apart.
pub(crate) fn row_count(changes: &RowChanges) -> usize {
    fn rows<Change: Divisible>(list: &[Change]) -> usize {
        list.iter().map(Change::row_count).sum()
    }
    rows(&changes.documents)
        + rows(&changes.concepts)
        + rows(&changes.relations)
        + rows(&changes.projects)
        + rows(&changes.sources)
        + rows(&changes.images)
        + rows(&changes.tree)
}

#[derive(Clone, Copy)]
enum Weight {
    Row,
    Relation,
}

#[derive(Default)]
struct Parts {
    full: Vec<RowChanges>,
    last: RowChanges,
    rows: usize,
    relations: usize,
}

impl Parts {
    fn add<Change: Divisible>(
        &mut self,
        changes: Vec<Change>,
        weight: Weight,
        list_of: impl Fn(&mut RowChanges) -> &mut Vec<Change>,
    ) {
        for mut change in changes {
            loop {
                let (used, most) = match weight {
                    Weight::Row => (&mut self.rows, ROWS_PER_PART),
                    Weight::Relation => (&mut self.relations, RELATIONS_PER_PART),
                };
                if *used >= most {
                    self.full.push(std::mem::take(&mut self.last));
                    (self.rows, self.relations) = (0, 0);
                    continue;
                }
                let rest = change.split_off(most - *used);
                // A run that only leaves still takes room.
                *used += change.added_count().max(1);
                list_of(&mut self.last).push(change);
                match rest {
                    Some(rest) => change = rest,
                    None => break,
                }
            }
        }
    }
}

/// A change that can be told in two.
trait Divisible: Sized {
    fn added_count(&self) -> usize;
    fn row_count(&self) -> usize;
    /// Keeps the first `most` rows that arrive and answers the rest, as a change to apply after it.
    fn split_off(&mut self, most: usize) -> Option<Self>;
}

impl<Row: ?Sized> Divisible for Splice<Row> {
    fn added_count(&self) -> usize {
        self.rows.len()
    }

    fn row_count(&self) -> usize {
        self.rows.len().max(self.removed as usize)
    }

    fn split_off(&mut self, most: usize) -> Option<Self> {
        Some(Self {
            rows: rows_after(&mut self.rows, most)?,
            position: self.position + self.removed,
            removed: 0,
        })
    }
}

impl<Row: ?Sized> Divisible for KeyedSplice<Row> {
    fn added_count(&self) -> usize {
        self.rows.len()
    }

    fn row_count(&self) -> usize {
        self.rows.len().max(self.removed as usize)
    }

    fn split_off(&mut self, most: usize) -> Option<Self> {
        Some(Self {
            rows: rows_after(&mut self.rows, most)?,
            key: self.key.clone(),
            position: self.position + self.removed,
            removed: 0,
        })
    }
}

impl Divisible for SavedTime {
    fn added_count(&self) -> usize {
        1
    }

    fn row_count(&self) -> usize {
        1
    }

    fn split_off(&mut self, _: usize) -> Option<Self> {
        None
    }
}

fn rows_after<Row: ?Sized>(rows: &mut Vec<Arc<Row>>, most: usize) -> Option<Vec<Arc<Row>>> {
    (rows.len() > most).then(|| rows.split_off(most))
}
