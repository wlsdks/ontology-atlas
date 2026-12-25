//! What a folder holds, counted from the rows of each revision: O(notes), no text read.

use std::sync::Arc;

use organization_documents::{DocumentType, is_organization_document, is_taught_job};
use vault_document::schema::{MAP_KINDS, ORGANIZATION_DIR, kind_absent_by_contract};

use crate::graph::kind_of;
use crate::note::tail;
use crate::rows::{
    ConceptRow, DocumentRow, FolderContents, FolderKind, FolderShape, SourceFileRow,
};
use crate::splices::position;

const WIKI_DIR: &str = "wiki";
/// The vault's own README names a kind and is no concept.
const README_KIND: &str = "vault-readme";

/// `concepts` are the folder's graph, so the count is the one the map and its list state.
pub(crate) fn contents_of(
    notes: &[Arc<DocumentRow>],
    concepts: &[Arc<ConceptRow>],
    sources: &[Arc<SourceFileRow>],
) -> FolderContents {
    let mut shape = FolderShape::default();
    let mut organization_documents = 0;
    let mut taught_jobs = 0;
    for note in notes {
        let kind = kind_of(&note.frontmatter);
        let is_wiki = is_under(&note.slug, WIKI_DIR);
        shape.wiki |= is_wiki;
        if is_under(&note.slug, ORGANIZATION_DIR) {
            shape.organization |= is_organization_note(note);
            organization_documents += u32::from(is_drawn_organization_document(note));
            let said = |key| note.frontmatter.text(key);
            taught_jobs += u32::from(is_taught_job(&note.slug, said("type"), said("title")));
        }
        shape.map |=
            !kind_absent_by_contract(&note.slug) && kind.is_some_and(|kind| kind != README_KIND);
    }
    shape.organization_documents = organization_documents > 0;
    shape.sources = !sources.is_empty();
    // Plain notes are neither: nothing in them says code.
    let folder_kind = if shape.map {
        Some(FolderKind::Code)
    } else {
        shape.organization.then_some(FolderKind::Fde)
    };
    FolderContents {
        doc_count: position(notes.len()),
        concept_count: concepts
            .iter()
            .map(|concept| u32::from(MAP_KINDS.contains(&&*concept.kind)))
            .sum(),
        organization_document_count: organization_documents,
        taught_job_count: taught_jobs,
        source_count: position(sources.len()),
        folder_kind,
        shape,
    }
}

fn is_under(slug: &str, folder: &str) -> bool {
    slug.strip_prefix(folder)
        .is_some_and(|rest| rest.starts_with('/'))
}

/// The folder's furniture (`_template.md`) or a note that says what it is: prose about a company in a
/// folder called `organization` makes no organization folder.
fn is_organization_note(note: &DocumentRow) -> bool {
    tail(&note.slug).starts_with('_')
        || ["type", "kind"].iter().any(|key| {
            note.frontmatter
                .text(key)
                .is_some_and(|name| !name.trim().is_empty())
        })
}

/// One of the seven types, and not the folder's furniture (`_template.md`, `_log.md`) or a rules file.
fn is_drawn_organization_document(note: &DocumentRow) -> bool {
    is_organization_document(&note.slug)
        && note
            .frontmatter
            .text("type")
            .is_some_and(|name| DocumentType::parse(name).is_some())
}

#[cfg(test)]
mod tests {
    use super::contents_of;
    use crate::files::source;
    use crate::graph::{Graph, Scope};
    use crate::note::document_row;
    use crate::rows::{FolderContents, FolderKind, FolderShape};

    fn contents(notes: &[(&str, &str)]) -> FolderContents {
        let rows: Vec<_> = notes
            .iter()
            .map(|(path, frontmatter)| {
                let text = format!("---\n{frontmatter}\n---\n");
                document_row(path, text.into_bytes(), 1).into()
            })
            .collect();
        contents_of(&rows, &Graph::of(&rows, Scope::Whole).concepts, &[])
    }

    #[test]
    fn each_place_and_kind_says_what_the_folder_is() {
        let none = FolderShape::default();
        let map = FolderShape { map: true, ..none };
        let wiki = FolderShape { wiki: true, ..none };
        let organization = FolderShape {
            organization: true,
            ..none
        };
        let drawn = FolderShape {
            organization_documents: true,
            ..organization
        };
        let cases: [(&str, &str, FolderShape); 16] = [
            ("project.md", "kind: project", map),
            ("notes/a.md", "kind: invented", map),
            ("notes/a.md", "title: A", none),
            ("notes/a.md", "kind: '  '", none),
            ("README.md", "kind: vault-readme", none),
            ("wiki/_template.md", "kind: domain", wiki),
            ("wikis/a.md", "title: A", none),
            ("deliverables/plan.md", "kind: capability", none),
            ("organization/_template.md", "type: role", organization),
            ("organization/roles/_log.md", "type: role", organization),
            ("organization/roles/lead.md", "type: Role", organization),
            ("organization/roles/lead.md", "type: role", drawn),
            ("organization/roles/lead.md", "kind: domain", organization),
            ("organization/rules/refunds.md", "type: rules", organization),
            ("organization/rules/lead.md", "type: role", organization),
            ("organization/team.md", "title: Our team", none),
        ];
        for (path, frontmatter, shape) in cases {
            let held = contents(&[(path, frontmatter)]);
            assert_eq!(held.shape, shape, "{path} {frontmatter}");
        }
    }

    #[test]
    fn the_counts_are_the_maps_and_a_map_makes_a_code_folder() {
        let held = contents(&[
            ("organization/roles/lead.md", "type: role"),
            ("wiki/pay.md", "title: Pay"),
            ("domains/pay.md", "kind: domain\nelements: [gone]"),
            ("notes.md", "title: Notes"),
            ("narrative.md", "kind: document"),
        ]);
        assert_eq!(
            (held.doc_count, held.concept_count),
            (5, 2),
            "a name no note defines is drawn too"
        );
        assert_eq!(held.folder_kind, Some(FolderKind::Code));
        let organization = contents(&[("organization/_template.md", "title: T")]);
        assert_eq!(organization.folder_kind, Some(FolderKind::Fde));
        assert_eq!(contents(&[("notes.md", "title: Notes")]).folder_kind, None);
        assert_eq!(contents(&[]).folder_kind, None);
    }

    #[test]
    fn a_folder_of_jobs_alone_counts_its_jobs_and_no_document() {
        let held = contents(&[
            ("organization/rules/quotes.md", "type: rules\ntitle: Quotes"),
            ("organization/rules/no-name.md", "type: rules"),
            ("organization/rules/role.md", "type: role\ntitle: Lead"),
            ("organization/rules/_template.md", "type: rules\ntitle: T"),
            (
                "organization/rules/old/quotes.md",
                "type: rules\ntitle: Old",
            ),
            ("organization/quotes.md", "type: rules\ntitle: Quotes"),
        ]);
        assert_eq!(
            (held.taught_job_count, held.organization_document_count),
            (1, 0)
        );
        assert_eq!(held.folder_kind, Some(FolderKind::Fde));
    }

    #[test]
    fn an_organization_folder_is_counted_in_its_documents_and_sources() {
        let notes = [
            ("organization/_template.md", "type: role"),
            ("organization/roles/lead.md", "type: role"),
            ("organization/goals/faster.md", "type: goal"),
            ("organization/notes/plain.md", "title: Plain"),
        ]
        .map(|(path, frontmatter)| {
            let text = format!("---\n{frontmatter}\n---\n");
            document_row(path, text.into_bytes(), 1).into()
        });
        let sources = ["sources/a.md", "sources/b.pdf"].map(|path| source(path, 1, 1).into());
        let held = contents_of(&notes, &[], &sources);
        assert_eq!(
            (held.organization_document_count, held.source_count),
            (2, 2)
        );
        assert!(held.shape.sources && !held.shape.wiki);
        assert!(!contents_of(&notes, &[], &[]).shape.sources);
    }
}
