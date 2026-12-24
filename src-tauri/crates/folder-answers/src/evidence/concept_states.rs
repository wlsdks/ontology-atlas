use std::collections::{HashMap, HashSet};

use answer_format::iso_time::parse_iso;
use open_folder::DocumentRow;
use vault_validation::{
    Changes, EvidenceConcept, EvidencePair, Judgement, PathChange, Verdict, judge_concept,
    moved_pairs,
};

use super::{
    AROUND, ChangedConcept, CodeFacts, CodeSource, EvidenceReply, EvidenceRows, GitFacts,
    MovedCode, SourceChoice, StaleNote, UntoldConcept, kind_of, position,
};

/// The kinds `validate_vault` counts: a recheck takes the stale notes of all three.
const RECHECKED_KINDS: [&str; 3] = ["domain", "capability", "element"];

/// Notes that are judged, each with the code it cites.
pub struct CitingNotes {
    notes: Vec<EvidenceConcept>,
    /// Of each, its place in the list it was taken from.
    positions: Vec<u32>,
    /// Of each, the source its code is in.
    sources: Vec<usize>,
}

/// Per source, the pairs whose file differs only in comments, imports or layout.
pub type UnchangedPairs = [HashSet<EvidencePair>];

impl CitingNotes {
    /// The note of each concept that has its own, in the order of the folder's concepts.
    /// O(concepts + cited paths).
    pub fn of_concepts(rows: &EvidenceRows, choice: &SourceChoice) -> Self {
        let notes: HashMap<&str, &DocumentRow> = rows
            .notes
            .iter()
            .map(|note| (&*note.slug, &**note))
            .collect();
        let concepts = rows.concepts.iter().enumerate();
        Self::of(
            rows,
            choice,
            concepts
                .filter(|(_, concept)| concept.has_own_document)
                .filter_map(|(at, concept)| Some((at, *notes.get(&*concept.source)?))),
        )
    }

    /// The notes a recheck may take, in the order of the folder's notes. O(notes + cited paths).
    pub fn of_rechecked(rows: &EvidenceRows, choice: &SourceChoice) -> Self {
        let is_rechecked =
            |note: &DocumentRow| kind_of(note).is_some_and(|kind| RECHECKED_KINDS.contains(&kind));
        let notes = rows.notes.iter().map(|note| &**note).enumerate();
        Self::of(rows, choice, notes.filter(|(_, note)| is_rechecked(note)))
    }

    fn of<'a>(
        rows: &EvidenceRows,
        choice: &SourceChoice,
        notes: impl Iterator<Item = (usize, &'a DocumentRow)>,
    ) -> Self {
        let paths = rows.cited_paths();
        let of_note = rows.note_sources(choice);
        let mut sources = Vec::new();
        let (positions, notes) = notes
            .map(|(at, note)| {
                sources.push(of_note.of(&note.slug));
                let note = EvidenceConcept {
                    slug: note.slug.to_string(),
                    kind: kind_of(note).unwrap_or_default().to_string(),
                    doc_path: note.path.to_string(),
                    evidence_paths: paths.judged_by(&note.slug, &note.frontmatter),
                };
                (position(at), note)
            })
            .unzip();
        Self {
            notes,
            positions,
            sources,
        }
    }

    /// Whether any note cites code, so there is something to ask Git.
    pub fn cite_code(&self) -> bool {
        self.documents().next().is_some()
    }

    /// The path of every note that cites code, whose date its files are compared with.
    pub fn documents(&self) -> impl Iterator<Item = &str> {
        let citing = self
            .notes
            .iter()
            .filter(|note| !note.evidence_paths.is_empty());
        citing.map(|note| note.doc_path.as_str())
    }

    /// Every path cited in `source` once, in the order first cited.
    pub fn cited_paths(&self, source: usize) -> Vec<String> {
        let mut seen: HashSet<&str> = HashSet::new();
        self.in_source(source)
            .flat_map(|note| &note.evidence_paths)
            .filter(|path| seen.insert(path))
            .cloned()
            .collect()
    }

    fn in_source(&self, source: usize) -> impl Iterator<Item = &EvidenceConcept> {
        self.notes
            .iter()
            .zip(&self.sources)
            .filter(move |(_, of_note)| **of_note == source)
            .map(|(note, _)| note)
    }

    /// Per source, the files Git dates after a note that cites them, with the commit that dates the
    /// note. Their text tells whether more than comments, imports or layout changed.
    pub fn moved_pairs(&self, git: &GitFacts) -> Vec<Vec<EvidencePair>> {
        git.code
            .iter()
            .enumerate()
            .map(|(source, code)| {
                let notes: Vec<EvidenceConcept> = self.in_source(source).cloned().collect();
                moved_pairs(&notes, changes(git, code))
            })
            .collect()
    }

    /// Each note with its position, the source of its code and how it stands on it.
    fn judged<'a>(
        &'a self,
        git: &'a GitFacts,
        unchanged: &'a UnchangedPairs,
    ) -> impl Iterator<Item = (&'a EvidenceConcept, u32, usize, &'a CodeFacts, Judgement)> {
        let notes = self.notes.iter().zip(&self.positions).zip(&self.sources);
        notes.filter_map(|((note, &at), &source)| {
            let code = git.code.get(source)?;
            let judged = judge_concept(note, changes(git, code), unchanged.get(source));
            Some((note, at, source, code, judged))
        })
    }

    /// `unchanged` holds the moved pairs that differ only in comments, imports or layout.
    pub fn states(&self, git: &GitFacts, unchanged: &UnchangedPairs) -> EvidenceReply {
        let mut current = Vec::new();
        let mut changed = Vec::new();
        let mut untold = Vec::new();
        for (note, at, source, code, judged) in self.judged(git, unchanged) {
            match judged.verdict {
                Verdict::Current => current.push(at),
                Verdict::Stale | Verdict::Missing => {
                    changed.extend(changed_concept(
                        (at, position(source)),
                        note,
                        &judged,
                        git,
                        code,
                    ));
                }
                Verdict::Unknown => {
                    untold.extend(untold_by(note, source, git).map(|by| UntoldConcept {
                        concept: at,
                        source: position(by),
                    }));
                }
            }
        }
        let is_cited = |source| {
            self.in_source(source)
                .any(|note| !note.evidence_paths.is_empty())
        };
        let sources = git
            .code
            .iter()
            .enumerate()
            .map(|(source, code)| CodeSource {
                cited: is_cited(source),
                ..code.source.clone()
            });
        EvidenceReply::Measured {
            current,
            changed,
            untold,
            sources: sources.collect(),
        }
    }

    pub fn stale_notes(&self, git: &GitFacts, unchanged: &UnchangedPairs) -> EvidenceReply {
        let stale =
            |(note, _, _, code, judged): (&EvidenceConcept, _, _, &CodeFacts, Judgement)| {
                if judged.verdict != Verdict::Stale {
                    return None;
                }
                let dated = git.documents.get(&note.doc_path)?;
                let commit = dated.last_commit.clone()?;
                let moved = judged.moved.into_iter().map(|moved| MovedCode {
                    commit: commit_of(code, &moved.path),
                    path: code.name_now(&moved.path).to_string(),
                    earlier_names: earlier_names(code, &moved.path),
                });
                Some(StaleNote {
                    slug: note.slug.clone(),
                    path: note.doc_path.clone(),
                    changed_at: dated.last_changed_at.clone()?,
                    source: code.source.connected.then(|| code.source.root.clone()),
                    compared_from: code.compared_from(&commit).map(ToString::to_string),
                    commit,
                    moved: moved.collect(),
                })
            };
        EvidenceReply::StaleNotes {
            notes: self.judged(git, unchanged).filter_map(stale).collect(),
        }
    }
}

/// The source that leaves `note` untold: its own when that is out of reach, else the one whose
/// history is cut short before the note or its code last changed; `None` when what is missing was
/// never committed. A note written since and not committed counts too: nothing here tells it from an
/// old one.
fn untold_by(note: &EvidenceConcept, source: usize, git: &GitFacts) -> Option<usize> {
    if !git.code.get(source)?.source.reached {
        return (!note.evidence_paths.is_empty()).then_some(source);
    }
    let is_undated = |change: Option<&PathChange>| {
        change.is_some_and(|change| change.exists && change.last_commit.is_none())
    };
    let cut = if is_undated(git.documents.get(&note.doc_path)) {
        AROUND
    } else {
        let cited = &git.code.get(source)?.cited;
        let mut paths = note.evidence_paths.iter();
        paths.find(|path| is_undated(cited.get(*path)))?;
        source
    };
    git.code.get(cut)?.is_cut_short.then_some(cut)
}

fn earlier_names(code: &CodeFacts, cited: &str) -> Vec<String> {
    let later = code.later_names(cited);
    let every = std::iter::once(cited).chain(later.iter().map(String::as_str));
    every.take(later.len()).map(ToString::to_string).collect()
}

fn changes<'a>(git: &'a GitFacts, code: &'a CodeFacts) -> Changes<'a> {
    Changes {
        documents: &git.documents,
        cited: &code.cited,
    }
}

fn commit_of(code: &CodeFacts, path: &str) -> Option<String> {
    code.cited
        .get(path)
        .and_then(|change: &PathChange| change.last_commit.clone())
}

fn changed_concept(
    (concept, source): (u32, u32),
    note: &EvidenceConcept,
    judged: &Judgement,
    git: &GitFacts,
    code: &CodeFacts,
) -> Option<ChangedConcept> {
    let document_changed_at = git
        .documents
        .get(&note.doc_path)
        .and_then(|change| change.last_changed_at.clone());
    let last_moved = judged.last_moved();
    if let Some(path) = judged.gone.first() {
        // A deleted file's last commit is the one that deleted it.
        let deletions = judged
            .gone
            .iter()
            .filter_map(|path| code.cited.get(path)?.last_changed_at.as_deref());
        let changes = deletions.chain(last_moved.map(|moved| moved.changed_at.as_str()));
        return Some(ChangedConcept {
            concept,
            path: path.clone(),
            cited_as: None,
            gone: true,
            source,
            first_path: judged
                .moved
                .first()
                .map(|moved| code.name_now(&moved.path).to_string()),
            changed_at: changes
                .max_by_key(|changed_at| parse_iso(changed_at))
                .map(ToString::to_string),
            commit: None,
            document_changed_at,
        });
    }
    let newest = last_moved?;
    Some(ChangedConcept {
        concept,
        path: code.name_now(&newest.path).to_string(),
        cited_as: code.moved_to(&newest.path).map(|_| newest.path.clone()),
        gone: false,
        source,
        first_path: judged
            .moved
            .first()
            .filter(|first| first.path != newest.path)
            .map(|first| code.name_now(&first.path).to_string()),
        changed_at: Some(newest.changed_at.clone()),
        commit: commit_of(code, &newest.path),
        document_changed_at,
    })
}
