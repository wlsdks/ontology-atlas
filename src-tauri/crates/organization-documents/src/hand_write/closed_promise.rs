//! The end of a promise stated by hand: a commitment's `state` moved to `done` or `dropped`,
//! resting on one typed sentence as every other hand write does.

use super::{
    ClaimNote, HandRefusal, HandWrite, basis_and_speaker, claim_with_note, day_up_to_today,
    double_quoted, free_note, plain_or_quoted, sentence_of,
};
use crate::folder_read::FolderRead;
use crate::folder_reading::Reading;
use crate::shape::{Day, DocumentType, STATE, is_closed_state};

/// How a promise ended: `state` (`done` or `dropped`) of the commitment `promise` on `when`, as
/// `basis` (`said` by the role `by`, or `seen`), in `sentence`, stated on `today`.
#[derive(Debug, Clone, Copy)]
pub struct ClosingRequest<'a> {
    pub promise: &'a str,
    pub state: &'a str,
    pub basis: &'a str,
    pub by: Option<&'a str>,
    pub when: &'a str,
    pub sentence: &'a str,
    pub today: &'a Day,
}

/// The note the end rests on, and the write: the note created, the commitment with the `state`
/// appended, and the read log with the note entered, in that order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ClosedPromise {
    pub note: String,
    pub write: HandWrite,
}

/// The end of an open promise, made from one read as [`super::new_relation`] makes a relation. A
/// commitment's newest state is its answer, so a day before the standing state would leave the
/// promise open and is refused.
pub fn close_promise(
    folder: &FolderRead,
    log: Option<&str>,
    request: &ClosingRequest<'_>,
    taken: impl Fn(&str) -> bool,
) -> Result<ClosedPromise, HandRefusal> {
    let ClosingRequest {
        promise,
        state,
        basis,
        by,
        when,
        sentence,
        today,
    } = *request;
    let read = folder
        .document(promise)
        .filter(|read| read.judgement.kind.is_some())
        .ok_or_else(|| HandRefusal::NotADocument(promise.to_string()))?;
    if read.judgement.kind != Some(DocumentType::Commitment) {
        return Err(HandRefusal::NotAPromise(promise.to_string()));
    }
    if !is_closed_state(state) {
        return Err(HandRefusal::NotAnEnd(state.to_string()));
    }
    let reading = Reading::new(folder, today);
    let standing = reading
        .position(promise)
        .map_or_default(|at| reading.standing(at, STATE));
    if let Some(end) = standing.iter().find(|claim| is_closed_state(&claim.answer)) {
        return Err(HandRefusal::AlreadyClosed(end.answer.clone()));
    }
    let (basis, speaker) = basis_and_speaker(folder, basis, by)?;
    day_up_to_today(when, today)?;
    if let Some(newer) = standing.iter().find(|claim| claim.when.as_str() > when) {
        return Err(HandRefusal::NewerState(newer.when.clone()));
    }
    let sentence = sentence_of(sentence)?;
    let note = free_note(folder, when, &taken)?;
    let mut fields: Vec<(&str, String)> = vec![
        ("says", STATE.to_string()),
        ("value", double_quoted(state)),
        ("basis", basis.name().to_string()),
    ];
    if let Some(speaker) = &speaker {
        fields.push(("by", plain_or_quoted(speaker.slug)));
    }
    fields.extend([
        ("when", when.to_string()),
        ("source", plain_or_quoted(&note)),
        ("quote", double_quoted(sentence)),
    ]);
    let write = claim_with_note(
        folder,
        read,
        log,
        &ClaimNote {
            path: &note,
            when,
            speaker: speaker.as_ref().map(|speaker| speaker.title.as_str()),
            sentence,
        },
        &fields,
        today,
    )?;
    Ok(ClosedPromise { note, write })
}
