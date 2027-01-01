//! A whole organization folder read and judged: every `.md` under `organization/` whose name does
//! not start with `_`, each source its claims cite read once, the read log, and the text of every
//! deliverable under `deliverables/`. A file that cannot be read is counted and reported, never a
//! failure of the read.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use confined_files::VaultRoot;
use rayon::prelude::*;

use crate::deliverable_file::{DeliverableFile, is_deliverable_path};
use crate::document_judgement::{
    DocumentJudgement, FolderTypes, Problem, cited_sources, judge_document,
};
use crate::order_judgement::{OrderProblem, WorkClaims, order_problems};
use crate::organization_document::OrganizationDocument;
use crate::read_log::{READ_LOG_SLUG, read_log_days, read_log_sources};
use crate::rules_file::RULES_DIR;
use crate::shape::{DocumentType, ORGANIZATION_DIR};
use crate::source_text::{SourceText, composed_path, read_sources};

/// A document that was read, with what the judge found in it.
#[derive(Debug, Clone)]
pub struct ReadDocument {
    /// `organization/<folder>/<name>`, without `.md`.
    pub slug: String,
    pub document: OrganizationDocument,
    pub judgement: DocumentJudgement,
}

/// The folder, judged. Documents are in slug order.
#[derive(Debug, Clone, Default)]
pub struct FolderRead {
    pub documents: Vec<ReadDocument>,
    /// Problems of files that could not be read as documents.
    pub unreadable: Vec<Problem>,
    /// Every file under `sources/`, in name order.
    pub source_files: Vec<String>,
    /// The sources the read log names as read for nothing ([`read_log_sources`]).
    pub logged_sources: BTreeSet<String>,
    /// The first day the read log's entries name each source, where the entry carries a day.
    pub logged_on: BTreeMap<String, String>,
    /// Why the read log could not be read: which sources it names is then not known.
    pub log_unreadable: Option<Problem>,
    pub sources: HashMap<String, SourceText>,
    /// Every deliverable's text, in path order.
    pub deliverable_files: Vec<DeliverableFile>,
}

/// Whether `slug` (a vault path without `.md`) is an organization document rather than the
/// folder's own furniture (`_template`, `_log`) or anything under `rules/`.
pub fn is_organization_document(slug: &str) -> bool {
    let is_rules = slug
        .strip_prefix(RULES_DIR)
        .is_some_and(|rest| rest.starts_with('/'));
    !is_rules
        && slug
            .strip_prefix(ORGANIZATION_DIR)
            .and_then(|rest| rest.strip_prefix('/'))
            .is_some_and(|rest| !rest.rsplit('/').next().unwrap_or_default().starts_with('_'))
}

/// The type each document states, for links and speakers.
pub fn folder_types<'a>(
    documents: impl Iterator<Item = (&'a str, &'a OrganizationDocument)>,
) -> FolderTypes {
    documents
        .map(|(slug, document)| {
            (
                slug.to_string(),
                document.text("type").and_then(DocumentType::parse),
            )
        })
        .collect()
}

/// Reads and judges the organization folder of `root`, on the caller's rayon pool. Linear in the
/// documents and the bytes of the sources they cite.
pub fn read_folder(root: &VaultRoot) -> FolderRead {
    let listing = root.markdown_listing();
    let mut deliverable_files: Vec<DeliverableFile> = listing
        .files()
        .par_iter()
        .filter_map(|file| {
            let path = format!("{}.md", root.slug_of(file)?);
            if !is_deliverable_path(&path) {
                return None;
            }
            Some(match file.read_snapshot() {
                Ok(Some(snapshot)) => DeliverableFile::from_bytes(path, snapshot.bytes),
                Ok(None) => return None,
                Err(error) => DeliverableFile::unreadable(path, error.to_string()),
            })
        })
        .collect();
    deliverable_files.sort_by(|left, right| left.path.cmp(&right.path));
    let files: Vec<(String, &confined_files::ConfinedPath)> = listing
        .files()
        .iter()
        .filter_map(|file| {
            let slug = root.slug_of(file)?;
            is_organization_document(&slug).then_some((slug, file))
        })
        .collect();
    let read: Vec<(String, Result<OrganizationDocument, String>)> = files
        .into_par_iter()
        .map(|(slug, file)| {
            let document = match file.read_snapshot() {
                Ok(Some(snapshot)) => {
                    OrganizationDocument::read(snapshot.bytes).map_err(|reason| reason.to_string())
                }
                Ok(None) => Err("the file is gone".to_string()),
                Err(error) => Err(error.to_string()),
            };
            (slug, document)
        })
        .collect();
    let (log, log_unreadable) = match read_log_text(root) {
        Ok(log) => (log, None),
        Err(reason) => (
            String::new(),
            Some(Problem::new(
                READ_LOG_SLUG.to_string(),
                "unreadable",
                reason,
            )),
        ),
    };
    let logged_sources = read_log_sources(&log);
    let source_files = {
        let mut paths = root.raw_source_paths().paths;
        paths.sort();
        paths
    };
    FolderRead {
        deliverable_files,
        logged_on: read_log_days(&log),
        log_unreadable,
        ..judge_folder(
            read,
            |cited| read_sources(root, cited),
            source_files,
            logged_sources,
        )
    }
}

/// The read log's text, empty when the folder has none yet.
fn read_log_text(root: &VaultRoot) -> Result<String, String> {
    let file = root
        .read_path(READ_LOG_SLUG)
        .map_err(|error| error.to_string())?;
    let snapshot = file.read_snapshot().map_err(|error| error.to_string())?;
    Ok(snapshot.map_or_default(|snapshot| String::from_utf8_lossy(&snapshot.bytes).into_owned()))
}

/// Judges documents already read; `read_sources` reads every cited source once. In slug order.
pub fn judge_folder(
    read: Vec<(String, Result<OrganizationDocument, String>)>,
    read_sources: impl FnOnce(BTreeSet<String>) -> HashMap<String, SourceText>,
    source_files: Vec<String>,
    logged_sources: BTreeSet<String>,
) -> FolderRead {
    let mut documents = Vec::with_capacity(read.len());
    let mut unreadable = Vec::new();
    for (slug, document) in read {
        match document {
            Ok(document) => documents.push((slug, document)),
            Err(reason) => unreadable.push(Problem::new(slug, "unreadable", reason)),
        }
    }
    documents.sort_by(|(left, _), (right, _)| left.cmp(right));
    unreadable.sort_by(|left, right| left.location.cmp(&right.location));
    let types = folder_types(
        documents
            .iter()
            .map(|(slug, document)| (slug.as_str(), document)),
    );
    let cited: BTreeSet<String> = documents
        .iter()
        .flat_map(|(_, document)| cited_sources(document))
        .filter(|source| source.starts_with("sources/"))
        .map(str::to_string)
        .collect();
    let sources = read_sources(cited);
    let mut documents: Vec<ReadDocument> = documents
        .into_par_iter()
        .map(|(slug, document)| {
            let judgement = judge_document(&slug, &document, &types, &sources);
            ReadDocument {
                slug,
                document,
                judgement,
            }
        })
        .collect();
    judge_order(&mut documents);
    FolderRead {
        documents,
        unreadable,
        source_files,
        logged_sources,
        logged_on: BTreeMap::new(),
        log_unreadable: None,
        sources,
        deliverable_files: Vec::new(),
    }
}

/// The order rules that need more than one document, over every work document: each problem is
/// added to its document and its claim left out.
fn judge_order(documents: &mut [ReadDocument]) {
    let works: Vec<(usize, WorkClaims<'_>)> = documents
        .iter()
        .enumerate()
        .filter(|(_, read)| read.judgement.kind == Some(DocumentType::Work))
        .map(|(at, read)| {
            (
                at,
                WorkClaims {
                    slug: &read.slug,
                    claims: &read.judgement.claims,
                },
            )
        })
        .collect();
    let (positions, works): (Vec<usize>, Vec<WorkClaims<'_>>) = works.into_iter().unzip();
    let found = order_problems(&works);
    for OrderProblem {
        document,
        claim,
        problem,
    } in found
    {
        let Some(read) = positions
            .get(document)
            .and_then(|at| documents.get_mut(*at))
        else {
            continue;
        };
        read.judgement.claims.retain(|kept| kept.index != claim);
        read.judgement.problems.push(problem);
    }
}

impl FolderRead {
    /// The sources under `sources/` that the documents quote.
    pub fn quoted_sources(&self) -> BTreeSet<String> {
        self.documents
            .iter()
            .flat_map(|read| cited_sources(&read.document))
            .map(|source| composed_path(source).into_owned())
            .collect()
    }

    pub fn document(&self, slug: &str) -> Option<&ReadDocument> {
        self.documents
            .binary_search_by(|document| document.slug.as_str().cmp(slug))
            .ok()
            .and_then(|at| self.documents.get(at))
    }

    /// The title of the document `slug`, the slug itself when there is none.
    pub fn title_of<'a>(&'a self, slug: &'a str) -> &'a str {
        self.document(slug)
            .and_then(|read| read.document.text("title"))
            .unwrap_or(slug)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn furniture_and_files_outside_the_folder_are_not_documents() {
        assert!(is_organization_document("organization/roles/finance-lead"));
        assert!(!is_organization_document("organization/_log"));
        assert!(!is_organization_document("organization/roles/_draft"));
        assert!(!is_organization_document("organization/rules/refunds"));
        assert!(is_organization_document("organization/rules-of-refunds"));
        assert!(!is_organization_document("wiki/organization"));
        assert!(!is_organization_document("organizationx/roles/a"));
    }
}
