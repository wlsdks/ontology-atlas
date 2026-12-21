//! The folder's names as `name-match` searches them, moved along with each change: only the rows a
//! change brings are prepared.

use std::sync::Arc;

use indexmap::IndexMap;
use name_match::wire::{
    GraphSnapshot, NodeKind, PreparedSnapshot, SNAPSHOT_CHANGE_VERSION, SnapshotMalformed,
};
use name_match::{SearchDocument, SearchProject};

use crate::graph::{kind_of, readable_locale_names};
use crate::held_rows::HeldRows;
use crate::message::{RowChanges, Splice};
use crate::rows::{ConceptRow, DocumentRow, ProjectRow};
use crate::search_facts::search_facts;
use crate::splices::position;

#[derive(Debug, Clone)]
pub(crate) struct Names {
    pub prepared: Arc<PreparedSnapshot>,
    /// What a concept names its projects by, as positions.
    project_ids: IndexMap<Arc<str>, u32>,
}

fn node_kind(kind: &str) -> NodeKind {
    NodeKind::from_name(kind).unwrap_or(NodeKind::Other)
}

/// The title, the name a drawing shows, then every `display_<locale>`.
fn concept_names(concept: &ConceptRow) -> impl Iterator<Item = &str> + Clone {
    let locales = concept
        .display_locales
        .iter()
        .flat_map(|locales| locales.values());
    [Some(&concept.title), concept.display.as_ref()]
        .into_iter()
        .flatten()
        .chain(locales)
        .map(|name| &**name)
}

fn document_names(note: &DocumentRow) -> impl Iterator<Item = &str> + Clone {
    let locales: Vec<&str> = readable_locale_names(&note.frontmatter)
        .map(|(_, name)| name)
        .collect();
    std::iter::once(&*note.title).chain(locales)
}

/// What the documents palette ranks as a document's summary: its description, else its first
/// paragraph, an empty one counting as none.
fn document_summary(note: &DocumentRow) -> &str {
    [&note.description, &note.definition_preview]
        .into_iter()
        .flatten()
        .map(|text| &**text)
        .find(|text| !text.is_empty())
        .unwrap_or_default()
}

fn search_document(note: &DocumentRow) -> SearchDocument {
    SearchDocument {
        slug: note.slug.to_string(),
        path: note.path.to_string(),
        names: owned(document_names(note)),
        summary: document_summary(note).to_string(),
        tags: owned(note.tags.iter().map(|tag| &**tag)),
    }
}

fn project_card(project: &ProjectRow) -> SearchProject {
    SearchProject {
        slug: project.slug.to_string(),
        name: project.name.to_string(),
        name_en: None,
        display_names: project
            .display_names
            .iter()
            .flat_map(|names| names.values())
            .map(ToString::to_string)
            .collect(),
        description: Some(project.description.to_string()).filter(|text| !text.is_empty()),
        tags: project.tags.clone(),
        stack: project.stack.clone(),
        category: project.category.as_deref().map(str::to_string),
        updated_at_ms: Some(project.updated_at),
        is_hub: project.is_hub == Some(true),
    }
}

fn owned<'a>(names: impl Iterator<Item = &'a str>) -> Vec<String> {
    names.map(str::to_string).collect()
}

impl Names {
    /// O(bytes of every name).
    pub fn of(rows: &HeldRows) -> Self {
        let mut project_ids: IndexMap<Arc<str>, u32> = IndexMap::new();
        let concepts = &rows.graph.concepts;
        let node_projects = concepts
            .iter()
            .map(|concept| positions(&concept.project_ids, &mut project_ids))
            .collect();
        let document_kind =
            |note: &Arc<DocumentRow>| node_kind(kind_of(&note.frontmatter).unwrap_or_default());
        let snapshot = GraphSnapshot {
            node_ids: concepts.iter().map(|row| row.id.to_string()).collect(),
            node_kinds: concepts.iter().map(|row| node_kind(&row.kind)).collect(),
            node_names: concepts
                .iter()
                .map(|row| owned(concept_names(row)))
                .collect(),
            node_summaries: concepts
                .iter()
                .map(|row| row.summary.as_deref().unwrap_or_default().to_string())
                .collect(),
            node_projects,
            project_ids: owned(project_ids.keys().map(|id| &**id)),
            projects: rows.projects.iter().map(|row| project_card(row)).collect(),
            ..GraphSnapshot::default()
        };
        // Each document is made from its row as the index takes it, never all at once.
        let documents = rows
            .notes
            .iter()
            .map(|note| (document_kind(note), search_document(note)));
        let prepared =
            PreparedSnapshot::with_documents(&snapshot, documents).with_facts(search_facts(rows));
        Self {
            prepared: Arc::new(prepared),
            project_ids,
        }
    }

    /// These names after `changes` led to `rows`: O(bytes of the rows that came) and a pointer for
    /// each other row, and the filters' facts of `rows` again, O(concepts + relations). A folder
    /// past what one change may hold is prepared whole.
    pub fn after(&self, changes: &RowChanges, rows: &HeldRows) -> Self {
        if changes.concepts.is_empty()
            && changes.documents.is_empty()
            && changes.projects.is_empty()
        {
            return self.clone();
        }
        self.changed(changes, rows)
            .unwrap_or_else(|_| Self::of(rows))
    }

    fn changed(&self, changes: &RowChanges, held: &HeldRows) -> Result<Self, SnapshotMalformed> {
        let mut project_ids = self.project_ids.clone();
        let mut body = Body(vec![SNAPSHOT_CHANGE_VERSION]);
        // The open and the revision, which only a body that travels is checked for.
        body.number(0);
        body.number(0);
        let mut rows = Body(Vec::new());
        for concept in added(&changes.concepts) {
            rows.0.push(node_kind(&concept.kind) as u8);
            rows.text(&concept.id);
            rows.texts(concept_names(concept));
            rows.text(concept.summary.as_deref().unwrap_or_default());
            let projects = positions(&concept.project_ids, &mut project_ids);
            rows.number(projects.len());
            for project in projects {
                rows.0.extend(project.to_le_bytes());
            }
        }
        for note in added(&changes.documents) {
            rows.0
                .push(node_kind(kind_of(&note.frontmatter).unwrap_or_default()) as u8);
            rows.text(&note.slug);
            rows.text(&note.path);
            rows.texts(document_names(note));
            rows.text(document_summary(note));
            rows.texts(note.tags.iter().map(|tag| &**tag));
        }
        for project in added(&changes.projects) {
            rows.project(&project_card(project));
        }

        let new_ids = project_ids.len() - self.project_ids.len();
        body.number(new_ids);
        body.splices(&changes.concepts);
        body.splices(&changes.documents);
        body.splices(&changes.projects);
        for id in project_ids.keys().skip(self.project_ids.len()) {
            body.text(id);
        }
        body.0.append(&mut rows.0);
        let prepared = self
            .prepared
            .changed(&body.0)?
            .with_facts(search_facts(held));
        Ok(Self {
            prepared: Arc::new(prepared),
            project_ids,
        })
    }
}

fn added<Row: ?Sized>(splices: &[Splice<Row>]) -> impl Iterator<Item = &Row> {
    splices
        .iter()
        .flat_map(|splice| splice.rows.iter().map(|row| &**row))
}

/// The position of each id, which a new one takes at the end.
fn positions(ids: &[Arc<str>], known: &mut IndexMap<Arc<str>, u32>) -> Vec<u32> {
    ids.iter()
        .map(|id| {
            let next = position(known.len());
            *known.entry(id.clone()).or_insert(next)
        })
        .collect()
}

/// The bytes `name_match::wire` reads a change from (`wire/change.rs` states them).
struct Body(Vec<u8>);

impl Body {
    fn number(&mut self, number: usize) {
        self.0.extend(position(number).to_le_bytes());
    }

    fn text(&mut self, text: &str) {
        self.number(text.len());
        self.0.extend(text.as_bytes());
    }

    fn texts<'a>(&mut self, texts: impl Iterator<Item = &'a str> + Clone) {
        self.number(texts.clone().count());
        for text in texts {
            self.text(text);
        }
    }

    fn splices<Row: ?Sized>(&mut self, splices: &[Splice<Row>]) {
        self.number(splices.len());
        for splice in splices {
            self.0.extend(splice.position.to_le_bytes());
            self.0.extend(splice.removed.to_le_bytes());
            self.number(splice.rows.len());
        }
    }

    fn project(&mut self, card: &SearchProject) {
        for text in [
            Some(&card.slug),
            Some(&card.name),
            card.name_en.as_ref(),
            card.description.as_ref(),
            card.category.as_ref(),
        ] {
            self.text(text.map(String::as_str).unwrap_or_default());
        }
        for texts in [&card.display_names, &card.tags, &card.stack] {
            self.texts(texts.iter().map(String::as_str));
        }
        self.0
            .extend(card.updated_at_ms.unwrap_or(f64::NAN).to_le_bytes());
        self.0.push(u8::from(card.is_hub));
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;
    use std::sync::Arc;

    use name_match::DocumentMatch;
    use name_match::SearchFilter;
    use name_match::wire::{Answer, Ask, NameList, PreparedSnapshot, answer};

    use super::Names;
    use crate::graph::Scope;
    use crate::held_rows::HeldRows;
    use crate::note::document_row;
    use crate::rows::WalkNotice;

    fn rows(files: &[(&str, &str)]) -> HeldRows {
        HeldRows::of(
            files
                .iter()
                .map(|(path, text)| Arc::new(document_row(path, text.as_bytes().to_vec(), 1)))
                .collect(),
            Arc::default(),
            Arc::default(),
            Arc::new(WalkNotice::default()),
            Scope::Whole,
        )
    }

    fn answers(prepared: &PreparedSnapshot) -> Vec<Option<Answer>> {
        let search = |query: &str, projects: &[&str]| Ask::Search {
            query: query.into(),
            filter: SearchFilter {
                project_ids: projects.iter().map(ToString::to_string).collect(),
                ..SearchFilter::default()
            },
            limit: 20,
        };
        [
            search("pay", &[]),
            search("pay", &["shop"]),
            search("\u{acb0}", &[]),
            Ask::NameFilter {
                list: NameList::Documents,
                query: "pay".into(),
            },
            Ask::Projects {
                query: "shop".into(),
                is_hub: None,
                limit: 20,
            },
        ]
        .iter()
        .map(|ask| answer(prepared, ask, || false).ok())
        .collect()
    }

    /// The documents palette's rows for `query`, every document kept, no body read.
    fn ranked(prepared: &PreparedSnapshot, query: &str) -> Vec<DocumentMatch> {
        prepared
            .rank_documents(query, 20, |_| true, &BTreeMap::new(), || false)
            .expect("never stopped")
    }

    #[test]
    fn the_palette_ranks_a_document_by_its_summary_and_its_tags() {
        let folder = rows(&[
            (
                "notes/fees.md",
                "---\ntitle: Fees\ndescription: What a refund costs\ntags: [billing]\n---\n",
            ),
            ("notes/other.md", "---\ntitle: Other\n---\n"),
        ]);
        let prepared = Names::of(&folder).prepared;
        for query in ["refund", "billing"] {
            let rows = ranked(&prepared, query);
            assert_eq!(rows.len(), 1, "{query}");
            assert_eq!(
                prepared.document_path(rows[0].position),
                Some("notes/fees.md")
            );
        }
    }

    /// Asks `changed` itself, because `after` hides a change `name-match` refuses by preparing the
    /// whole folder again.
    #[test]
    fn a_change_gives_the_names_the_whole_folder_gives() {
        const PROJECT: &str = "---\nkind: project\ntitle: Shop\ncapabilities: [pay]\n---\n";
        const PAY: &str = "---\nkind: capability\ntitle: Pay\n---\n";
        let folders = [
            rows(&[("capabilities/pay.md", PAY)]),
            rows(&[("capabilities/pay.md", PAY), ("shop.md", PROJECT)]),
            rows(&[
                ("capabilities/refund.md", PAY),
                ("shop.md", PROJECT),
                (
                    "capabilities/pay.md",
                    "---\nkind: capability\ntitle: Take\ndisplay_ko: \u{acb0}\u{c81c}\ndescription: pays\ntags: [billing]\n---\n",
                ),
            ]),
            rows(&[("a.md", "# Pay\n")]),
            rows(&[]),
        ];
        let mut names = Names::of(&HeldRows::default());
        let mut held = HeldRows::default();
        for next in folders {
            names = names
                .changed(&next.changes_from(&held), &next)
                .expect("a change");
            let whole = Names::of(&next).prepared;
            assert_eq!(answers(&names.prepared), answers(&whole));
            assert_eq!(names.prepared.facts(), whole.facts());
            for query in ["pays", "billing"] {
                assert_eq!(ranked(&names.prepared, query), ranked(&whole, query));
            }
            held = next;
        }
    }
}
