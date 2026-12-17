//! What a whole body of one revision takes, row by row, so a change is held to the caps of a body
//! without anyone writing one.

use crate::project_search::SearchProject;

use super::snapshot::{GraphSnapshot, SNAPSHOT_HEAD_BYTES};

/// What one row takes in a body: its bytes, its kind byte included, and its strings.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub(super) struct RowSize {
    pub bytes: u32,
    pub strings: u32,
}

impl RowSize {
    pub(super) fn new(bytes: usize, strings: usize) -> Self {
        Self {
            bytes: u32::try_from(bytes).unwrap_or(u32::MAX),
            strings: u32::try_from(strings).unwrap_or(u32::MAX),
        }
    }
}

/// The bytes and strings of some rows together.
pub(super) fn total<'a>(rows: impl Iterator<Item = &'a RowSize>) -> (usize, usize) {
    rows.fold((0, 0), |(bytes, strings), row| {
        (bytes + row.bytes as usize, strings + row.strings as usize)
    })
}

/// What a whole body of one revision takes, and each row's part of it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct SnapshotSize {
    pub bytes: usize,
    pub strings: usize,
    pub concepts: Vec<RowSize>,
    pub documents: Vec<RowSize>,
    pub projects: Vec<RowSize>,
}

/// O(strings).
pub(super) fn size_of(snapshot: &GraphSnapshot) -> SnapshotSize {
    let concepts: Vec<RowSize> = (0..snapshot.node_count())
        .map(|at| {
            let names = list_at(&snapshot.node_names, at);
            let texts = [
                text_at(&snapshot.node_ids, at),
                text_at(&snapshot.node_summaries, at),
            ];
            let members = snapshot.node_projects.get(at).map_or(0, Vec::len);
            row(&texts, &[names], 1 + 4 + 4 * members)
        })
        .collect();
    let documents: Vec<RowSize> = (0..snapshot.document_count())
        .map(|at| {
            let texts = [
                text_at(&snapshot.document_slugs, at),
                text_at(&snapshot.document_paths, at),
                text_at(&snapshot.document_summaries, at),
            ];
            let lists = [
                list_at(&snapshot.document_names, at),
                list_at(&snapshot.document_tags, at),
            ];
            row(&texts, &lists, 1)
        })
        .collect();
    let projects: Vec<RowSize> = snapshot.projects.iter().map(project).collect();
    let ids = row(&[], &[&snapshot.project_ids], 0);
    let (bytes, strings) = total(
        std::iter::once(&ids)
            .chain(&concepts)
            .chain(&documents)
            .chain(&projects),
    );
    SnapshotSize {
        // The project ids' count is in the head.
        bytes: SNAPSHOT_HEAD_BYTES + bytes - 4,
        strings,
        concepts,
        documents,
        projects,
    }
}

fn project(project: &SearchProject) -> RowSize {
    let optional = |text: &Option<String>| text.as_deref().map_or(0, str::len);
    let named = row(
        &[&project.slug, &project.name],
        &[&project.display_names, &project.tags, &project.stack],
        8 + 1,
    );
    let described = [&project.name_en, &project.description, &project.category]
        .into_iter()
        .map(|text| 4 + optional(text))
        .sum::<usize>();
    RowSize::new(named.bytes as usize + described, named.strings as usize + 3)
}

/// `texts`, the lists of texts and `plain` bytes more, as `encode-snapshot.ts` writes them.
fn row(texts: &[&str], lists: &[&[String]], plain: usize) -> RowSize {
    let listed = lists
        .iter()
        .flat_map(|list| list.iter().map(String::as_str));
    let (bytes, strings) = texts
        .iter()
        .copied()
        .chain(listed)
        .fold((plain + 4 * lists.len(), 0), |(bytes, strings), text| {
            (bytes + 4 + text.len(), strings + 1)
        });
    RowSize::new(bytes, strings)
}

fn text_at(texts: &[String], at: usize) -> &str {
    texts.get(at).map_or("", String::as_str)
}

fn list_at(lists: &[Vec<String>], at: usize) -> &[String] {
    lists.get(at).map(Vec::as_slice).unwrap_or_default()
}
