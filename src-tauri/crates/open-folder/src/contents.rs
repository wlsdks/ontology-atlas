//! What a folder holds, counted from the rows of each revision: O(notes), no text read.

use std::sync::Arc;

use organization_documents::{DocumentType, is_organization_document, is_taught_job, visible_text};
use vault_document::schema::{MAP_KINDS, ORGANIZATION_DIR, kind_absent_by_contract};

use crate::graph::kind_of;
use crate::rows::{
    ConceptRow, DocumentRow, FolderContents, FolderKind, FolderShape, SourceFileRow,
};
use crate::splices::position;
use vault_document::nfc;
use vault_document::tail_of;

const WIKI_DIR: &str = "wiki";
/// The vault's own README names a kind and is no concept.
const README_KIND: &str = "vault-readme";
/// The start screen names no more jobs than these, and its folder record keeps what it names.
const JOB_NAMES: usize = 12;
/// Characters of one job's name, the ellipsis of a cut one among them.
const JOB_NAME_CHARS: usize = 40;

/// `concepts` are the folder's graph, so the count is the one the map and its list state.
pub(crate) fn contents_of(
    notes: &[Arc<DocumentRow>],
    concepts: &[Arc<ConceptRow>],
    sources: &[Arc<SourceFileRow>],
) -> FolderContents {
    let mut shape = FolderShape::default();
    let mut organization_documents = 0;
    let mut job_titles = Vec::new();
    for note in notes {
        let kind = kind_of(&note.frontmatter);
        let is_wiki = is_under(&note.slug, WIKI_DIR);
        shape.wiki |= is_wiki;
        if is_under(&note.slug, ORGANIZATION_DIR) {
            shape.organization |= is_organization_note(note);
            organization_documents += u32::from(is_drawn_organization_document(note));
            let said = |key| note.frontmatter.text(key);
            if is_taught_job(&note.slug, said("type"), said("title")) {
                job_titles.extend(said("title"));
            }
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
        taught_job_count: position(job_titles.len()),
        taught_job_names: job_names(&job_titles),
        source_count: position(sources.len()),
        folder_kind,
        shape,
    }
}

/// The first names in code point order, as a person sees them. Composed before it is cut, or a
/// decomposed Korean syllable would lose its end.
fn job_names(titles: &[&str]) -> Vec<String> {
    let mut names: Vec<String> = titles
        .iter()
        .map(|title| nfc(&visible_text(title)).into_owned())
        .collect();
    names.sort_unstable();
    names.truncate(JOB_NAMES);
    for name in &mut names {
        if name.chars().count() > JOB_NAME_CHARS {
            *name = name.chars().take(JOB_NAME_CHARS - 1).chain(['…']).collect();
        }
    }
    names
}

fn is_under(slug: &str, folder: &str) -> bool {
    slug.strip_prefix(folder)
        .is_some_and(|rest| rest.starts_with('/'))
}

/// The folder's furniture (`_template.md`) or a note that says what it is: prose about a company in a
/// folder called `organization` makes no organization folder.
fn is_organization_note(note: &DocumentRow) -> bool {
    tail_of(&note.slug).starts_with('_')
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
        let cases: [(&str, &str, FolderShape); 17] = [
            ("project.md", "kind: project", map),
            ("notes/a.md", "kind: invented", map),
            ("notes/a.md", "title: A", none),
            ("notes/a.md", "kind: '  '", none),
            ("README.md", "kind: vault-readme", none),
            ("wiki/_template.md", "kind: domain", wiki),
            ("wikis/a.md", "title: A", none),
            ("deliverables/plan.md", "kind: capability", none),
            ("automations/weekly.md", "kind: capability", none),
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

    fn names_of(titles: &[&str]) -> (u32, Vec<String>) {
        let notes: Vec<_> = titles
            .iter()
            .enumerate()
            .map(|(at, title)| {
                (
                    format!("organization/rules/{at}.md"),
                    format!("type: rules\ntitle: \"{title}\""),
                )
            })
            .collect();
        let held = contents(
            &notes
                .iter()
                .map(|(path, frontmatter)| (&**path, &**frontmatter))
                .collect::<Vec<_>>(),
        );
        (held.taught_job_count, held.taught_job_names)
    }

    #[test]
    fn the_jobs_are_named_as_a_person_sees_them_and_sorted() {
        let decomposed = "\u{1100}\u{1167}\u{11ab}\u{110c}\u{1165}\u{11a8}";
        let (count, names) =
            names_of(&["  Weekly \u{200b} stock ", decomposed, "Quotes", "Quotes"]);
        assert_eq!(count, 4);
        assert_eq!(names, ["Quotes", "Quotes", "Weekly stock", "견적"]);
        assert_eq!(names_of(&[]), (0, Vec::new()));
    }

    #[test]
    fn a_long_name_is_composed_and_then_cut_to_forty_characters() {
        let whole = "가".repeat(40);
        assert_eq!(names_of(&[&whole]).1, [&*whole]);
        let decomposed = "\u{1100}\u{1161}".repeat(41);
        assert_eq!(
            names_of(&[&decomposed]).1,
            [format!("{}…", "가".repeat(39))]
        );
    }

    #[test]
    fn twelve_jobs_are_named_and_every_one_is_counted() {
        let titles: Vec<_> = (0..14).rev().map(|at| format!("Job {at:02}")).collect();
        let (count, names) = names_of(&titles.iter().map(|title| &**title).collect::<Vec<_>>());
        assert_eq!((count, names.len()), (14, 12));
        assert_eq!((&*names[0], &*names[11]), ("Job 00", "Job 11"));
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
