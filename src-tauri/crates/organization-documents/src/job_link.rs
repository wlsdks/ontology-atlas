//! The one line that ties a taught job to a work of the folder: `work:` in the head of the job's own
//! file, the work document's path without `.md`. Only a person's press writes it. Names are never
//! compared, and paths are compared whole and composed: a name may arrive decomposed.

use std::collections::{BTreeMap, HashMap};
use std::io;

use confined_files::VaultRoot;
use vault_document::Document;

use crate::hand_write::double_quoted;
use crate::organization_document::OrganizationDocument;
use crate::overview::Overview;
use crate::rules_file::{RulesDocument, RulesFile, RulesFolder, WORK};
use crate::shape::{DocumentType, type_of_document_slug, visible_text};
use crate::source_text::composed_path;
use crate::work_bands::BandJob;

/// The folder of the work documents.
const WORKS_DIR: &str = "organization/work";
/// The most names read from it.
const WORKS_NAMES_MAX: usize = 10_000;

/// Whether the vault path `path`, without `.md`, can name a work document.
pub(crate) fn is_work_path(path: &str) -> bool {
    type_of_document_slug(path) == Some(DocumentType::Work)
}

/// The line of a job's head that names `work`, without its line ending.
pub(crate) fn work_line(work: &str) -> String {
    format!("{WORK}: {}", double_quoted(&composed_path(work)))
}

/// A work document of the folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NamedWork {
    /// Its path without `.md`, as the disk spells it.
    pub path: String,
    pub title: String,
}

/// The work documents of a folder by their composed paths; a document's text is read when asked for.
pub struct FolderWorks<'a> {
    root: &'a VaultRoot,
    paths: BTreeMap<String, String>,
}

impl<'a> FolderWorks<'a> {
    /// The works of `root`; none when the folder is not there.
    pub fn read(root: &'a VaultRoot) -> io::Result<Self> {
        let names = match root.list_names(WORKS_DIR, WORKS_NAMES_MAX) {
            Ok(names) => names,
            Err(error) if error.kind() == io::ErrorKind::NotFound => Vec::new(),
            Err(error) => return Err(error),
        };
        let paths = names
            .into_iter()
            .filter(|entry| !entry.is_folder)
            .filter_map(|entry| {
                let path = format!("{WORKS_DIR}/{}", entry.name.strip_suffix(".md")?);
                is_work_path(&path).then(|| (composed_path(&path).into_owned(), path))
            })
            .collect();
        Ok(Self { root, paths })
    }

    /// The document at `path`, when it is there and says it is a work.
    pub fn work(&self, path: &str) -> Option<NamedWork> {
        let path = self.paths.get(composed_path(path).as_ref())?;
        let snapshot = self.root.read_path(path).ok()?.read_snapshot().ok()??;
        let document = OrganizationDocument::read(snapshot.bytes).ok()?;
        let kind = document.text("type").and_then(DocumentType::parse);
        let title = visible_text(document.text("title").unwrap_or_default());
        (kind == Some(DocumentType::Work)).then(|| NamedWork {
            title: if title.is_empty() {
                path.clone()
            } else {
                title
            },
            path: path.clone(),
        })
    }
}

/// A job's file as it reads with another work, or none.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinkedJob {
    pub before: String,
    pub after: String,
}

/// The head of a job's file is written in a way that does not read back with another `work:`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HeadShape;

/// The file `held` of a job as the work at `work`, or as none: one line of its head changes and no
/// other byte. Asking whether the folder has that work is the caller's ([`FolderWorks`]).
pub fn link_job(held: &RulesDocument, work: Option<&str>) -> Result<LinkedJob, HeadShape> {
    let document = Document::from_text(&held.text);
    let line = work.map_or_else(String::new, |work| {
        format!("{}{}", work_line(work), document.line_ending())
    });
    let range = if document.times_written(WORK) > 0 {
        document.entry_range(WORK)
    } else {
        document
            .value_range("title")
            .map(|title| title.end..title.end)
    };
    let after = range
        .and_then(|range| document.with_range_replaced(range, &line))
        .ok_or(HeadShape)?;
    let mut expected = held.file.clone();
    expected.work = work.map(|work| composed_path(work).into_owned());
    if RulesFile::read(&after).as_ref() != Ok(&expected) {
        return Err(HeadShape);
    }
    Ok(LinkedJob {
        before: held.text.clone(),
        after,
    })
}

/// Tells each band of `overview` the jobs whose files say they are its work, in path order. Linear
/// in the jobs and the bands.
pub fn tell_taught_jobs(overview: &mut Overview, jobs: &RulesFolder) {
    let mut of_work: HashMap<&str, Vec<BandJob>> = HashMap::new();
    for held in &jobs.documents {
        if let Some(work) = held.file.work.as_deref() {
            of_work.entry(work).or_default().push(BandJob {
                path: held.path.clone(),
                title: held.file.title.clone(),
            });
        }
    }
    for band in &mut overview.work_bands {
        band.jobs = of_work
            .remove(composed_path(&band.work).as_ref())
            .unwrap_or_default();
    }
}
