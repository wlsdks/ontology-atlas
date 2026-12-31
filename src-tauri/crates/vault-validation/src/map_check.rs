//! The nightly check of a map by fixed rules (`docs/specs/2026-12-16-atlas-improves-by-itself.md`):
//! code changed after its document, a cited file gone, a text that names a deleted file, a
//! description behind its list of concepts. Unlike `validate_vault` it keeps every row, and it
//! calls a concept compared only when its document and every cited file could be read and dated;
//! the others are counted. It writes nothing.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;

use answer_format::iso_time::{parse_iso, to_iso_string};
use confined_files::{SourceFiles, names_hidden_or_credential_file};
use hardened_git::{CommitId, GitReadError, GitRunError, RepoPath, Repository};
use serde::Serialize;
use source_scan::{
    CrowdedDates, DATING_WINDOW_COMMITS, Dating, DatingCommit, WantedPath, date_crowded_folders,
    date_paths,
};
use vault_document::schema::KNOWN_KINDS;
use vault_document::{LoadedDocument, named_files};

use crate::code_baselines::CodeBaselines;
use crate::evidence_drift::{
    Changes, EvidenceConcept, EvidenceHistory, change_of, cosmetic_pairs, evidence_concepts,
    follow_moved, judge_concept, named,
};
use crate::evidence_verdict::{PathChange, Verdict};
use crate::history_pages::in_pages;
use crate::kept_history::KeptHistory;
use crate::named_file_gone::deletion_dates;
use crate::node_revisions::contained_slugs;
use crate::summary_freshness::{SUMMARY_KINDS, StaleSummary, days_behind, summary_freshness};

/// In the order the findings are listed: a caller that cuts the list keeps the rows no other
/// screen shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum MapCheckRule {
    NamesGoneFile,
    DescriptionBehind,
    CitedFileGone,
    CodeChanged,
}

/// Ordered by rule, then concept, then path.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MapCheckFinding {
    pub rule: MapCheckRule,
    /// The slug of the concept's file.
    pub concept_id: String,
    /// Empty for [`MapCheckRule::DescriptionBehind`].
    pub path: String,
    /// When the file changed or was deleted, or the list of concepts changed, in UTC.
    pub date: Option<String>,
    /// Only for [`MapCheckRule::DescriptionBehind`].
    pub days_behind: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MapCheck {
    /// Documents of a concept's kind: every known kind but the vault's own README. Each has a text
    /// that can name a file.
    pub concepts: usize,
    /// Those whose document and every cited file were read and dated. One that cites a folder which
    /// changed after its document is not among them: which of its files matter is not said.
    pub compared: usize,
    /// The slug of each of the others, for whatever reason, sorted.
    pub left_out: Vec<String>,
    /// Whether any concept cites code.
    pub has_code: bool,
    /// Every one, sorted.
    pub findings: Vec<MapCheckFinding>,
}

fn utc(committed_at: &str) -> Option<String> {
    parse_iso(committed_at).map(to_iso_string)
}

/// `path` as a question to Git; `None` for a name that is never asked about.
fn askable(path: &str, scope: &RepoPath) -> Option<RepoPath> {
    if names_hidden_or_credential_file(path) {
        return None;
    }
    RepoPath::new(path).map(|clean| scope.join(&clean))
}

/// Every document of a concept's kind, with the code it cites (a project or a document cites none).
fn concepts_of(documents: &[LoadedDocument]) -> Vec<EvidenceConcept> {
    let mut concepts = evidence_concepts(documents);
    let known: HashSet<String> = concepts
        .iter()
        .map(|concept| concept.doc_path.clone())
        .collect();
    for document in documents {
        let doc_path = format!("{}.md", document.slug());
        if let Some(kind) = named(document.frontmatter().text("kind"))
            && KNOWN_KINDS.contains(&kind)
            && kind != VAULT_README
            && !known.contains(&doc_path)
        {
            concepts.push(EvidenceConcept {
                slug: document.slug().to_string(),
                kind: kind.to_string(),
                doc_path,
                evidence_paths: Vec::new(),
            });
        }
    }
    concepts
}

fn concept_id(concept: &EvidenceConcept) -> &str {
    concept
        .doc_path
        .strip_suffix(".md")
        .unwrap_or(&concept.doc_path)
}

/// How the vault is read, not a concept in it.
const VAULT_README: &str = "vault-readme";

type ChangeByPath = HashMap<String, PathChange>;

/// A connected code folder: its own repository, and the commit it is read from.
pub struct ConnectedCode<'a> {
    pub history: EvidenceHistory<'a>,
    pub from: CommitId,
}

/// Where the code of the concepts is. The repository around the map is place 0 and `connected[n]`
/// place n + 1; a connected folder that cannot be read is `None`, and no other place answers for it.
#[derive(Default)]
pub struct MapCode<'a> {
    pub connected: Vec<Option<ConnectedCode<'a>>>,
    /// The place of a concept's code by its document's path; one not named here is at 0.
    pub place_of: HashMap<String, usize>,
}

impl MapCode<'_> {
    fn place(&self, concept: &EvidenceConcept) -> usize {
        self.place_of.get(&concept.doc_path).copied().unwrap_or(0)
    }

    /// Every place that can be read, with the commit it is read from.
    fn read<'b>(
        &'b self,
        around: &'b EvidenceHistory<'b>,
        from: &'b CommitId,
    ) -> impl Iterator<Item = (usize, &'b EvidenceHistory<'b>, &'b CommitId)> {
        let connected = self.connected.iter().enumerate().filter_map(|(at, code)| {
            let code = code.as_ref()?;
            Some((at + 1, &code.history, &code.from))
        });
        std::iter::once((0, around, from)).chain(connected)
    }

    fn at(&self, place: usize, concepts: &[EvidenceConcept]) -> Vec<EvidenceConcept> {
        let held = concepts
            .iter()
            .filter(|concept| self.place(concept) == place);
        held.cloned().collect()
    }
}

/// The date of every one of `wanted`, in order. A folder that holds more of them than one page is
/// asked as a folder first; what that leaves open, because the folder's history is too long to be
/// read whole, goes in pages by name with the rest.
fn date_every(
    repository: &Repository,
    from: &CommitId,
    wanted: &[WantedPath],
) -> Result<Vec<Option<DatingCommit>>, GitReadError> {
    let CrowdedDates { mut dates, open } = date_crowded_folders(repository, from, wanted)?;
    let paths: Vec<WantedPath> = open
        .iter()
        .filter_map(|place| wanted.get(*place).cloned())
        .collect();
    let dated = in_pages(&paths, &|page| {
        date_paths(repository, Some(from), page, DATING_WINDOW_COMMITS)
    })?;
    for (place, date) in open.into_iter().zip(dated) {
        if let Some(slot) = dates.get_mut(place) {
            slot.date = date;
        }
    }
    Ok(dates.into_iter().map(|path| path.date).collect())
}

/// The dates of the documents of `documents` and of every path `citing` cites, page by page.
fn date_everything(
    history: &EvidenceHistory<'_>,
    from: &CommitId,
    documents: &[EvidenceConcept],
    citing: &[EvidenceConcept],
) -> Result<(ChangeByPath, ChangeByPath), GitReadError> {
    let mut wanted: Vec<WantedPath> = documents
        .iter()
        .filter_map(|concept| {
            Some(WantedPath {
                key: concept.doc_path.clone(),
                resolved: askable(&concept.doc_path, history.vault_scope)?,
                dating: Dating::FirstCommitWithPresentBytes,
            })
        })
        .collect();
    let document_count = wanted.len();
    let mut cited: HashSet<&str> = HashSet::new();
    for path in citing.iter().flat_map(|concept| &concept.evidence_paths) {
        if cited.insert(path)
            && let Some(resolved) = askable(path, history.repo_scope)
        {
            wanted.push(WantedPath {
                key: path.clone(),
                resolved,
                dating: Dating::NewestCommit,
            });
        }
    }
    let dated = date_every(history.repository, from, &wanted)?;
    let mut changes: Vec<(String, PathChange)> = wanted
        .into_iter()
        .zip(&dated)
        .enumerate()
        .map(|(position, (path, commit))| {
            let is_document = position < document_count;
            let change = change_of(history, &path.key, is_document, commit.as_ref());
            (path.key, change)
        })
        .collect();
    let mut cited = changes.split_off(document_count).into_iter().collect();
    if let Err(error) = follow_moved(history, Some(from), &mut cited) {
        // Git that cannot say where a file went leaves it gone; one that was stopped says nothing.
        if history.repository.is_stopped() {
            return Err(error);
        }
    }
    Ok((changes.into_iter().collect(), cited))
}

/// What one place says of the paths cited in it.
struct PlaceChanges<'a> {
    place: usize,
    history: &'a EvidenceHistory<'a>,
    from: &'a CommitId,
    /// The documents, each with the commit of this place its files are compared from.
    documents: ChangeByPath,
    cited: ChangeByPath,
}

impl PlaceChanges<'_> {
    fn changes(&self) -> Changes<'_> {
        Changes {
            documents: &self.documents,
            cited: &self.cited,
        }
    }
}

/// Dates every document, and every cited path in the place its concept's code is.
fn date_places<'a>(
    code: &'a MapCode<'a>,
    around: &'a EvidenceHistory<'a>,
    from: &'a CommitId,
    concepts: &[EvidenceConcept],
) -> Result<Vec<PlaceChanges<'a>>, GitReadError> {
    let mut places: Vec<PlaceChanges<'a>> = Vec::new();
    for (place, history, from) in code.read(around, from) {
        let citing = code.at(place, concepts);
        let (documents, cited) = match places.first() {
            None => date_everything(history, from, concepts, &citing)?,
            Some(around) => {
                let (_, cited) = date_everything(history, from, &[], &citing)?;
                let mut documents = around.documents.clone();
                let baselines = CodeBaselines::read(history.repository, from, documents.values())?;
                for document in documents.values_mut() {
                    let written = document.last_commit.take();
                    document.last_commit =
                        written.and_then(|commit| baselines.of(&commit).map(ToString::to_string));
                }
                (documents, cited)
            }
        };
        places.push(PlaceChanges {
            place,
            history,
            from,
            documents,
            cited,
        });
    }
    Ok(places)
}

/// The files each concept's text names that have no file now and that Git says were deleted.
/// `unread` takes the concepts whose text could not be read.
fn named_files_gone(
    history: &EvidenceHistory<'_>,
    from: &CommitId,
    concepts: &[EvidenceConcept],
    by_path: &HashMap<String, &LoadedDocument>,
    unread: &mut HashSet<String>,
) -> Result<Vec<MapCheckFinding>, GitReadError> {
    let mut missing: Vec<RepoPath> = Vec::new();
    // The place of a path in `missing`, or `None` for one with something there now.
    let mut seen: HashMap<String, Option<usize>> = HashMap::new();
    let mut mentions: Vec<(&str, String, usize)> = Vec::new();
    for concept in concepts {
        if history.repository.is_stopped() {
            return Err(GitRunError::Stopped.into());
        }
        let Some(Ok(body)) = by_path
            .get(&concept.doc_path)
            .map(|document| document.body())
        else {
            unread.insert(concept.doc_path.clone());
            continue;
        };
        let mut named_here: HashSet<&str> = HashSet::new();
        for path in named_files(&body) {
            if !named_here.insert(path) {
                continue;
            }
            let place = *seen.entry(path.to_string()).or_insert_with(|| {
                let is_gone = matches!(history.repo_files.kind(Path::new(path)), Ok(None));
                let resolved = askable(path, history.repo_scope).filter(|_| is_gone)?;
                missing.push(resolved);
                Some(missing.len() - 1)
            });
            if let Some(place) = place {
                mentions.push((concept_id(concept), path.to_string(), place));
            }
        }
    }
    let deleted = deletion_dates(history.repository, from, &missing)?;
    Ok(mentions
        .into_iter()
        .filter_map(|(concept, path, place)| {
            let deleted_at = deleted.get(place)?.as_deref()?;
            Some(MapCheckFinding {
                rule: MapCheckRule::NamesGoneFile,
                concept_id: concept.to_string(),
                path,
                date: utc(deleted_at),
                days_behind: None,
            })
        })
        .collect())
}

/// The summaries whose list of concepts changed after their description, by `summary_freshness`.
/// `unread` takes those Git did not read and those whose history is too short to tell.
fn descriptions_behind(
    history: &EvidenceHistory<'_>,
    from: &CommitId,
    concepts: &[EvidenceConcept],
    by_path: &HashMap<String, &LoadedDocument>,
    unread: &mut HashSet<String>,
) -> Vec<MapCheckFinding> {
    let summaries: Vec<LoadedDocument> = concepts
        .iter()
        .filter(|concept| SUMMARY_KINDS.contains(&concept.kind.as_str()))
        .filter_map(|concept| by_path.get(&concept.doc_path).copied())
        .filter(|document| !contained_slugs(document.frontmatter()).is_empty())
        .cloned()
        .collect();
    let slugs: Vec<&str> = summaries.iter().map(LoadedDocument::slug).collect();
    let stop = || history.repository.is_stopped();
    let revisions = crate::node_revisions::node_revisions(
        history.repository,
        Some(from),
        history.vault_scope,
        &slugs,
        &stop,
    );
    unread.extend(
        revisions
            .unread_slugs
            .iter()
            .map(|slug| format!("{slug}.md")),
    );
    let this_read = KeptHistory::answering(
        history.repository,
        history.vault_scope,
        &slugs,
        Arc::new(revisions),
    );
    summary_freshness(
        &summaries,
        Ok((history.repository, history.vault_scope)),
        &this_read,
    )
    .stale
    .into_iter()
    .filter_map(|row| match row {
        StaleSummary::Behind {
            slug,
            membership_changed_at,
            behind_by_ms,
            ..
        } => Some(MapCheckFinding {
            rule: MapCheckRule::DescriptionBehind,
            concept_id: slug,
            path: String::new(),
            date: utc(&membership_changed_at),
            days_behind: Some(days_behind(behind_by_ms)),
        }),
        StaleSummary::ShortHistory { slug, .. } => {
            unread.insert(format!("{slug}.md"));
            None
        }
    })
    .collect()
}

/// The cited files of `concepts`, all of one place, that changed or are gone; `compared` takes the
/// concepts whose files say which.
fn judge_place(
    read: &PlaceChanges<'_>,
    concepts: &[EvidenceConcept],
    compared: &mut HashSet<String>,
    findings: &mut Vec<MapCheckFinding>,
) {
    let changes = read.changes();
    let unchanged = cosmetic_pairs(read.history, concepts, changes);
    for concept in concepts {
        let judged = judge_concept(concept, changes, unchanged.as_ref());
        // Its other findings stand: what the text names and what the area lists need no folder.
        let only_a_folder_changed =
            judged.verdict == Verdict::Unknown && judged.reason == Some("folder-only");
        if !only_a_folder_changed {
            compared.insert(concept_id(concept).to_string());
        }
        let finding = |rule, path: String, changed_at: Option<&str>| MapCheckFinding {
            rule,
            concept_id: concept_id(concept).to_string(),
            path,
            date: changed_at.and_then(utc),
            days_behind: None,
        };
        findings.extend(judged.moved.into_iter().map(|moved| {
            finding(
                MapCheckRule::CodeChanged,
                changes.name_now(&moved.path).to_string(),
                Some(&moved.changed_at),
            )
        }));
        findings.extend(judged.gone.into_iter().map(|path| {
            let gone_at = read
                .cited
                .get(&path)
                .and_then(|change| change.last_changed_at.as_deref());
            finding(MapCheckRule::CitedFileGone, path, gone_at)
        }));
    }
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// The check of `documents` against the history that ends at `from`, the commit `HEAD` names;
/// `None` before the first commit, when nothing can be dated. `unreadable` names the notes that are
/// there and could not be read: each is counted as a concept that was not compared, and so is one
/// that cites a file through it. The files a concept cites and names are looked for where `code` puts
/// them. `history.repository`, and each one connected, carries the stop: once it says so the answer is [`GitRunError::Stopped`] and no part of it is kept.
///
/// O(concepts + cited and named paths) beside sorting the findings: one Git walk for each
/// crowded folder and every few neighbouring paths, and two short runs for each project and domain.
pub fn check_map(
    documents: &[LoadedDocument],
    unreadable: &[String],
    history: &EvidenceHistory<'_>,
    from: Option<&CommitId>,
    code: &MapCode<'_>,
) -> Result<MapCheck, GitReadError> {
    let mut concepts = concepts_of(documents);
    let mut left_out: Vec<String> = concepts
        .iter()
        .map(|concept| concept_id(concept).to_string())
        .chain(unreadable.iter().cloned())
        .collect();
    left_out.sort_unstable();
    let count = left_out.len();
    let has_code = concepts
        .iter()
        .any(|concept| !concept.evidence_paths.is_empty());
    let Some(from) = from else {
        return Ok(MapCheck {
            concepts: count,
            compared: 0,
            left_out,
            has_code,
            findings: Vec::new(),
        });
    };
    let places = date_places(code, history, from, &concepts)?;
    let is_dated = |changes: &ChangeByPath, path: &String| {
        changes
            .get(path)
            .is_some_and(|change| change.last_commit.is_some())
    };
    let dated_documents = places.first().map(|around| &around.documents);
    concepts.retain(|concept| {
        let place = code.place(concept);
        let cited = places.iter().find(|read| read.place == place);
        dated_documents.is_some_and(|documents| is_dated(documents, &concept.doc_path))
            && concept
                .evidence_paths
                .iter()
                .all(|path| cited.is_some_and(|read| is_dated(&read.cited, path)))
    });
    let by_path: HashMap<String, &LoadedDocument> = documents
        .iter()
        .map(|document| (format!("{}.md", document.slug()), document))
        .collect();
    let unreadable: HashSet<&str> = unreadable.iter().map(String::as_str).collect();
    let mut unread: HashSet<String> = documents
        .iter()
        .filter(|document| {
            let elements = document.frontmatter().list("elements").unwrap_or_default();
            elements
                .iter()
                .any(|element| unreadable.contains(element.as_str()))
        })
        .map(|document| format!("{}.md", document.slug()))
        .collect();
    let mut findings = Vec::new();
    for read in &places {
        let concepts = code.at(read.place, &concepts);
        let (history, from) = (read.history, read.from);
        findings.extend(named_files_gone(
            history,
            from,
            &concepts,
            &by_path,
            &mut unread,
        )?);
    }
    // What a text names in a folder that cannot be read is not known to be there or gone.
    unread.extend(concepts.iter().filter_map(|concept| {
        let is_read = places.iter().any(|read| read.place == code.place(concept));
        let body = by_path.get(&concept.doc_path)?.body();
        let names_a_file = body.is_ok_and(|body| named_files(&body).next().is_some());
        (!is_read && names_a_file).then(|| concept.doc_path.clone())
    }));
    findings.extend(descriptions_behind(
        history,
        from,
        &concepts,
        &by_path,
        &mut unread,
    ));
    concepts.retain(|concept| !unread.contains(&concept.doc_path));
    findings.retain(|finding| !unread.contains(&format!("{}.md", finding.concept_id)));

    // What is left at a place that cannot be read cites and names no file.
    let is_unread =
        |concept: &&EvidenceConcept| !places.iter().any(|read| read.place == code.place(concept));
    let nothing_to_find = concepts.iter().filter(is_unread);
    let mut compared: HashSet<String> = nothing_to_find
        .map(|concept| concept_id(concept).to_string())
        .collect();
    for read in &places {
        judge_place(
            read,
            &code.at(read.place, &concepts),
            &mut compared,
            &mut findings,
        );
    }
    // A read that a stop cut short answers with gaps, not with an error, in the steps above.
    if history.repository.is_stopped() {
        return Err(GitRunError::Stopped.into());
    }
    // One gone file is one row a concept: a citation already says what its text repeats.
    let cited_gone: HashSet<(String, String)> = findings
        .iter()
        .filter(|finding| finding.rule == MapCheckRule::CitedFileGone)
        .map(|finding| (finding.concept_id.clone(), finding.path.clone()))
        .collect();
    findings.retain(|finding| {
        finding.rule != MapCheckRule::NamesGoneFile
            || !cited_gone.contains(&(finding.concept_id.clone(), finding.path.clone()))
    });
    findings.sort_unstable();
    left_out.retain(|slug| !compared.contains(slug.as_str()));
    Ok(MapCheck {
        concepts: count,
        compared: count - left_out.len(),
        left_out,
        has_code,
        findings,
    })
}
