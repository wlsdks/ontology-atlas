//! What the validator, the meaning findings and the review marks say of the folder Rust holds, and
//! which documents each of a screen's lists shows. Every question is answered from the rows the
//! folder already holds, beside the few notes an answer names, read again from the folder.
//!
//! [`ask`] takes what an answer needs from the held folder, which costs a pointer per note;
//! [`FolderAsked::answer`] does the work and needs the folder no more, so a save never waits for it.

mod beside;
mod code_entry;
mod document_lists;
mod document_problems;
mod note_details;
mod note_text;
mod position_set;
mod problem_counts;
mod reviews;

use std::path::PathBuf;
use std::sync::Arc;

use open_folder::{DocumentRow, NotMappedAreas, OpenFolder, document_row};
use serde::{Deserialize, Serialize};

pub use beside::{BesideNote, BesideTie};
pub use code_entry::{CodeEntry, CodeEntryAsked, CodeRange, ask_code_entry};
pub use document_lists::{DocumentCollection, DocumentLists, ListCounts, MeaningGaps};
pub use document_problems::{
    DocumentDraft, DocumentIssue, DocumentProblems, HeadFault, IssueSeverity, MisfiledReference,
    UnreadLine,
};
pub use note_details::{NoteDetails, NoteHeading};
pub use position_set::PositionSet;
pub use problem_counts::{DocumentWithError, ProblemCounts};
pub use reviews::{ReviewQueueReason, ReviewQueueRow, ReviewStanding};

use note_text::NoteReader;

/// A note an answer needs could not be read from the folder.
pub const NOTE_UNREAD: &str = "note-unread";
/// The folder holds no note of the slug asked about.
pub const NOTE_UNKNOWN: &str = "note-unknown";
/// A question named more than [`NOTES_PER_QUESTION_MAX`] notes.
pub const TOO_MANY_NOTES: &str = "too-many-notes";

/// The most notes one question may name: each is read from its file now, so a longer list is asked
/// in parts and other questions are answered between them.
pub const NOTES_PER_QUESTION_MAX: usize = 64;

/// One question about what is wrong with, or unsaid in, the open folder.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ValidationQuestion {
    /// How many problems the folder has.
    Counts,
    /// The problems of one document's frontmatter, as it stands or as an edit would save it.
    Document {
        slug: String,
        #[cfg_attr(feature = "typescript", ts(optional = nullable))]
        draft: Option<DocumentDraft>,
    },
    /// Which documents each list shows, and the document an address names.
    Lists {
        preferred: DocumentCollection,
        /// An address no document has as its slug.
        #[cfg_attr(feature = "typescript", ts(optional = nullable))]
        address: Option<String>,
    },
    /// Which concepts have no definition, or no domain where their kind needs one.
    Gaps,
    /// The documents a person is asked to decide or to look at again.
    Reviews,
    /// How one document's approval stands.
    Review { slug: String },
    /// What an approval of the document as it stands in its file is bound to.
    ReviewDigest { slug: String },
    /// Each note's line on what is not on the map yet, read from its file now. At most
    /// [`NOTES_PER_QUESTION_MAX`] notes.
    NotMapped { slugs: Vec<String> },
    /// What each note's page and cards show of its body, read from its file now. At most
    /// [`NOTES_PER_QUESTION_MAX`] notes.
    NoteDetails { slugs: Vec<String> },
    /// What a person reads beside the document `slug` while it asks them `text`, each document named
    /// in `locale`.
    Beside {
        slug: String,
        text: String,
        locale: String,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum ValidationAnswer {
    Counts(ProblemCounts),
    Document(DocumentProblems),
    Lists(DocumentLists),
    Gaps(MeaningGaps),
    Reviews {
        rows: Vec<ReviewQueueRow>,
        /// The slugs of the documents whose approval still describes what they say.
        current: Vec<String>,
    },
    Review {
        standing: ReviewStanding,
    },
    ReviewDigest {
        digest: String,
    },
    NotMapped {
        notes: Vec<NotMappedNote>,
    },
    /// In the order asked; `null` for a note that could not be read.
    NoteDetails {
        notes: Vec<Option<NoteDetails>>,
    },
    /// The concepts the question names, then the documents tied to the asking one.
    Beside {
        notes: Vec<BesideNote>,
    },
}

/// What one note says is not on the map yet.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct NotMappedNote {
    pub slug: String,
    /// False when the note could not be read, which says nothing about what is left.
    pub read: bool,
    #[cfg_attr(feature = "typescript", ts(type = "NotMappedAreas | null"))]
    pub areas: Option<NotMappedAreas>,
}

/// A question with what its answer needs of the folder.
#[derive(Debug)]
pub struct FolderAsked {
    root: PathBuf,
    notes: Vec<Arc<DocumentRow>>,
    question: ValidationQuestion,
}

/// Takes what the answer to `question` needs of `folder`. O(notes), one pointer each.
pub fn ask(folder: &OpenFolder, question: ValidationQuestion) -> FolderAsked {
    FolderAsked {
        root: folder.root_path().to_path_buf(),
        notes: folder.notes().to_vec(),
        question,
    }
}

impl ValidationQuestion {
    fn names_too_many_notes(&self) -> bool {
        match self {
            Self::NotMapped { slugs } | Self::NoteDetails { slugs } => {
                slugs.len() > NOTES_PER_QUESTION_MAX
            }
            _ => false,
        }
    }
}

impl FolderAsked {
    /// The answer, or the code of why there is none. O(notes) plus the notes read: the approved
    /// ones for `Reviews`, the ones named for the questions that name some.
    pub fn answer(self) -> Result<ValidationAnswer, &'static str> {
        let Self {
            root,
            notes,
            question,
        } = self;
        if question.names_too_many_notes() {
            return Err(TOO_MANY_NOTES);
        }
        let reader = NoteReader::of(&root);
        Ok(match question {
            ValidationQuestion::Counts => {
                ValidationAnswer::Counts(problem_counts::problem_counts(&notes))
            }
            ValidationQuestion::Document { slug, draft } => {
                let note = note_of(&notes, &slug)?;
                let problems = document_problems::document_problems(&notes, note, draft.as_ref());
                ValidationAnswer::Document(problems)
            }
            ValidationQuestion::Lists { preferred, address } => ValidationAnswer::Lists(
                document_lists::document_lists(&notes, preferred, address.as_deref()),
            ),
            ValidationQuestion::Gaps => {
                ValidationAnswer::Gaps(document_lists::meaning_gaps(&notes))
            }
            ValidationQuestion::Reviews => {
                let (rows, current) = reviews::reviews(&notes, &reader);
                ValidationAnswer::Reviews { rows, current }
            }
            ValidationQuestion::Review { slug } => ValidationAnswer::Review {
                standing: reviews::review_standing(note_of(&notes, &slug)?, &reader),
            },
            ValidationQuestion::ReviewDigest { slug } => ValidationAnswer::ReviewDigest {
                digest: reviews::digest_now(note_of(&notes, &slug)?, &reader).ok_or(NOTE_UNREAD)?,
            },
            ValidationQuestion::NotMapped { slugs } => ValidationAnswer::NotMapped {
                notes: slugs
                    .into_iter()
                    .map(|slug| not_mapped_note(slug, &reader))
                    .collect(),
            },
            ValidationQuestion::NoteDetails { slugs } => ValidationAnswer::NoteDetails {
                notes: slugs
                    .iter()
                    .map(|slug| note_details::note_details(slug, &reader))
                    .collect(),
            },
            ValidationQuestion::Beside { slug, text, locale } => ValidationAnswer::Beside {
                notes: beside::beside(&notes, note_of(&notes, &slug)?, &text, &locale, &reader),
            },
        })
    }
}

fn note_of<'n>(notes: &'n [Arc<DocumentRow>], slug: &str) -> Result<&'n DocumentRow, &'static str> {
    notes
        .iter()
        .find(|note| &*note.slug == slug)
        .map(Arc::as_ref)
        .ok_or(NOTE_UNKNOWN)
}

/// Read by the rule every row is made by, so a fresh read and the next row cannot disagree.
fn not_mapped_note(slug: String, reader: &NoteReader) -> NotMappedNote {
    let path = format!("{slug}.md");
    let row = reader
        .bytes(&path)
        .map(|bytes| document_row(&path, bytes, 0));
    NotMappedNote {
        read: row.is_some(),
        areas: row.and_then(|row| row.not_mapped_areas),
        slug,
    }
}

#[cfg(test)]
mod tests;
