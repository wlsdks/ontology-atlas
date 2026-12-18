use std::collections::HashMap;

use answer_format::iso_time::parse_iso;
use folder_views::ConceptKind;

use super::{
    DatedNotes, DocDatesQuestion, DocDatesReply, EvidenceRows, GitFacts, RecentConcept, kind_of,
    position,
};

const DAY_MS: i64 = 24 * 60 * 60 * 1000;

/// The windows tried when the reader names none, widest first.
const WINDOW_DAYS: [u32; 3] = [7, 3, 1];

/// Answers `question` from what Git said; `None` when Git could not be read, so every note is dated
/// by its file. O(notes), and a sort of the recent concepts.
pub fn doc_dates(
    rows: &EvidenceRows,
    git: Option<&GitFacts>,
    question: &DocDatesQuestion,
) -> DocDatesReply {
    let committed = committed_at(rows, git);
    match *question {
        DocDatesQuestion::Dates => DocDatesReply::Dates {
            commits: by_commit(&committed),
        },
        DocDatesQuestion::Recent { now_ms, days } => recent(rows, &committed, now_ms, days),
    }
}

/// The last commit of each note, by position; `None` for a note its file dates.
fn committed_at<'a>(rows: &EvidenceRows, git: Option<&'a GitFacts>) -> Vec<Option<&'a str>> {
    let uncommitted = git.and_then(|git| git.uncommitted.as_ref());
    let dated = git.zip(uncommitted);
    rows.notes
        .iter()
        .map(|note| {
            let (git, uncommitted) = dated?;
            kind_of(note)?;
            if uncommitted.contains(&*note.path) {
                return None;
            }
            git.documents.get(&*note.path)?.last_changed_at.as_deref()
        })
        .collect()
}

/// In the order of each commit's first note.
fn by_commit(committed: &[Option<&str>]) -> Vec<DatedNotes> {
    let mut place: HashMap<&str, usize> = HashMap::new();
    let mut commits: Vec<DatedNotes> = Vec::new();
    for (at, committed_at) in committed.iter().enumerate() {
        let Some(committed_at) = *committed_at else {
            continue;
        };
        let next = commits.len();
        let of_commit = *place.entry(committed_at).or_insert(next);
        if of_commit == next {
            commits.push(DatedNotes {
                committed_at: committed_at.to_string(),
                notes: Vec::new(),
            });
        }
        if let Some(commit) = commits.get_mut(of_commit) {
            commit.notes.push(position(at));
        }
    }
    commits
}

/// A concept is dated by the note it comes from. Only the kinds a list of concepts has a row for
/// are counted, so a count never says more than the rows drawn.
fn recent(
    rows: &EvidenceRows,
    committed: &[Option<&str>],
    now_ms: i64,
    days: Option<u32>,
) -> DocDatesReply {
    let changed_at: HashMap<&str, i64> = rows
        .notes
        .iter()
        .zip(committed)
        .filter_map(|(note, committed_at)| {
            let changed_at = match committed_at {
                Some(committed_at) => parse_iso(committed_at)?,
                None => note.mtime,
            };
            Some((&*note.slug, changed_at))
        })
        .collect();
    let listed: Vec<(u32, Option<i64>)> = rows
        .concepts
        .iter()
        .enumerate()
        .filter(|(_, concept)| ConceptKind::of(&concept.kind).is_in_index())
        .map(|(at, concept)| {
            let age = changed_at
                .get(&*concept.source)
                .map(|changed_at| now_ms.saturating_sub(*changed_at));
            (position(at), age)
        })
        .collect();
    let within = |days: u32| -> Vec<(u32, i64)> {
        let window = -DAY_MS..=i64::from(days).saturating_mul(DAY_MS);
        listed
            .iter()
            .filter_map(|&(at, age)| Some((at, age.filter(|age| window.contains(age))?)))
            .collect()
    };
    let (window_days, recent) = match days {
        Some(days) => (days, within(days)),
        None => narrowed(listed.len(), within),
    };
    let mut concepts: Vec<RecentConcept> = recent
        .into_iter()
        .map(|(concept, age)| RecentConcept {
            concept,
            ago_days: u32::try_from(age.max(0) / DAY_MS).unwrap_or(u32::MAX),
        })
        .collect();
    concepts.sort_by_key(|recent| recent.ago_days);
    DocDatesReply::Recent {
        window_days,
        concepts,
    }
}

/// The widest window at most half of `listed` passes, never an empty one after one that held
/// something; the last stands even when most pass it.
fn narrowed(listed: usize, within: impl Fn(u32) -> Vec<(u32, i64)>) -> (u32, Vec<(u32, i64)>) {
    let [widest, narrower @ ..] = WINDOW_DAYS;
    let mut held = (widest, within(widest));
    for days in narrower {
        if held.1.len() * 2 <= listed {
            break;
        }
        let next = within(days);
        if next.is_empty() {
            break;
        }
        held = (days, next);
    }
    held
}
