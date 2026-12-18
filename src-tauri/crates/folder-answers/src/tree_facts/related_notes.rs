use std::sync::Arc;

use answer_format::collation::korean;
use folder_views::{Document, NameOrder, RelatedDocuments, RelatedReason, RelatedTo};
use open_folder::DocumentRow;
use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;

/// No screen lists more notes of one project than this.
pub const RELATED_NOTES_MAX: u32 = 50;

/// Notes as sure as each other come in the order of every list of the app.
const SLUG_ORDER: NameOrder = NameOrder::new(korean::compare_text, korean::sort_key);

/// Why a note is about the project, by the name its row shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
pub enum RelatedNoteReason {
    /// Its frontmatter names the project.
    #[serde(rename = "frontmatter.projects")]
    Frontmatter,
    /// It links to the project.
    #[serde(rename = "wikilink")]
    Link,
    /// Its summary names the project's address.
    #[serde(rename = "project-url")]
    Address,
    #[serde(rename = "title")]
    Title,
    #[serde(rename = "summary")]
    Summary,
    #[serde(rename = "tag")]
    Tag,
}

impl From<RelatedReason> for RelatedNoteReason {
    fn from(reason: RelatedReason) -> Self {
        match reason {
            RelatedReason::Frontmatter => Self::Frontmatter,
            RelatedReason::Link => Self::Link,
            RelatedReason::Address => Self::Address,
            RelatedReason::Title => Self::Title,
            RelatedReason::Summary => Self::Summary,
            RelatedReason::Tag => Self::Tag,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
pub struct RelatedNote {
    pub slug: Box<str>,
    /// Every reason that holds, the surest first.
    pub reasons: Vec<RelatedNoteReason>,
}

/// O(notes): nothing is held between asks, since a project's drawer asks for one short list.
pub(super) fn related_notes(
    notes: &[Arc<DocumentRow>],
    names: Vec<String>,
    title: Option<String>,
    limit: u32,
) -> Vec<RelatedNote> {
    let related = RelatedDocuments::new(
        &RelatedTo { names, title },
        SLUG_ORDER,
        notes.iter().map(|note| document(note)),
    );
    related
        .top(limit.min(RELATED_NOTES_MAX) as usize)
        .iter()
        .map(|found| RelatedNote {
            slug: found.slug.clone(),
            reasons: found.reasons.iter().copied().map(Into::into).collect(),
        })
        .collect()
}

/// The note as the lists of the folder read it: an empty description counts as none.
fn document(note: &DocumentRow) -> Document<'_, Arc<str>> {
    let written = note.description.as_deref().filter(|text| !text.is_empty());
    Document {
        slug: &note.slug,
        path: &note.path,
        title: &note.title,
        summary: written
            .or(note.definition_preview.as_deref())
            .unwrap_or_default(),
        tags: &note.tags,
        links_out: &note.links_out,
        frontmatter: &note.frontmatter,
    }
}

#[cfg(test)]
mod tests {
    use confined_files::{MemoryFileIn, MemoryFolder};
    use open_folder::{Cancellation, FolderMessage, OpenFolder};

    use super::*;
    use crate::tree_facts::{TreeFactsQuestion, TreeFactsReply, tree_facts};

    fn asked(files: &[(&str, &str)], limit: u32) -> Vec<(String, Vec<RelatedNoteReason>)> {
        let files = files.iter().map(|(path, text)| MemoryFileIn {
            relative: (*path).to_string(),
            modified_ms: 1,
            bytes: Some(text.as_bytes().to_vec()),
        });
        let files = MemoryFolder::new(files.collect()).unwrap();
        let mut folder = OpenFolder::new(files.root(), 1);
        folder.open(&Cancellation::default(), &mut |_: FolderMessage| {});
        let question = TreeFactsQuestion::RelatedNotes {
            names: vec!["store".to_string(), "shop".to_string()],
            title: Some("Online Store".to_string()),
            limit,
        };
        let TreeFactsReply::RelatedNotes { notes } = tree_facts(&folder, question);
        notes
            .into_iter()
            .map(|note| (note.slug.into(), note.reasons))
            .collect()
    }

    #[test]
    fn a_note_is_weighed_by_its_description_or_else_by_its_first_paragraph() {
        let files = [
            (
                "described.md",
                "---\ndescription: The online store as sold.\n---\n\nOther words.\n",
            ),
            (
                "opening.md",
                "---\ntitle: Opening\n---\n\n# Opening\n\nHow the online store opens.\n",
            ),
            (
                "hidden.md",
                "---\ndescription: Nothing here.\n---\n\nThe online store is below.\n",
            ),
            ("named.md", "---\nprojects: [Shop]\n---\n\n# Named\n"),
        ];
        assert_eq!(
            asked(&files, 5),
            [
                ("named".to_string(), vec![RelatedNoteReason::Frontmatter]),
                ("described".to_string(), vec![RelatedNoteReason::Summary]),
                ("opening".to_string(), vec![RelatedNoteReason::Summary]),
            ]
        );
    }

    #[test]
    fn no_more_notes_than_asked_for_are_answered() {
        let text = "---\ntags: [store]\n---\n\n# Note\n";
        let files = [("a.md", text), ("b.md", text), ("c.md", text)];
        assert_eq!(asked(&files, 2).len(), 2);
    }
}
