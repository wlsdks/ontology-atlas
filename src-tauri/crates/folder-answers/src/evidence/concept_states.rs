use std::collections::{HashMap, HashSet};

use answer_format::iso_time::parse_iso;
use open_folder::DocumentRow;
use vault_validation::{
    Changes, EvidenceConcept, EvidencePair, Judgement, PathChange, Verdict, judge_concept,
    moved_pairs,
};

use super::{
    ChangedConcept, EvidenceReply, EvidenceRows, GitFacts, MovedCode, StaleNote, kind_of, position,
};

/// The kinds `validate_vault` counts: a recheck takes the stale notes of all three.
const RECHECKED_KINDS: [&str; 3] = ["domain", "capability", "element"];

/// Notes that are judged, each with the code it cites.
pub struct CitingNotes {
    notes: Vec<EvidenceConcept>,
    /// Of each, its place in the list it was taken from.
    positions: Vec<u32>,
}

impl CitingNotes {
    /// The note of each concept that has its own, in the order of the folder's concepts.
    /// O(concepts + cited paths).
    pub fn of_concepts(rows: &EvidenceRows) -> Self {
        let notes: HashMap<&str, &DocumentRow> = rows
            .notes
            .iter()
            .map(|note| (&*note.slug, &**note))
            .collect();
        let concepts = rows.concepts.iter().enumerate();
        Self::of(
            rows,
            concepts
                .filter(|(_, concept)| concept.has_own_document)
                .filter_map(|(at, concept)| Some((at, *notes.get(&*concept.source)?))),
        )
    }

    /// The notes a recheck may take, in the order of the folder's notes. O(notes + cited paths).
    pub fn of_rechecked(rows: &EvidenceRows) -> Self {
        let is_rechecked =
            |note: &DocumentRow| kind_of(note).is_some_and(|kind| RECHECKED_KINDS.contains(&kind));
        let notes = rows.notes.iter().map(|note| &**note).enumerate();
        Self::of(rows, notes.filter(|(_, note)| is_rechecked(note)))
    }

    fn of<'a>(rows: &EvidenceRows, notes: impl Iterator<Item = (usize, &'a DocumentRow)>) -> Self {
        let paths = rows.cited_paths();
        let (positions, notes) = notes
            .map(|(at, note)| {
                let note = EvidenceConcept {
                    slug: note.slug.to_string(),
                    kind: kind_of(note).unwrap_or_default().to_string(),
                    doc_path: note.path.to_string(),
                    evidence_paths: paths.cited_by(&note.slug, &note.frontmatter),
                };
                (position(at), note)
            })
            .unzip();
        Self { notes, positions }
    }

    /// Every cited path once, in the order first cited; empty when there is nothing to ask Git.
    pub fn cited_paths(&self) -> Vec<String> {
        let mut seen: HashSet<&str> = HashSet::new();
        self.notes
            .iter()
            .flat_map(|note| &note.evidence_paths)
            .filter(|path| seen.insert(path))
            .cloned()
            .collect()
    }

    /// The files Git dates after a note that cites them, with the commit that dates the note. Their
    /// text tells whether more than comments, imports or layout changed.
    pub fn moved_pairs(&self, git: &GitFacts) -> Vec<EvidencePair> {
        moved_pairs(&self.notes, changes(git))
    }

    /// `unchanged` holds the moved pairs that differ only in comments, imports or layout.
    pub fn states(&self, git: &GitFacts, unchanged: &HashSet<EvidencePair>) -> EvidenceReply {
        let mut current = Vec::new();
        let mut changed = Vec::new();
        for (note, &at) in self.notes.iter().zip(&self.positions) {
            let judged = judge_concept(note, changes(git), Some(unchanged));
            match judged.verdict {
                Verdict::Current => current.push(at),
                Verdict::Stale | Verdict::Missing => {
                    changed.extend(changed_concept(at, note, judged, git));
                }
                Verdict::Unknown => {}
            }
        }
        EvidenceReply::Measured { current, changed }
    }

    pub fn stale_notes(&self, git: &GitFacts, unchanged: &HashSet<EvidencePair>) -> EvidenceReply {
        let stale = |note: &EvidenceConcept| {
            let judged = judge_concept(note, changes(git), Some(unchanged));
            if judged.verdict != Verdict::Stale {
                return None;
            }
            let dated = git.documents.get(&note.doc_path)?;
            let moved = judged.moved.into_iter().map(|moved| MovedCode {
                commit: commit_of(git, &moved.path),
                path: moved.path,
            });
            Some(StaleNote {
                slug: note.slug.clone(),
                path: note.doc_path.clone(),
                commit: dated.last_commit.clone()?,
                changed_at: dated.last_changed_at.clone()?,
                moved: moved.collect(),
            })
        };
        EvidenceReply::StaleNotes {
            notes: self.notes.iter().filter_map(stale).collect(),
        }
    }
}

fn changes(git: &GitFacts) -> Changes<'_> {
    Changes {
        documents: &git.documents,
        cited: &git.cited,
    }
}

fn commit_of(git: &GitFacts, path: &str) -> Option<String> {
    git.cited
        .get(path)
        .and_then(|change: &PathChange| change.last_commit.clone())
}

fn changed_concept(
    at: u32,
    note: &EvidenceConcept,
    judged: Judgement,
    git: &GitFacts,
) -> Option<ChangedConcept> {
    let document_changed_at = git
        .documents
        .get(&note.doc_path)
        .and_then(|change| change.last_changed_at.clone());
    // The last to move is the concept's newest cause, the first cited one on a tie.
    let mut newest = None;
    for moved in &judged.moved {
        let moved_at = parse_iso(&moved.changed_at);
        if newest.is_none_or(|(_, latest)| moved_at > latest) {
            newest = Some((moved, moved_at));
        }
    }
    let Some((newest, _)) = newest else {
        let path = judged.gone.into_iter().next()?;
        // Its last commit is the one that deleted it.
        let changed_at = git
            .cited
            .get(&path)
            .and_then(|change| change.last_changed_at.clone());
        return Some(ChangedConcept {
            concept: at,
            path,
            gone: true,
            first_path: None,
            changed_at,
            commit: None,
            document_changed_at,
        });
    };
    Some(ChangedConcept {
        concept: at,
        path: newest.path.clone(),
        gone: false,
        first_path: judged
            .moved
            .first()
            .filter(|first| first.path != newest.path)
            .map(|first| first.path.clone()),
        changed_at: Some(newest.changed_at.clone()),
        commit: commit_of(git, &newest.path),
        document_changed_at,
    })
}
