//! Which concept holds each file an agent's tool call names. The answer is about names alone: no
//! file is opened, and a path outside every known code folder is not looked at.
//!
//! The first of these with one concept decides; the first with two or more leaves the file without
//! an answer, for nothing says which of them is meant:
//!
//! 1. The concept whose own `path:` is the file, or the deepest folder over it: a fact.
//! 2. The concept whose file lies in the same folder as this one, then in the folder above it: a
//!    likeness. The repository's top and its first folders are no module, so a map with one concept
//!    never takes every file, and a folder above must be one folder deeper still to count.

use std::borrow::Cow;
use std::collections::HashMap;

use answer_format::whitespace::trim;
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
/// How many folders deep a folder is, at the least, for files beside a concept's to be like it.
const MODULE_DEPTH: usize = 2;
/// How far above a file a concept's file may lie: its own folder, and the one over that.
const FOLDERS_UP: usize = 2;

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
    /// The concept's own `path:` is the file or a folder that holds it.
    Exact,
    /// The file lies beside the concept's file: a likeness, never a fact.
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
}

impl CodeFolders {
    /// A folder that is already held, or that is no absolute path, changes nothing.
    pub fn add(&mut self, folder: &str, source: usize) {
        if let Some(Named::Absolute(folder)) = Named::of(folder) {
            self.sources.add(&folder, &source);
        }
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
    named: ByPath<String>,
    /// By the folder a concept's file lies in.
    beside: ByPath<String>,
}

/// Every concept with a `path:` of its own, ready to be asked about files.
#[derive(Debug, Clone, Default)]
pub struct FileConcepts {
    by_source: HashMap<usize, SourceConcepts>,
}

impl FileConcepts {
    /// O(notes + concepts).
    pub fn of(rows: &EvidenceRows, choice: &SourceChoice) -> Self {
        let sources = rows.note_sources(choice);
        let paths: HashMap<&str, &str> = rows
            .notes
            .iter()
            .filter_map(|note| Some((&*note.slug, note.frontmatter.text("path")?)))
            .collect();
        let mut by_source: HashMap<usize, SourceConcepts> = HashMap::new();
        for concept in &rows.concepts {
            if !concept.has_own_document || !MAP_KINDS.contains(&&*concept.kind) {
                continue;
            }
            let stated = paths.get(&*concept.source).map(|path| trim(path));
            let Some(Named::Relative(path)) = stated.and_then(Named::of) else {
                continue;
            };
            let held = by_source.entry(sources.of(&concept.source)).or_default();
            let id = concept.id.to_string();
            held.named.add(&path, &id);
            let is_file =
                stated.is_some_and(|stated| !stated.ends_with(['/', '\\'])) && names_a_file(&path);
            if let Some(folder) = folders_over(&path).next().filter(|_| is_file) {
                held.beside.add(folder, &id);
            }
        }
        Self { by_source }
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
                self.by_source.get(&source)?.concept_of(path)
            }
            Named::Relative(path) => {
                let mut found = self
                    .by_source
                    .values()
                    .filter_map(|source| source.concept_of(&path));
                // Two code folders that both have such a file: nothing says which is meant.
                found.next().filter(|_| found.next().is_none())
            }
        }
    }
}

impl SourceConcepts {
    fn concept_of(&self, path: &str) -> Option<FileConcept> {
        let mut holding = std::iter::once(path).chain(folders_over(path));
        if let Some(named) = holding.find_map(|named| self.named.at(named)) {
            return only(named, FileFit::Exact);
        }
        let beside = folders_over(path)
            .take(FOLDERS_UP)
            .enumerate()
            .filter(|(up, folder)| folder.split('/').count() >= MODULE_DEPTH + up)
            .find_map(|(_, folder)| self.beside.at(folder))?;
        only(beside, FileFit::Near)
    }
}

fn only(concepts: &[String], fit: FileFit) -> Option<FileConcept> {
    match concepts {
        [concept] => Some(FileConcept {
            concept: concept.clone(),
            fit,
        }),
        _ => None,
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
