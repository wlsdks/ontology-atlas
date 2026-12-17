//! Every list of a folder at one revision, and what turns one revision's lists into the next.

use std::sync::Arc;

use crate::graph::{Graph, Scope};
use crate::message::{RowChanges, SavedTime};
use crate::named_by::{NamedBy, NoteEdit};
use crate::projects::{is_project, projects};
use crate::rows::{ConceptRow, DocumentRow, ProjectRow, RelationRow, SourceFileRow, WalkNotice};
use crate::splices::{RowKey, position, splices_between};
use crate::tree::Tree;

type List<Row> = Arc<Vec<Arc<Row>>>;

/// Each list in the order `RowsPart` gives.
#[derive(Debug, Default)]
pub(crate) struct HeldRows {
    pub notes: List<DocumentRow>,
    pub graph: Graph,
    pub projects: List<ProjectRow>,
    pub sources: List<SourceFileRow>,
    pub images: List<str>,
    pub tree: Tree,
    pub named_by: NamedBy,
    pub notice: Arc<WalkNotice>,
}

/// What a batch makes of a folder: the next list of notes and how each edited one was.
pub(crate) struct NextNotes {
    pub notes: Vec<Arc<DocumentRow>>,
    /// Every note whose row says something else now, with its position in `notes` unless it left.
    pub edits: Vec<(Option<usize>, NoteEdit)>,
    /// The positions in `notes` of the notes saved with nothing else changed, with the row each
    /// had.
    pub saved: Vec<(usize, Arc<DocumentRow>)>,
}

impl HeldRows {
    /// `notes` in the app's order. O(notes + relations + links), and a sort of each tree folder.
    pub fn of(
        notes: Vec<Arc<DocumentRow>>,
        sources: List<SourceFileRow>,
        images: List<str>,
        notice: Arc<WalkNotice>,
        scope: Scope,
    ) -> Self {
        let (graph, (tree, named_by)) = rayon::join(
            || Graph::of(&notes, scope),
            || rayon::join(|| Tree::of(&notes), || NamedBy::of(&notes)),
        );
        Self {
            graph,
            tree,
            named_by,
            projects: Arc::new(projects(&notes)),
            notes: Arc::new(notes),
            sources,
            images,
            notice,
        }
    }

    /// What turns `held` into these rows, O(rows of both). The census and the walk notice are
    /// always among them: a WebView told of no folder yet holds neither.
    pub fn changes_from(&self, held: &Self) -> RowChanges {
        let (backlinks, tags) = self.named_by.changes_from(&held.named_by);
        RowChanges {
            documents: splices_between(&held.notes, &self.notes, note_key),
            tree: self.tree.changes_from(&held.tree),
            backlinks,
            tags,
            census: Some(self.graph.census.clone()),
            walk: Some(self.notice.clone()),
            ..self.list_changes_from(held)
        }
    }

    /// The changes of the lists both revisions hold whole: a list shared by the two costs nothing.
    fn list_changes_from(&self, held: &Self) -> RowChanges {
        let (graph, held_graph) = (&self.graph, &held.graph);
        RowChanges {
            concepts: list_changes(&held_graph.concepts, &graph.concepts, concept_key),
            relations: list_changes(&held_graph.relations, &graph.relations, relation_key),
            projects: list_changes(&held.projects, &self.projects, |row| {
                RowKey::Name(&row.slug)
            }),
            sources: list_changes(&held.sources, &self.sources, |row| RowKey::Name(&row.path)),
            images: list_changes(&held.images, &self.images, |path| RowKey::Name(path)),
            census: (held_graph.census != graph.census).then(|| graph.census.clone()),
            walk: (held.notice != self.notice).then(|| self.notice.clone()),
            ..RowChanges::default()
        }
    }

    /// Moves to the notes of `next` and answers what that changed. An edit that leaves every name
    /// and relation as they were costs O(edits) rows; any other makes the graph's rows again,
    /// O(notes + relations), and sends the ones that differ.
    pub fn apply(
        &mut self,
        next: NextNotes,
        sources: List<SourceFileRow>,
        images: List<str>,
        notice: Arc<WalkNotice>,
    ) -> RowChanges {
        let NextNotes {
            notes,
            edits,
            saved,
        } = next;
        // A note only saved keeps its old row here, so the lists show no change where it lies.
        let mut compared = notes.clone();
        for (at, held) in &saved {
            if let Some(row) = compared.get_mut(*at) {
                *row = held.clone();
            }
        }
        let documents = splices_between(&self.notes, &compared, note_key);
        drop(compared);
        let touches_projects = saved.iter().any(|(_, held)| is_project(held))
            || edits.iter().any(|(_, edit)| {
                [&edit.before, &edit.after]
                    .into_iter()
                    .flatten()
                    .any(|note| is_project(note))
            });

        for (_, edit) in &edits {
            match (&edit.before, &edit.after) {
                (Some(before), None) => self.tree.remove(&before.slug),
                (None, Some(after)) => self.tree.insert(after),
                (Some(before), Some(after)) if before.title != after.title => {
                    self.tree.retitle(after);
                }
                _ => {}
            }
        }
        let graph = self.next_graph(&notes, &edits);
        let edits: Vec<NoteEdit> = edits.into_iter().map(|(_, edit)| edit).collect();
        self.named_by.apply(&edits, &self.notes);
        let tree = self.tree.take_changes();
        let (backlinks, tags) = self.named_by.take_changes();
        let held = Self {
            notes: std::mem::take(&mut self.notes),
            graph: std::mem::replace(&mut self.graph, graph),
            projects: self.projects.clone(),
            sources: std::mem::replace(&mut self.sources, sources),
            images: std::mem::replace(&mut self.images, images),
            notice: std::mem::replace(&mut self.notice, notice),
            ..Self::default()
        };
        if touches_projects {
            self.projects = Arc::new(projects(&notes));
        }
        self.notes = Arc::new(notes);
        RowChanges {
            documents,
            saved: saved
                .iter()
                .filter_map(|(at, _)| {
                    let note = self.notes.get(*at)?;
                    Some(SavedTime(position(*at), note.mtime))
                })
                .collect(),
            tree,
            backlinks,
            tags,
            ..self.list_changes_from(&held)
        }
    }

    fn next_graph(&self, notes: &[Arc<DocumentRow>], edits: &[(Option<usize>, NoteEdit)]) -> Graph {
        // A note that came or went moves every position after it.
        let replaced: Option<Vec<(usize, Arc<DocumentRow>)>> = edits
            .iter()
            .map(|(at, edit)| at.zip(edit.before.clone()))
            .collect();
        replaced
            .and_then(|replaced| self.graph.with_own_concepts(notes, &replaced))
            .unwrap_or_else(|| Graph::of(notes, Scope::Whole))
    }

    /// Every row of every list, which a change is weighed against.
    pub fn row_count(&self) -> usize {
        self.notes.len() * 2
            + self.graph.concepts.len()
            + self.graph.relations.len()
            + self.sources.len()
            + self.images.len()
    }
}

fn list_changes<Row: ?Sized + PartialEq>(
    held: &List<Row>,
    next: &List<Row>,
    key_of: impl for<'a> Fn(&'a Row) -> RowKey<'a>,
) -> Vec<crate::message::Splice<Row>> {
    if Arc::ptr_eq(held, next) {
        return Vec::new();
    }
    splices_between(held, next, key_of)
}

fn note_key(note: &DocumentRow) -> RowKey<'_> {
    RowKey::Name(&note.slug)
}

fn concept_key(concept: &ConceptRow) -> RowKey<'_> {
    RowKey::Name(&concept.id)
}

fn relation_key(relation: &RelationRow) -> RowKey<'_> {
    RowKey::Relation(&relation.from, relation.relation_type, &relation.to)
}
