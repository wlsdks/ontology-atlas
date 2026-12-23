//! How a person's approvals stand, by `vault_document::schema::review_currentness`, which the MCP
//! server reads by too. A mark means that no Atlas tool an agent can call wrote it; it is never
//! proof of who did.

use std::sync::Arc;

use open_folder::DocumentRow;
use serde::Serialize;
use vault_document::schema::{
    Currentness, REVIEW_NOTE_KEY, REVIEW_STATE_CONFIRMED, REVIEW_STATE_HUMAN_DECIDES,
    REVIEW_STATE_KEY, REVIEWED_BY_KEY, review_currentness, review_digest,
};

use super::note_text::NoteReader;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "kebab-case")]
pub enum ReviewQueueReason {
    /// An agent left the decision to a person.
    Raised,
    /// The document no longer says what was approved.
    ChangedSinceReview,
    /// The approved document cannot be read, so nothing is known of its approval.
    Unverifiable,
}

/// A document that waits for a person.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct ReviewQueueRow {
    pub slug: String,
    pub title: String,
    pub reason: ReviewQueueReason,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub note: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub reviewed_by: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(ts_rs::TS))]
#[serde(rename_all = "kebab-case")]
pub enum ReviewStanding {
    NotConfirmed,
    Current,
    ChangedSinceReview,
    /// Approved without a binding, as one written by hand is: neither current nor changed.
    Unknown,
    /// Approved, and the document cannot be read now.
    Unreadable,
}

/// Raised and drifted approvals, and beside them the slugs of the approvals that still hold, both in
/// the folder's order; a document without a mark waits for nobody. O(notes) plus the files of the
/// documents approved with a binding.
pub(super) fn reviews(
    notes: &[Arc<DocumentRow>],
    reader: &NoteReader,
) -> (Vec<ReviewQueueRow>, Vec<String>) {
    let mut rows = Vec::new();
    let mut current = Vec::new();
    for note in notes {
        match note.frontmatter.text(REVIEW_STATE_KEY) {
            Some(REVIEW_STATE_HUMAN_DECIDES) => rows.push(ReviewQueueRow {
                note: stated(note, REVIEW_NOTE_KEY),
                ..row_of(note, ReviewQueueReason::Raised)
            }),
            Some(REVIEW_STATE_CONFIRMED) => match review_standing(note, reader) {
                ReviewStanding::ChangedSinceReview => rows.push(ReviewQueueRow {
                    reviewed_by: stated(note, REVIEWED_BY_KEY),
                    ..row_of(note, ReviewQueueReason::ChangedSinceReview)
                }),
                ReviewStanding::Unreadable => {
                    rows.push(row_of(note, ReviewQueueReason::Unverifiable));
                }
                ReviewStanding::Current => current.push(note.slug.to_string()),
                ReviewStanding::NotConfirmed | ReviewStanding::Unknown => {}
            },
            _ => {}
        }
    }
    (rows, current)
}

fn row_of(note: &DocumentRow, reason: ReviewQueueReason) -> ReviewQueueRow {
    ReviewQueueRow {
        slug: note.slug.to_string(),
        title: note.title.to_string(),
        reason,
        note: None,
        reviewed_by: None,
    }
}

fn stated(note: &DocumentRow, key: &str) -> Option<String> {
    let text = note.frontmatter.text(key).filter(|text| !text.is_empty())?;
    Some(text.to_string())
}

/// Reads the note's file only for an approval that carries a binding to check.
pub(super) fn review_standing(note: &DocumentRow, reader: &NoteReader) -> ReviewStanding {
    match review_currentness(&note.frontmatter, "") {
        Currentness::NotConfirmed => return ReviewStanding::NotConfirmed,
        Currentness::Unknown => return ReviewStanding::Unknown,
        Currentness::Current | Currentness::ChangedSinceReview => {}
    }
    let Some(document) = reader.document(&note.path) else {
        return ReviewStanding::Unreadable;
    };
    // The keys and the body of one read: a row one save behind would call its own change drift.
    match review_currentness(document.frontmatter(), &document.body()) {
        Currentness::NotConfirmed => ReviewStanding::NotConfirmed,
        Currentness::Unknown => ReviewStanding::Unknown,
        Currentness::Current => ReviewStanding::Current,
        Currentness::ChangedSinceReview => ReviewStanding::ChangedSinceReview,
    }
}

/// What an approval of the note as its file stands now is bound to.
pub(super) fn digest_now(note: &DocumentRow, reader: &NoteReader) -> Option<String> {
    let document = reader.document(&note.path)?;
    Some(review_digest(document.frontmatter(), &document.body()))
}
