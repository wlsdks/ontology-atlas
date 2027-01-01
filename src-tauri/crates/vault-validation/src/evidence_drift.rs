//! Does the meaning still stand on the code it cites? One Git walk dates every cited `path:` and
//! every concept document, and each concept is judged by whether the code moved after the meaning
//! was last touched. `checked: false` names why nothing was measured: it never means nothing moved.

use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::fmt::Write as _;
use std::iter;
use std::path::Path;
use std::sync::Arc;

use answer_format::collation::compare_text;
use confined_files::{
    DiskSource, FileStamp, SourceFiles, SourceRoot, names_hidden_or_credential_file,
};
use hardened_git::{CommitId, GitReadError, HeadState, RepoPath, Repository};
use serde::Serialize;
use source_scan::{
    DATING_WINDOW_COMMITS, Dating, EvidenceRequest, MAX_DATED_PATHS, MAX_EVIDENCE_PAIRS,
    WantedPath, comparable_code, read_evidence_pairs,
};
use vault_document::frontmatter::Frontmatter;
use vault_document::{LoadedDocument, Names, ReferenceIndex, Resolution};

use crate::evidence_verdict::{
    CitedEntry, EvidencePair, Judgement, PathChange, Verdict, judge_evidence,
};
use crate::kept_history::KeptHistory;

pub const CONCEPT_KINDS: [&str; 3] = ["domain", "capability", "element"];
const ONTOLOGY_SLUG_PREFIXES: [&str; 4] = ["capabilities/", "domains/", "elements/", "documents/"];
const ROW_LIMIT: usize = 50;

/// A concept and the code it cites.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EvidenceConcept {
    pub slug: String,
    pub kind: String,
    pub doc_path: String,
    pub evidence_paths: Vec<String>,
}

pub(crate) fn named(value: Option<&str>) -> Option<&str> {
    value
        .map(answer_format::whitespace::trim)
        .filter(|text| !text.is_empty())
}

/// The code each document cites, its own and that of the elements it lists. An element is found by
/// every name the map knows it by.
pub struct CitedPaths<'a> {
    /// The own `path:` of each document, where it has one.
    nodes: ReferenceIndex<'a, Option<&'a str>>,
}

/// What an entry under `elements:` stands for.
enum Listed<'e> {
    /// A document, with the code it names.
    Node(Option<&'e str>),
    Code(&'e str),
    Nothing,
}

impl<'a> CitedPaths<'a> {
    /// `documents` as (slug, frontmatter). O(documents).
    pub fn of(documents: impl IntoIterator<Item = (&'a str, &'a Frontmatter)>) -> Self {
        let names = documents.into_iter().map(|(slug, frontmatter)| Names {
            slug: Cow::Borrowed(slug),
            declared: frontmatter.text("slug").map(Cow::Borrowed),
            target: own_path(frontmatter),
        });
        Self {
            nodes: ReferenceIndex::of_names(names),
        }
    }

    /// The code whose change asks a person to read a document again: its own `path:`
    /// and the files it lists itself. An element is a concept with its own row, so its code speaks
    /// for a document that lists it only where that document names no code of its own; else one
    /// change of a shared part would call on every concept that uses it.
    pub fn judged_by(&self, frontmatter: &Frontmatter) -> Vec<String> {
        match own_path(frontmatter) {
            None => self.cited_by(frontmatter),
            Some(own) => once_each(iter::once(own).chain(self.path_entries(frontmatter))),
        }
    }

    /// All the code a document names: its own `path:`, then the `path:` of every
    /// element it lists (or the element entry itself when it names a path), each once.
    pub fn cited_by(&self, frontmatter: &Frontmatter) -> Vec<String> {
        let elements = frontmatter.list("elements").unwrap_or_default();
        let listed = elements
            .iter()
            .filter_map(|entry| match self.listed(entry) {
                Listed::Node(path) => path,
                Listed::Code(path) => Some(path),
                Listed::Nothing => None,
            });
        once_each(own_path(frontmatter).into_iter().chain(listed))
    }

    /// The element entries of a document that are themselves paths: code it cites with no document
    /// between.
    pub fn path_entries<'f>(
        &'f self,
        frontmatter: &'f Frontmatter,
    ) -> impl Iterator<Item = &'f str> {
        let elements = frontmatter.list("elements").unwrap_or_default();
        elements
            .iter()
            .filter_map(|entry| match self.listed(entry) {
                Listed::Code(path) => Some(path),
                Listed::Node(_) | Listed::Nothing => None,
            })
    }

    fn listed<'e>(&'e self, entry: &'e str) -> Listed<'e> {
        let Some(name) = named(Some(entry)) else {
            return Listed::Nothing;
        };
        match self.nodes.lookup(name) {
            Resolution::Named(path, _) => Listed::Node(path),
            // Nobody can say whose code it is.
            Resolution::Ambiguous(..) => Listed::Node(None),
            Resolution::Unnamed => {
                let is_node_name = ONTOLOGY_SLUG_PREFIXES
                    .iter()
                    .any(|prefix| name.starts_with(prefix));
                if name.contains('/') && !is_node_name {
                    Listed::Code(name)
                } else {
                    Listed::Nothing
                }
            }
        }
    }
}

fn own_path(frontmatter: &Frontmatter) -> Option<&str> {
    named(frontmatter.text("path"))
}

fn once_each<'p>(paths: impl Iterator<Item = &'p str>) -> Vec<String> {
    let mut seen = HashSet::new();
    paths
        .filter(|path| seen.insert(*path))
        .map(str::to_string)
        .collect()
}

/// The slug a document gives itself, else the one its file name gives.
fn slug_of(document: &LoadedDocument) -> String {
    named(document.frontmatter().text("slug"))
        .map_or_else(|| document.slug().to_string(), ToString::to_string)
}

/// Every concept with the code it is judged by ([`CitedPaths::judged_by`]).
pub fn evidence_concepts(documents: &[LoadedDocument]) -> Vec<EvidenceConcept> {
    let paths = CitedPaths::of(
        documents
            .iter()
            .map(|document| (document.slug(), document.frontmatter())),
    );
    documents
        .iter()
        .filter_map(|document| {
            let kind = named(document.frontmatter().text("kind"))
                .filter(|kind| CONCEPT_KINDS.contains(kind))?;
            Some(EvidenceConcept {
                doc_path: format!("{}.md", document.slug()),
                slug: slug_of(document),
                kind: kind.to_string(),
                evidence_paths: paths.judged_by(document.frontmatter()),
            })
        })
        .collect()
}

/// Where the history is read from.
pub struct EvidenceHistory<'a> {
    pub repository: &'a Repository,
    /// Where the vault lies below the top of the repository.
    pub vault_scope: &'a RepoPath,
    /// Where the repository root the cited paths are relative to lies below the top.
    pub repo_scope: &'a RepoPath,
    pub repo_files: &'a DiskSource,
    /// The folder `repo_files` reads, for the stamp of a working file.
    pub repo_root: &'a SourceRoot,
    /// What earlier calls learned from the history, and where this one keeps what it learns.
    pub kept: &'a KeptHistory,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct EvidenceCounts {
    pub current: usize,
    pub stale: usize,
    pub missing: usize,
    pub unknown: usize,
    #[serde(rename = "folderOnly")]
    pub folder_only: usize,
    /// Counted beside the verdicts: such a concept is also current, stale or missing.
    pub relocated: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct MovedFile {
    pub path: String,
    /// Where commits moved the file to.
    #[serde(rename = "movedTo", skip_serializing_if = "Option::is_none")]
    pub moved_to: Option<String>,
    #[serde(rename = "changedAt")]
    pub changed_at: String,
}

/// A concept whose `path:` names a place its file has left.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RelocatedConcept {
    pub slug: String,
    pub kind: String,
    pub path: String,
    #[serde(rename = "movedTo")]
    pub moved_to: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct StaleConcept {
    pub slug: String,
    pub kind: String,
    #[serde(rename = "docChangedAt")]
    pub doc_changed_at: Option<String>,
    pub moved: Vec<MovedFile>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct MissingConcept {
    pub slug: String,
    pub kind: String,
    pub gone: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FolderOnlyConcept {
    pub slug: String,
    pub kind: String,
    #[serde(rename = "docChangedAt")]
    pub doc_changed_at: Option<String>,
    pub folders: Vec<MovedFile>,
}

/// The answer's `evidenceDrift`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct EvidenceDrift {
    pub checked: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(rename = "repoRoot", skip_serializing_if = "Option::is_none")]
    pub repo_root: Option<String>,
    pub counts: EvidenceCounts,
    pub stale: Vec<StaleConcept>,
    pub missing: Vec<MissingConcept>,
    #[serde(rename = "folderOnly")]
    pub folder_only: Vec<FolderOnlyConcept>,
    pub relocated: Vec<RelocatedConcept>,
    pub hint: String,
}

fn unmeasured(reason: &str, hint: &str) -> EvidenceDrift {
    EvidenceDrift {
        checked: false,
        reason: Some(reason.to_string()),
        repo_root: None,
        counts: EvidenceCounts {
            current: 0,
            stale: 0,
            missing: 0,
            unknown: 0,
            folder_only: 0,
            relocated: 0,
        },
        stale: Vec::new(),
        missing: Vec::new(),
        folder_only: Vec::new(),
        relocated: Vec::new(),
        hint: hint.to_string(),
    }
}

pub(crate) fn change_of(
    history: &EvidenceHistory<'_>,
    path: &str,
    is_document: bool,
    dated: Option<&source_scan::DatingCommit>,
) -> PathChange {
    let (exists, is_dir) = if is_document {
        (true, false)
    } else {
        match history.repo_files.kind(Path::new(path)) {
            Ok(Some(kind)) => (true, kind == confined_files::EntryKind::Directory),
            Ok(None) => (false, false),
            // A name the reader refuses to look at was not looked at, so it is not called gone.
            Err(_) => (true, false),
        }
    };
    PathChange {
        exists,
        is_dir,
        last_changed_at: dated.map(|commit| commit.committed_at.clone()),
        last_commit: dated.map(|commit| commit.commit.as_str().to_string()),
        later_names: Vec::new(),
        differs_from_check: None,
    }
}

/// The cited files that are gone, each below the top of the repository with the commit that ended it.
fn gone_files(
    history: &EvidenceHistory<'_>,
    cited: &HashMap<String, PathChange>,
) -> Vec<(String, RepoPath)> {
    let mut gone: Vec<_> = cited
        .iter()
        .filter(|(_, change)| !change.exists && change.last_commit.is_some())
        .filter_map(|(path, _)| {
            let resolved = history.repo_scope.join(&RepoPath::new(path)?);
            Some((path.clone(), resolved))
        })
        .collect();
    gone.sort_unstable_by(|left, right| left.0.cmp(&right.0));
    gone
}

/// Tells of each cited file that commits moved what is true of it where it stands now. One moved
/// out of the folder the names are relative to, or deleted after the move, stays gone.
pub(crate) fn follow_moved(
    history: &EvidenceHistory<'_>,
    from: Option<&CommitId>,
    cited: &mut HashMap<String, PathChange>,
) -> Result<(), GitReadError> {
    let gone = gone_files(history, cited);
    let asked: Vec<RepoPath> = gone.iter().map(|(_, resolved)| resolved.clone()).collect();
    let moves = history
        .kept
        .moves(history.repository, from, &asked, DATING_WINDOW_COMMITS)?;
    for (path, resolved) in gone {
        let Some(found) = moves.get(&resolved) else {
            continue;
        };
        let below: Option<Vec<String>> = found
            .later_names
            .iter()
            .map(|name| history.repo_scope.below(name).map(ToString::to_string))
            .collect();
        let Some((now, later_names)) = below.and_then(|names| Some((names.last()?.clone(), names)))
        else {
            continue;
        };
        let change = change_of(history, &now, false, Some(&found.dated));
        if change.exists {
            let followed = PathChange {
                later_names,
                ..change
            };
            cited.insert(path, followed);
        }
    }
    Ok(())
}

/// A branch whose record is damaged has no commit to read either, and is not one of these.
fn has_no_commit_yet(history: &EvidenceHistory<'_>) -> bool {
    history
        .repository
        .working_tree(std::slice::from_ref(history.vault_scope))
        .is_ok_and(|tree| matches!(tree.head, HeadState::Unborn { .. }))
}

/// What one walk over the history is asked to date.
struct Asked {
    /// Each with whether it is a concept's document.
    wanted: Vec<(WantedPath, bool)>,
    /// The concepts that no longer fitted under [`MAX_DATED_PATHS`].
    concepts_left_out: usize,
}

/// A concept is asked about whole, its document and all the code it cites, or not at all: one that
/// is half dated cannot be judged. O(citations).
fn asked_of(history: &EvidenceHistory<'_>, concepts: &[EvidenceConcept]) -> Asked {
    let mut wanted: Vec<(WantedPath, bool)> = Vec::new();
    let mut held: HashSet<&str> = HashSet::new();
    let mut concepts_left_out = 0;
    for concept in concepts {
        if concept.evidence_paths.is_empty() {
            continue;
        }
        let document = iter::once((concept.doc_path.as_str(), true));
        let cited = concept
            .evidence_paths
            .iter()
            .map(|path| (path.as_str(), false));
        let new: Vec<(&str, bool)> = document
            .chain(cited)
            .filter(|(key, _)| !held.contains(key))
            .collect();
        if wanted.len() + new.len() > MAX_DATED_PATHS {
            concepts_left_out += 1;
            continue;
        }
        for (key, is_document) in new {
            held.insert(key);
            let (scope, dating) = if is_document {
                (history.vault_scope, Dating::FirstCommitWithPresentBytes)
            } else {
                (history.repo_scope, Dating::NewestCommit)
            };
            let Some(path) = RepoPath::new(key) else {
                continue;
            };
            let path = WantedPath {
                key: key.to_string(),
                resolved: scope.join(&path),
                dating,
            };
            wanted.push((path, is_document));
        }
    }
    Asked {
        wanted,
        concepts_left_out,
    }
}

/// The date of each path asked about, by the key the caller knows it by.
fn walk_changes(
    history: &EvidenceHistory<'_>,
    wanted: &[(WantedPath, bool)],
) -> Result<HashMap<String, PathChange>, GitReadError> {
    let asked: Vec<WantedPath> = wanted.iter().map(|(path, _)| path.clone()).collect();
    let dated = match history
        .kept
        .dating(history.repository, &asked, DATING_WINDOW_COMMITS)
    {
        Ok(dated) => dated,
        Err(_) if has_no_commit_yet(history) => Arc::default(),
        Err(error) => return Err(error),
    };
    let mut documents = HashMap::new();
    let mut cited = HashMap::new();
    for (position, (path, is_document)) in wanted.iter().enumerate() {
        let commit = dated.get(position).and_then(Option::as_ref);
        let change = change_of(history, &path.key, *is_document, commit);
        let told = if *is_document {
            &mut documents
        } else {
            &mut cited
        };
        told.insert(path.key.clone(), change);
    }
    // Git that cannot say where a file went leaves it gone.
    let _ = follow_moved(history, None, &mut cited);
    documents.extend(cited);
    Ok(documents)
}

/// What the history said of each concept document and of each cited path. One name can be both,
/// with two dates.
#[derive(Clone, Copy)]
pub struct Changes<'a> {
    pub documents: &'a HashMap<String, PathChange>,
    pub cited: &'a HashMap<String, PathChange>,
}

impl<'a> Changes<'a> {
    /// Where the file cited as `path` stands now, when commits moved it.
    pub fn moved_to(self, path: &str) -> Option<&'a str> {
        self.cited.get(path)?.moved_to()
    }

    /// The names commits gave the file cited as `path`, the last one its name now.
    pub fn later_names(self, path: &str) -> &'a [String] {
        let change = self.cited.get(path);
        change.map_or(&[], |change| change.later_names.as_slice())
    }

    /// The name of the file cited as `path` in the working tree.
    pub fn name_now<'b>(self, path: &'b str) -> &'b str
    where
        'a: 'b,
    {
        self.moved_to(path).unwrap_or(path)
    }
}

#[expect(
    clippy::implicit_hasher,
    reason = "every caller passes the default hasher; a hasher parameter would add nothing"
)]
/// One concept judged by [`judge_evidence`] from what the history said.
pub fn judge_concept(
    concept: &EvidenceConcept,
    changes: Changes<'_>,
    unchanged: Option<&HashSet<EvidencePair>>,
) -> Judgement {
    let document = changes.documents.get(&concept.doc_path);
    let entries: Vec<CitedEntry<'_>> = concept
        .evidence_paths
        .iter()
        .map(|path| {
            let change = changes.cited.get(path);
            let differs = document.zip(change);
            CitedEntry {
                path,
                change,
                differs_from_check: differs.is_some_and(|(document, cited)| {
                    document.was_checked_on_other_code(path, cited)
                }),
            }
        })
        .collect();
    judge_evidence(
        document.and_then(|change| change.last_changed_at.as_deref()),
        document.and_then(|change| change.last_commit.as_deref()),
        unchanged,
        &entries,
    )
}

/// The moved files with the commit that dates their document, hidden and credential names left
/// out, each pair once, by path and then by commit.
pub fn moved_pairs(concepts: &[EvidenceConcept], changes: Changes<'_>) -> Vec<EvidencePair> {
    let mut pairs: HashSet<EvidencePair> = HashSet::new();
    for concept in concepts {
        let Some(document) = changes.documents.get(&concept.doc_path) else {
            continue;
        };
        let Some(commit) = document.last_commit.as_deref() else {
            continue;
        };
        for moved in judge_concept(concept, changes, None).moved {
            if names_hidden_or_credential_file(&moved.path) {
                continue;
            }
            pairs.insert((commit.to_string(), moved.path));
        }
    }
    let mut pairs: Vec<EvidencePair> = pairs.into_iter().collect();
    pairs.sort_by(|left, right| {
        compare_text(&left.1, &right.1).then_with(|| compare_text(&left.0, &right.0))
    });
    pairs
}

/// Whether two versions of the file at `path` differ only in comments, imports or layout.
pub fn is_same_code(path: &str, before: &str, after: &str) -> bool {
    comparable_code(before, path) == comparable_code(after, path)
}

/// The moved files whose only change since their concept's document is in comments, imports or
/// layout, read chunk by chunk until every pair is judged.
pub(crate) fn cosmetic_pairs(
    history: &EvidenceHistory<'_>,
    concepts: &[EvidenceConcept],
    changes: Changes<'_>,
) -> Option<HashSet<EvidencePair>> {
    let pairs = moved_pairs(concepts, changes);
    if pairs.is_empty() {
        return None;
    }
    let mut unchanged = HashSet::new();
    // A pair judged before, with the working file as it was stamped then, is not read again.
    let mut to_judge: Vec<((String, String), Option<FileStamp>)> = Vec::new();
    for pair in pairs {
        let stamp = working_stamp(history, changes.name_now(&pair.1));
        match stamp.and_then(|stamp| {
            history
                .kept
                .cosmetic_verdict(history.repo_root.as_path(), &pair.0, &pair.1, stamp)
        }) {
            Some(true) => {
                unchanged.insert(pair);
            }
            Some(false) => {}
            None => to_judge.push((pair, stamp)),
        }
    }
    for chunk in to_judge.chunks(MAX_EVIDENCE_PAIRS) {
        if history.repository.is_stopped() {
            break;
        }
        let requests: Vec<EvidenceRequest<'_>> = chunk
            .iter()
            .map(|((commit, path), _)| EvidenceRequest {
                path,
                commit,
                later_names: changes.later_names(path),
            })
            .collect();
        let readings = read_evidence_pairs(
            history.repository,
            history.repo_scope,
            history.repo_files,
            &requests,
        );
        for (((commit, path), stamp), reading) in chunk.iter().zip(readings) {
            let (Some(before), Some(after)) = (reading.before, reading.after) else {
                continue;
            };
            let same = is_same_code(path, &before, &after);
            if let Some(stamp) = stamp {
                history.kept.keep_cosmetic_verdict(
                    history.repo_root.as_path(),
                    commit,
                    path,
                    *stamp,
                    same,
                );
            }
            if same {
                unchanged.insert((commit.clone(), path.clone()));
            }
        }
    }
    Some(unchanged)
}

/// The stamp of the working file a cited name points at, `None` when no regular file is there, the
/// name is not a plain one, or the file had not settled when the stamp was taken: a verdict is kept under the stamp it was judged at, and an equal stamp proves
/// the file unchanged only if the file was already old when that stamp was taken.
fn working_stamp(history: &EvidenceHistory<'_>, path: &str) -> Option<FileStamp> {
    let clean = RepoPath::new(path)?;
    let parts: Vec<&str> = clean.as_str().split('/').collect();
    let taken_at = confined_files::now_nanoseconds();
    history
        .repo_root
        .repository_file_stamp(&parts)
        .filter(|stamp| stamp.is_settled_at(taken_at))
}

/// The concepts whose own `path:` names a place its file has left.
fn relocated_concepts(documents: &[LoadedDocument], changes: Changes<'_>) -> Vec<RelocatedConcept> {
    let relocated = |document: &LoadedDocument| {
        let frontmatter = document.frontmatter();
        let kind = named(frontmatter.text("kind")).filter(|kind| CONCEPT_KINDS.contains(kind))?;
        let path = named(frontmatter.text("path"))?;
        Some(RelocatedConcept {
            slug: slug_of(document),
            kind: kind.to_string(),
            path: path.to_string(),
            moved_to: changes.moved_to(path)?.to_string(),
        })
    };
    documents.iter().filter_map(relocated).collect()
}

/// The answer when the repository root is not there: nothing was dated, and no concept is called
/// missing for a file under a folder that is gone.
pub fn evidence_drift_root_missing() -> EvidenceDrift {
    unmeasured(
        "repo-root-missing",
        "Evidence was NOT dated: the repository root does not exist. Start the server in the repository or pass the folder that holds the code as repoRoot.",
    )
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// Why evidence was not dated, or the dating itself. `place` is where the history is read from,
/// `Err(None)` when no repository root is known, or `Err(Some(reason))` for the reason Git cannot
/// be read.
pub fn evidence_drift(
    documents: &[LoadedDocument],
    place: Result<EvidenceHistory<'_>, Option<&str>>,
    repo_root_label: &str,
) -> EvidenceDrift {
    let concepts = evidence_concepts(documents);
    if matches!(place, Err(None)) {
        return unmeasured(
            "no-repo-root",
            "Evidence was NOT dated: no repository root. Pass repoRoot to validate_vault.",
        );
    }
    if concepts
        .iter()
        .all(|concept| concept.evidence_paths.is_empty())
    {
        return unmeasured(
            "no-evidence-paths",
            "No concept cites an implementation path, so there is nothing to date against Git.",
        );
    }
    let history = match place {
        Ok(history) => history,
        Err(reason) => {
            return unmeasured(
                reason.unwrap_or("git-unavailable"),
                "Evidence was NOT dated: the vault is not inside a Git repository this process can read, so no concept is called current here.",
            );
        }
    };
    let asked = asked_of(&history, &concepts);
    let Ok(walked) = walk_changes(&history, &asked.wanted) else {
        return unmeasured(
            "git-read-failed",
            "Evidence was NOT dated: Git could not read the history (it failed, took too long or answered too much), so no concept is called current here. Call validate_vault again.",
        );
    };
    let changes = Changes {
        documents: &walked,
        cited: &walked,
    };
    let unchanged = cosmetic_pairs(&history, &concepts, changes);
    let (mut current, mut unknown) = (0, 0);
    let (mut stale, mut missing, mut folder_only) = (Vec::new(), Vec::new(), Vec::new());
    let mut relocated = relocated_concepts(documents, changes);
    for concept in &concepts {
        let judged = judge_concept(concept, changes, unchanged.as_ref());
        let doc_changed_at = walked
            .get(&concept.doc_path)
            .and_then(|change| change.last_changed_at.clone());
        let moved_files = |rows: Vec<crate::evidence_verdict::MovedPath>| -> Vec<MovedFile> {
            rows.into_iter()
                .map(|row| MovedFile {
                    moved_to: changes.moved_to(&row.path).map(ToString::to_string),
                    path: row.path,
                    changed_at: row.changed_at,
                })
                .collect()
        };
        match judged.verdict {
            Verdict::Stale => stale.push(StaleConcept {
                slug: concept.slug.clone(),
                kind: concept.kind.clone(),
                doc_changed_at,
                moved: moved_files(judged.moved),
            }),
            Verdict::Missing => missing.push(MissingConcept {
                slug: concept.slug.clone(),
                kind: concept.kind.clone(),
                gone: judged.gone,
            }),
            Verdict::Unknown => {
                unknown += 1;
                if judged.reason == Some("folder-only") {
                    folder_only.push(FolderOnlyConcept {
                        slug: concept.slug.clone(),
                        kind: concept.kind.clone(),
                        doc_changed_at,
                        folders: moved_files(judged.folders),
                    });
                }
            }
            Verdict::Current => current += 1,
        }
    }
    stale.sort_by(|left, right| compare_text(&left.slug, &right.slug));
    missing.sort_by(|left, right| compare_text(&left.slug, &right.slug));
    folder_only.sort_by(|left, right| compare_text(&left.slug, &right.slug));
    relocated.sort_by(|left, right| compare_text(&left.slug, &right.slug));
    let counts = EvidenceCounts {
        current,
        stale: stale.len(),
        missing: missing.len(),
        unknown,
        folder_only: folder_only.len(),
        relocated: relocated.len(),
    };
    let mut hint = if counts.stale + counts.missing > 0 {
        format!(
            "{} concept(s) have a cited file that changed after their document was last touched and {} cite a path that is gone: read those files before trusting the recorded meaning, then update the document (patch_concept) or the path. {} more cite only a folder that changed underneath (unknown, not stale): name a file in path: to make them checkable.",
            counts.stale, counts.missing, counts.folder_only
        )
    } else if counts.current > 0 {
        format!(
            "all {} dated concept(s) still stand on unchanged code; {} could not be dated (no evidence path, or no commit in the walk window).",
            counts.current, counts.unknown
        )
    } else {
        format!(
            "no concept could be dated ({} unknown): commits may be missing or older than the walk window.",
            counts.unknown
        )
    };
    if counts.relocated > 0 {
        let _ = write!(
            hint,
            " {} cited file(s) were moved by a commit and were judged where they stand now: set path: to movedTo.",
            counts.relocated
        );
    }
    if asked.concepts_left_out > 0 {
        let _ = write!(
            hint,
            " {} concept(s) were NOT looked at, and count as unknown: one call dates at most {MAX_DATED_PATHS} files. Before trusting one of them, compare the code it cites with its text.",
            asked.concepts_left_out
        );
    }
    stale.truncate(ROW_LIMIT);
    missing.truncate(ROW_LIMIT);
    folder_only.truncate(ROW_LIMIT);
    relocated.truncate(ROW_LIMIT);
    EvidenceDrift {
        checked: true,
        reason: None,
        repo_root: Some(repo_root_label.to_string()),
        counts,
        stale,
        missing,
        folder_only,
        relocated,
        hint,
    }
}

#[cfg(test)]
mod tests {
    #![expect(
        clippy::disallowed_methods,
        reason = "a test plants the file whose stamp is asked"
    )]

    use std::time::Duration;

    use confined_files::{DiskSource, ScanRoots};

    use super::*;

    #[test]
    fn a_working_file_written_a_moment_ago_has_no_stamp_to_judge_by_until_it_settles() {
        let base = tempfile::tempdir().expect("temp dir");
        let folder = std::fs::canonicalize(base.path()).expect("real");
        std::fs::write(folder.join("a.ts"), "export const a = 1;\n").expect("file");
        let root = ScanRoots::new(folder.clone(), folder.clone())
            .expect("roots")
            .allow(&folder, "rootPath")
            .expect("allowed");
        let files = DiskSource::new(&root, 1024);
        let repository = Repository::at(&folder);
        let kept = KeptHistory::default();
        let scope = RepoPath::root();
        let history = EvidenceHistory {
            repository: &repository,
            vault_scope: &scope,
            repo_scope: &scope,
            repo_files: &files,
            repo_root: &root,
            kept: &kept,
        };

        assert!(
            working_stamp(&history, "a.ts").is_none(),
            "an equal stamp later would prove nothing about a file this new"
        );
        std::thread::sleep(Duration::from_millis(2_100));
        assert!(working_stamp(&history, "a.ts").is_some());
    }
}
