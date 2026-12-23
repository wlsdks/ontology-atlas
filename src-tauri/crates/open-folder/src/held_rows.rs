//! Every list of a folder at one revision, and what turns one revision's lists into the next.

use std::sync::Arc;

use crate::contents::contents_of;
use crate::graph::{Graph, Scope};
use crate::message::{RowChanges, SavedTime};
use crate::named_by::{NamedBy, NoteEdit};
use crate::projects::{is_project, projects};
use crate::rows::{
    ConceptRow, DocumentRow, FolderContents, ProjectRow, RelationRow, SourceFileRow, WalkNotice,
};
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
    pub contents: FolderContents,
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
            contents: contents_of(&notes, &graph.concepts, &sources),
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

    /// [`Self::of`], and what turns `sent` into it as [`Self::changes_from`] says. After rows were
    /// sent, the lists are made one at a time and each of `sent`'s is let go once its changes are
    /// made, so the graphs, trees and back-links of both are never held at once; before any were,
    /// they are made side by side.
    pub fn of_after(
        notes: Vec<Arc<DocumentRow>>,
        sources: List<SourceFileRow>,
        images: List<str>,
        notice: Arc<WalkNotice>,
        scope: Scope,
        sent: Self,
    ) -> (Self, RowChanges) {
        if sent.notes.is_empty() {
            let rows = Self::of(notes, sources, images, notice, scope);
            let changes = rows.changes_from(&sent);
            return (rows, changes);
        }
        let Self {
            notes: sent_notes,
            graph: sent_graph,
            projects: sent_projects,
            sources: sent_sources,
            images: sent_images,
            tree: sent_tree,
            named_by: sent_named_by,
            contents: _,
            notice: _,
        } = sent;
        let graph = Graph::of(&notes, scope);
        let concepts = list_changes(&sent_graph.concepts, &graph.concepts, concept_key);
        let relations = list_changes(&sent_graph.relations, &graph.relations, relation_key);
        drop(sent_graph);
        let tree = Tree::of(&notes);
        let tree_changes = tree.changes_from(&sent_tree);
        drop(sent_tree);
        let named_by = NamedBy::of(&notes);
        let (backlinks, tags) = named_by.changes_from(&sent_named_by);
        drop(sent_named_by);
        let projects = Arc::new(projects(&notes));
        let contents = contents_of(&notes, &graph.concepts, &sources);
        let notes = Arc::new(notes);
        let changes = RowChanges {
            documents: splices_between(&sent_notes, &notes, note_key),
            tree: tree_changes,
            backlinks,
            tags,
            concepts,
            relations,
            projects: list_changes(&sent_projects, &projects, |row| RowKey::Name(&row.slug)),
            sources: list_changes(&sent_sources, &sources, |row| RowKey::Name(&row.path)),
            images: list_changes(&sent_images, &images, |path| RowKey::Name(path)),
            census: Some(graph.census.clone()),
            contents: Some(contents.clone()),
            walk: Some(notice.clone()),
            ..RowChanges::default()
        };
        let rows = Self {
            notes,
            graph,
            projects,
            sources,
            images,
            tree,
            named_by,
            contents,
            notice,
        };
        (rows, changes)
    }

    /// What turns `held` into these rows, O(rows of both). The census, the contents and
    /// the walk notice are always among them: a WebView told of no folder yet holds none.
    pub fn changes_from(&self, held: &Self) -> RowChanges {
        let (backlinks, tags) = self.named_by.changes_from(&held.named_by);
        RowChanges {
            documents: splices_between(&held.notes, &self.notes, note_key),
            tree: self.tree.changes_from(&held.tree),
            backlinks,
            tags,
            census: Some(self.graph.census.clone()),
            contents: Some(self.contents.clone()),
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
            contents: (held.contents != self.contents).then(|| self.contents.clone()),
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
        let contents = contents_of(&notes, &graph.concepts, &sources);
        let held = Self {
            notes: std::mem::take(&mut self.notes),
            graph: std::mem::replace(&mut self.graph, graph),
            projects: self.projects.clone(),
            contents: std::mem::replace(&mut self.contents, contents),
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

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::HeldRows;
    use crate::graph::Scope;
    use crate::note::document_row;
    use crate::rows::{DocumentRow, WalkNotice};

    fn note(at: usize) -> Arc<DocumentRow> {
        let text = format!(
            "---\nkind: capability\ntitle: Pay {at}\ndepends_on: [c{}, c{}]\ntags: [t{}]\n---\n\nSee [[c{}]].\n",
            (at + 1) % 12,
            (at + 5) % 12,
            at % 3,
            (at + 7) % 12,
        );
        Arc::new(document_row(
            &format!("capabilities/c{at}.md"),
            text.into_bytes(),
            1,
        ))
    }

    fn rows_of(notes: &[Arc<DocumentRow>], scope: Scope) -> HeldRows {
        HeldRows::of(
            notes.to_vec(),
            Arc::default(),
            Arc::default(),
            Arc::new(WalkNotice::default()),
            scope,
        )
    }

    #[test]
    fn lists_made_one_at_a_time_after_rows_were_sent_say_what_the_whole_diff_says() {
        let notes: Vec<Arc<DocumentRow>> = (0..12).map(note).collect();
        for sent_count in [0, 1, 5, 12] {
            let sent_notes = &notes[..sent_count];
            let whole = rows_of(&notes, Scope::Whole);
            let expected = whole.changes_from(&rows_of(sent_notes, Scope::Arriving));

            let (made, changes) = HeldRows::of_after(
                notes.clone(),
                Arc::default(),
                Arc::default(),
                Arc::new(WalkNotice::default()),
                Scope::Whole,
                rows_of(sent_notes, Scope::Arriving),
            );

            assert_eq!(changes, expected, "after {sent_count} sent");
            let empty = HeldRows::default();
            assert_eq!(
                made.changes_from(&empty),
                whole.changes_from(&empty),
                "after {sent_count} sent"
            );
        }
    }
}
