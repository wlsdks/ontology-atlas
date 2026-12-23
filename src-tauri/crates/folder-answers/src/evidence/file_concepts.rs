//! Which concept holds each file an agent's tool call names. The answer is about names alone: no
//! file is opened, and a path outside every known code folder is not looked at.
//!
//! A fact first, then a likeness, and nothing where two concepts are equally good:
//!
//! 1. The concept whose own note the file is, or whose own `path:` is the file or the deepest folder
//!    over it.
//! 2. The concept whose file lies in the deepest folder over this one that holds a concept's file.
//! 3. The only concept with code anywhere in the deepest folder over the file that has any. Never an
//!    element: it is one piece of a module, and says nothing of the module's other folders.
//! 4. The domain, when the concepts of step 2 tie and all lie in it. A tie further up, as in a folder
//!    of screens, names a layer of the code and no domain.
//!
//! How far up a likeness reaches is measured from the folder all the concepts' paths have in common,
//! so neither a map of one concept nor a deep source tree gives every file to one concept. What each
//! step was measured to say, and how often it was right, is in the commit that added it.

use std::borrow::Cow;
use std::collections::{BTreeSet, HashMap};
use std::sync::Arc;

use answer_format::whitespace::trim;
use open_folder::DocumentRow;
use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;
use vault_document::nfc;
use vault_document::schema::MAP_KINDS;

use super::cited_by::folders_over;
use super::{EvidenceReply, EvidenceRows, SourceChoice};

/// The most files one question may name; a tool call that names more is answered for the first ones.
pub const FILES_PER_QUESTION_MAX: usize = 200;
/// A path longer than any system opens names nothing.
const PATH_BYTES_MAX: usize = 4096;
/// Folders below the one all paths share that a folder must lie to speak for the files beside a
/// concept's, and for those in the folders under it.
const BESIDE_DEPTH: usize = 1;
const BELOW_DEPTH: usize = 2;

/// The concept that holds a file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct FileConcept {
    /// Its id in the graph.
    pub concept: String,
    pub fit: FileFit,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "kebab-case")]
pub enum FileFit {
    /// The file is the concept's own note, or its `path:` is the file or a folder that holds it.
    Exact,
    /// The file lies in the concept's module by its folders: a likeness, never a fact.
    Near,
}

/// Values by path, found by the same spelling first and then by one in other letter case, as a disk
/// that folds case finds a file. Unicode forms are one spelling.
#[derive(Debug, Clone)]
struct ByPath<T> {
    spelled: HashMap<String, Vec<T>>,
    folded: HashMap<String, Vec<T>>,
}

impl<T> Default for ByPath<T> {
    fn default() -> Self {
        Self {
            spelled: HashMap::new(),
            folded: HashMap::new(),
        }
    }
}

impl<T: Clone + PartialEq> ByPath<T> {
    fn add(&mut self, path: &str, value: &T) {
        let folded = path.to_lowercase();
        for (held, key) in [
            (&mut self.spelled, path.to_string()),
            (&mut self.folded, folded),
        ] {
            let values = held.entry(key).or_default();
            if !values.contains(value) {
                values.push(value.clone());
            }
        }
    }

    fn at(&self, path: &str) -> Option<&[T]> {
        self.spelled
            .get(path)
            .or_else(|| self.folded.get(&path.to_lowercase()))
            .map(Vec::as_slice)
    }
}

/// The folders on this computer whose files the concepts' paths can name, each with the source it is
/// ([`SourceChoice`]): a repository, and every worktree of it.
#[derive(Debug, Clone, Default)]
pub struct CodeFolders {
    sources: ByPath<usize>,
    /// The source the ontology folder lies in, and its path from there: empty for the source itself.
    ontology: Option<(usize, String)>,
}

impl CodeFolders {
    /// A folder that is already held, or that is no absolute path, changes nothing.
    pub fn add(&mut self, folder: &str, source: usize) {
        if let Some(Named::Absolute(folder)) = Named::of(folder) {
            self.sources.add(&folder, &source);
        }
    }

    /// The ontology folder, once the code folder it lies in is held: its notes are found there and in
    /// the same place of every worktree.
    pub fn set_ontology(&mut self, folder: &str) {
        let Some(Named::Absolute(folder)) = Named::of(folder) else {
            return;
        };
        let whole = self.sources.at(&folder).and_then(<[usize]>::first);
        self.ontology = match whole {
            Some(source) => Some((*source, String::new())),
            None => self
                .place(&folder)
                .map(|(source, path)| (source, path.to_string())),
        };
    }

    /// The path under the ontology folder of a file at `path` in `source`.
    fn note_path<'a>(&self, source: usize, path: &'a str) -> Option<&'a str> {
        let (held, folder) = self.ontology.as_ref()?;
        if *held != source {
            return None;
        }
        if folder.is_empty() {
            return Some(path);
        }
        let (named, rest) = path.split_at_checked(folder.len())?;
        rest.strip_prefix('/')
            .filter(|_| named.to_lowercase() == folder.to_lowercase())
    }

    /// The source `path` lies in, by the deepest folder that holds it, and its path from there.
    fn place<'a>(&self, path: &'a str) -> Option<(usize, &'a str)> {
        folders_over(path).find_map(|folder| {
            let source = self.sources.at(folder)?.first()?;
            Some((*source, path.get(folder.len() + 1..)?))
        })
    }
}

/// The concepts of one source by the paths they name.
#[derive(Debug, Clone, Default)]
struct SourceConcepts {
    named: ByPath<Held>,
    /// By the folder a concept's file lies in.
    beside: ByPath<Held>,
    /// By every folder over a concept's path.
    under: ByPath<Held>,
    /// The folder every path lies in; `None` while none is held.
    shared: Option<Vec<String>>,
}

/// A concept as the paths hold it.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Held {
    id: Arc<str>,
    is_element: bool,
    /// The id of the domain its note names; a domain's own.
    domain: Option<Arc<str>>,
}

/// Every concept with a note, ready to be asked about files.
#[derive(Debug, Clone, Default)]
pub struct FileConcepts {
    by_source: HashMap<usize, SourceConcepts>,
    /// By the note's path under the ontology folder.
    notes: ByPath<Held>,
}

impl FileConcepts {
    /// O(notes + concepts).
    pub fn of(rows: &EvidenceRows, choice: &SourceChoice) -> Self {
        let sources = rows.note_sources(choice);
        let notes: HashMap<&str, &DocumentRow> = rows
            .notes
            .iter()
            .map(|note| (&*note.slug, &**note))
            .collect();
        let domains: HashMap<&str, &Arc<str>> = rows
            .concepts
            .iter()
            .filter(|concept| concept.has_own_document && &*concept.kind == "domain")
            .map(|concept| (&*concept.source, &concept.id))
            .collect();
        let mut made = Self::default();
        for concept in &rows.concepts {
            let Some(note) = notes.get(&*concept.source) else {
                continue;
            };
            if !concept.has_own_document || !MAP_KINDS.contains(&&*concept.kind) {
                continue;
            }
            let domain = match &*concept.kind {
                "domain" => Some(&concept.id),
                _ => note
                    .frontmatter
                    .text("domain")
                    .and_then(|domain| domains.get(trim(domain)).copied()),
            };
            let held = Held {
                id: concept.id.clone(),
                is_element: &*concept.kind == "element",
                domain: domain.cloned(),
            };
            made.notes.add(&nfc(&note.path), &held);
            if let Some(path) = note.frontmatter.text("path").map(trim) {
                made.by_source
                    .entry(sources.of(&concept.source))
                    .or_default()
                    .add(path, &held);
            }
        }
        made
    }

    /// For each of `paths` in order, the concept that holds it. A relative path is read from `from`,
    /// the folder its agent works in, and without one from every code folder. O(paths × their
    /// depth), whatever the size of the map.
    pub fn answer(
        &self,
        folders: &CodeFolders,
        paths: &[String],
        from: Option<&str>,
    ) -> EvidenceReply {
        let asked = |(at, path): (usize, &String)| {
            (at < FILES_PER_QUESTION_MAX)
                .then(|| self.concept_of(folders, path, from))
                .flatten()
        };
        EvidenceReply::ConceptsOf {
            concepts: paths.iter().enumerate().map(asked).collect(),
        }
    }

    fn concept_of(
        &self,
        folders: &CodeFolders,
        path: &str,
        from: Option<&str>,
    ) -> Option<FileConcept> {
        let path = match from.filter(|_| !is_absolute(path)) {
            Some(from) if !path.is_empty() => Named::of(&format!("{from}/{path}"))?,
            _ => Named::of(path)?,
        };
        match path {
            Named::Absolute(path) => {
                let (source, path) = folders.place(&path)?;
                self.concept_in(folders, source, path)
            }
            Named::Relative(path) => {
                let ontology = folders.ontology.as_ref().map(|(source, _)| *source);
                let sources: BTreeSet<usize> =
                    self.by_source.keys().copied().chain(ontology).collect();
                let mut found = sources
                    .into_iter()
                    .filter_map(|source| self.concept_in(folders, source, &path));
                // Two code folders that both have such a file: nothing says which is meant.
                found.next().filter(|_| found.next().is_none())
            }
        }
    }
}

impl FileConcepts {
    fn concept_in(&self, folders: &CodeFolders, source: usize, path: &str) -> Option<FileConcept> {
        let note = folders
            .note_path(source, path)
            .and_then(|note| self.notes.at(note));
        match note {
            Some(own) => only(own).map(|held| answer(&held.id, FileFit::Exact)),
            None => self.by_source.get(&source)?.concept_of(path),
        }
    }
}

impl SourceConcepts {
    fn add(&mut self, stated: &str, held: &Held) {
        let Some(Named::Relative(path)) = Named::of(stated) else {
            return;
        };
        self.named.add(&path, held);
        let is_file = !stated.ends_with(['/', '\\']) && names_a_file(&path);
        let mut over = folders_over(&path);
        let folder = if is_file {
            let folder = over.next().unwrap_or("");
            self.beside.add(folder, held);
            folder
        } else {
            &path
        };
        for over in std::iter::once(folder).chain(folders_over(folder)) {
            self.under.add(over, held);
        }
        let folders = folder.split('/').filter(|part| !part.is_empty());
        match &mut self.shared {
            Some(shared) => {
                let same = shared
                    .iter()
                    .zip(folders)
                    .take_while(|(one, two)| one == two);
                let same = same.count();
                shared.truncate(same);
            }
            None => self.shared = Some(folders.map(str::to_string).collect()),
        }
    }

    fn concept_of(&self, path: &str) -> Option<FileConcept> {
        let mut holding = std::iter::once(path).chain(folders_over(path));
        if let Some(named) = holding.find_map(|named| self.named.at(named)) {
            return only(named).map(|held| answer(&held.id, FileFit::Exact));
        }
        let shared = self.shared.as_ref()?.len();
        let is_deep = |folder: &str, below: usize| folder.split('/').count() >= shared + below;
        let beside = folders_over(path)
            .enumerate()
            .filter(|(up, folder)| {
                is_deep(folder, if *up == 0 { BESIDE_DEPTH } else { BELOW_DEPTH })
            })
            .find_map(|(_, folder)| self.beside.at(folder));
        let alone = || {
            let (folder, held) =
                folders_over(path).find_map(|folder| Some((folder, self.under.at(folder)?)))?;
            only(held).filter(|held| !held.is_element && is_deep(folder, BELOW_DEPTH))
        };
        let near = beside.and_then(only).or_else(alone).map(|held| &held.id);
        near.or_else(|| one_domain(beside?))
            .map(|id| answer(id, FileFit::Near))
    }
}

fn only(held: &[Held]) -> Option<&Held> {
    match held {
        [held] => Some(held),
        _ => None,
    }
}

/// The domain all of `held` lie in.
fn one_domain(held: &[Held]) -> Option<&Arc<str>> {
    let domain = held.first()?.domain.as_ref()?;
    held.iter()
        .all(|held| held.domain.as_ref() == Some(domain))
        .then_some(domain)
}

fn answer(concept: &str, fit: FileFit) -> FileConcept {
    FileConcept {
        concept: concept.to_string(),
        fit,
    }
}

/// Whether the last part of a path reads as a file's name. Only names are known here, and a folder
/// taken for a file would make everything beside it look alike.
fn names_a_file(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    name.trim_start_matches('.').contains('.')
}

/// A path as text, without a look at the disk: `/`-separated, composed (NFC), and with `.`, `..`
/// and doubled separators worked out.
#[derive(Debug, PartialEq, Eq)]
enum Named {
    /// Begins with `/`; a Windows drive is its first part.
    Absolute(String),
    /// Has no leading `/` and stays under the folder it is read from.
    Relative(String),
}

impl Named {
    /// `None` for a path that names nothing: empty, the folder itself, one that climbs out of the
    /// folder it is read from, or one longer than a system opens.
    fn of(path: &str) -> Option<Self> {
        if path.is_empty() || path.len() > PATH_BYTES_MAX || path.contains('\0') {
            return None;
        }
        let is_absolute = is_absolute(path);
        let slashed = if path.contains('\\') {
            Cow::Owned(path.replace('\\', "/"))
        } else {
            Cow::Borrowed(path)
        };
        let whole = slashed.strip_prefix("//?/").unwrap_or(&slashed);
        let mut parts: Vec<&str> = Vec::new();
        for part in whole.split('/') {
            match part {
                "" | "." => {}
                ".." => {
                    let left = parts.pop();
                    if left.is_none() && !is_absolute {
                        return None;
                    }
                }
                part => parts.push(part),
            }
        }
        // macOS keeps these three under `/private` and names them both ways.
        if is_absolute && matches!(parts.as_slice(), ["private", "tmp" | "var" | "etc", ..]) {
            parts.remove(0);
        }
        if parts.is_empty() {
            return None;
        }
        let joined = parts.join("/");
        let composed = nfc(&joined);
        Some(if is_absolute {
            Self::Absolute(format!("/{composed}"))
        } else {
            Self::Relative(composed.into_owned())
        })
    }
}

/// Whether a path begins at the top of a disk: `/`, `\` or a Windows drive.
fn is_absolute(path: &str) -> bool {
    match path.as_bytes() {
        [b'/' | b'\\', ..] => true,
        [letter, b':', b'/' | b'\\', ..] => letter.is_ascii_alphabetic(),
        _ => false,
    }
}
