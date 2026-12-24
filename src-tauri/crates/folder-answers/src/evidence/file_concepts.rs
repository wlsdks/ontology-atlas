//! Which concept holds each file an agent's tool call names. The answer is about names alone: no
//! file is opened, and a path outside every known code folder is not looked at.
//!
//! A fact first, then a likeness, and nothing where two concepts are equally good:
//!
//! 1. The concept whose own note the file is, or whose own `path:` is the file or the deepest folder
//!    over it.
//! 2. The concept whose file has this one's name in the same folder, as a test has.
//! 3. The one concept of the deepest folder over the file that holds any, when a folder there is its
//!    module ([`Held::speaks_for`]). An element speaks only from the folder of its own file: it is
//!    one piece of a module, and says nothing of the module's other folders.
//! 4. The domain, when several concepts have their files beside this one and all lie in it.
//!
//! Being alone near a file is chance on a map that has only begun, so steps 3 and 4 ask more: the
//! module carries the concept's name, and concepts in a folder beside it show that this is where
//! modules lie. Without the name, `packages/api` with a login under it and `views/library` with a
//! page under it are one shape. What each step was measured to say, and how often it was right, is
//! in the commits that shaped it.

use std::borrow::Cow;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::sync::Arc;

use answer_format::whitespace::trim;
use open_folder::DocumentRow;
use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;
use vault_document::nfc;
use vault_document::schema::MAP_KINDS;

use super::cited_by::folders_over;
use super::{CodeFacts, EvidenceReply, EvidenceRows, SourceChoice};

/// The most files one question may name; a tool call that names more is answered for the first ones.
pub const FILES_PER_QUESTION_MAX: usize = 200;
/// A longer or deeper path names nothing: looking one up costs its length for every folder over it.
pub const FILE_PATH_BYTES_MAX: usize = 1024;
const FOLDERS_MAX: usize = 64;
/// Folders between a concept's file and the module it is in, as `ui/page` in `library/ui/page/a.ts`.
const FOLDERS_IN_MODULE: usize = 2;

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
    /// By the folder in lower case, as a disk that folds case finds it.
    sources: HashMap<String, usize>,
    /// The source the ontology folder lies in, and its path from there: empty for the source itself.
    ontology: Option<(usize, String)>,
}

impl CodeFolders {
    /// In place of the source `folder` was held for: a folder removed and made again by another
    /// repository is that one's. A path that is not absolute changes nothing.
    pub fn add(&mut self, folder: &str, source: usize) {
        if let Some(Named::Absolute(folder)) = Named::of(folder) {
            self.sources.insert(folder.to_lowercase(), source);
        }
    }

    /// The source `folder` itself is held for.
    pub fn source_of(&self, folder: &str) -> Option<usize> {
        match Named::of(folder)? {
            Named::Absolute(folder) => self.sources.get(&folder.to_lowercase()).copied(),
            Named::Relative(_) => None,
        }
    }

    /// The ontology folder, once the code folder it lies in is held: its notes are found there and in
    /// the same place of every worktree.
    pub fn set_ontology(&mut self, folder: &str) {
        let Some(Named::Absolute(folder)) = Named::of(folder) else {
            return;
        };
        self.ontology = match self.sources.get(&folder.to_lowercase()) {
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
            let source = self.sources.get(&folder.to_lowercase())?;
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
    /// Each folder's folders that hold a concept's path, in lower case.
    inside: HashMap<String, HashSet<String>>,
}

/// A concept as the paths hold it.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Held {
    id: Arc<str>,
    is_element: bool,
    /// The id of the domain its note names; a domain's own.
    domain: Option<Arc<str>>,
    /// The words of its slug's last part.
    name: Arc<[String]>,
    code: Option<Arc<CodePlace>>,
}

/// Where a concept's `path:` lies.
#[derive(Debug, PartialEq, Eq)]
struct CodePlace {
    /// The name of its file up to the first dot, in lower case; `None` for a folder.
    file: Option<String>,
    modules: Vec<Module>,
}

/// A folder over a concept's file that carries its name.
#[derive(Debug, PartialEq, Eq)]
struct Module {
    /// In lower case.
    folder: String,
    /// The concept's file lies right in it.
    is_own: bool,
    /// Its name is the concept's or the file's, whole: `pay` for `pay/Pay.java`, where `shop` is a
    /// part of `ShopApp`.
    is_namesake: bool,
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
            let slug = concept.source.rsplit('/').next().unwrap_or_default();
            let held = Held {
                id: concept.id.clone(),
                is_element: &*concept.kind == "element",
                domain: domain.cloned(),
                name: words_of(slug).into(),
                code: None,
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

    /// For each of `paths`, whole paths in `folders`, every concept that cites it: where
    /// [`Self::answer`] gives none because two cite one file, this gives both. `code` holds, by
    /// source, the cited files commits moved: a concept that cites one by its earlier name cites it.
    /// O(cited files + paths × path length).
    pub fn citing(
        &self,
        folders: &CodeFolders,
        code: &[CodeFacts],
        paths: &[String],
    ) -> EvidenceReply {
        let mut earlier_names: HashMap<(usize, &str), Vec<&str>> = HashMap::new();
        for (source, facts) in code.iter().enumerate() {
            for path in facts.cited.keys() {
                if let Some(now) = facts.moved_to(path) {
                    earlier_names.entry((source, now)).or_default().push(path);
                }
            }
        }
        let citing = |path: &String| {
            let Some(Named::Absolute(path)) = Named::of(path) else {
                return Vec::new();
            };
            let Some((source, path)) = folders.place(&path) else {
                return Vec::new();
            };
            let Some(concepts) = self.by_source.get(&source) else {
                return Vec::new();
            };
            let earlier = earlier_names.get(&(source, path)).into_iter().flatten();
            let by_name = earlier.copied().chain(std::iter::once(path));
            let mut named: Vec<&Held> = by_name
                .filter_map(|name| concepts.named.at(name))
                .flatten()
                .collect();
            if named.is_empty() {
                named.extend(concepts.citing(path));
            }
            let mut ids: Vec<String> = named.iter().map(|held| held.id.to_string()).collect();
            ids.sort_unstable();
            ids.dedup();
            ids
        };
        let answered = paths.iter().take(FILES_PER_QUESTION_MAX).map(citing);
        let mut concepts: Vec<Vec<String>> = answered.collect();
        concepts.resize(paths.len(), Vec::new());
        EvidenceReply::ConceptsCiting { concepts }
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
        let is_file = !stated.ends_with(['/', '\\']) && names_a_file(&path);
        let (folder, name) = match path.rsplit_once('/') {
            _ if !is_file => (&*path, None),
            Some((folder, name)) => (folder, Some(name)),
            None => ("", Some(&*path)),
        };
        let held = Held {
            code: Some(Arc::new(CodePlace::of(folder, name, &held.name))),
            ..held.clone()
        };
        self.named.add(&path, &held);
        if is_file {
            self.beside.add(folder, &held);
        }
        for over in with_folders_over(folder).filter(|over| !over.is_empty()) {
            self.under.add(over, &held);
            let folder = over.to_lowercase();
            let parent = parent_of(&folder).to_string();
            self.inside.entry(parent).or_default().insert(folder);
        }
    }

    fn concept_of(&self, path: &str) -> Option<FileConcept> {
        match self.citing(path) {
            [] => self.near(path).map(|id| answer(id, FileFit::Near)),
            named => only(named).map(|held| answer(&held.id, FileFit::Exact)),
        }
    }

    /// The concepts whose own `path:` is `path` or the deepest folder over it.
    fn citing(&self, path: &str) -> &[Held] {
        with_folders_over(path)
            .find_map(|named| self.named.at(named))
            .unwrap_or_default()
    }

    fn near(&self, path: &str) -> Option<&Arc<str>> {
        let folder = parent_of(path);
        let beside = self.beside.at(folder).unwrap_or_default();
        let name = stem_of(path).to_lowercase();
        let mut of_one_name = beside.iter().filter(|held| held.file() == Some(&name));
        if let Some(held) = of_one_name.next().filter(|_| of_one_name.next().is_none()) {
            return Some(&held.id);
        }
        let speaks = |(from, held): (&str, &'_ Held)| {
            held.speaks_for(from, from == folder, |module| self.is_among_modules(module))
        };
        let nearest = Self::nearest(&self.beside, folder).filter(|found| speaks(*found));
        let module = || {
            Self::nearest(&self.under, folder)
                .filter(|(from, held)| !held.is_element && speaks((from, held)))
        };
        if let Some((_, held)) = nearest.or_else(module) {
            return Some(&held.id);
        }
        let is_one_part = !parent_of(folder).is_empty() && self.is_among_modules(folder);
        one_domain(beside).filter(|_| beside.len() > 1 && is_one_part)
    }

    /// The deepest of `folder` and those over it that `held` has any concept for, and that concept
    /// when it is the only one.
    fn nearest<'a, 'p>(held: &'a ByPath<Held>, folder: &'p str) -> Option<(&'p str, &'a Held)> {
        let (from, held) =
            with_folders_over(folder).find_map(|over| Some((over, held.at(over)?)))?;
        Some((from, only(held)?))
    }

    /// Whether the folder that holds `folder` has another with a concept's code.
    fn is_among_modules(&self, folder: &str) -> bool {
        let beside = self.inside.get(&parent_of(folder).to_lowercase());
        beside.is_some_and(|folders| folders.len() > 1)
    }
}

impl Held {
    fn file(&self) -> Option<&String> {
        self.code.as_ref()?.file.as_ref()
    }

    /// Whether the concept, the only one of the folder `from`, stands for a file there or in a folder
    /// below it: its module holds `from`, and lies among other modules, unless the concept's own file
    /// is right in it and has the module's name, or `is_beside` the file asked about.
    fn speaks_for(
        &self,
        from: &str,
        is_beside: bool,
        is_among_modules: impl Fn(&str) -> bool,
    ) -> bool {
        self.code
            .iter()
            .flat_map(|code| &code.modules)
            .any(|module| {
                let holds = depth_of(&module.folder) <= depth_of(from);
                let is_plain = module.is_own && (module.is_namesake || is_beside);
                holds && (is_plain || is_among_modules(&module.folder))
            })
    }
}

impl CodePlace {
    /// `file` is the name of the concept's file in `folder`, and `concept` its own name in words.
    fn of(folder: &str, file: Option<&str>, concept: &[String]) -> Self {
        let file_words = file.map_or_else(Vec::new, |file| words_of(stem_of(file)));
        let module = |(up, over): (usize, &str)| {
            let name = words_of(over.rsplit('/').next().unwrap_or(over));
            let is_namesake = name == concept || name == file_words;
            let is_named = is_namesake || name.iter().all(|word| file_words.contains(word));
            // `src/main` holds a whole program, and `Main` in it is no part of that.
            (is_named && !name.is_empty() && name != ["main"]).then(|| Module {
                folder: over.to_lowercase(),
                is_own: up == 0,
                is_namesake,
            })
        };
        Self {
            file: file.map(|file| stem_of(file).to_lowercase()),
            modules: with_folders_over(folder)
                .take(FOLDERS_IN_MODULE + 1)
                .enumerate()
                .filter_map(module)
                .collect(),
        }
    }
}

/// `path` itself, then every folder over it, the deepest first.
fn with_folders_over(path: &str) -> impl Iterator<Item = &str> {
    std::iter::once(path).chain(folders_over(path))
}

/// The folder a path lies in; empty at the top.
fn parent_of(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(folder, _)| folder)
}

fn depth_of(path: &str) -> usize {
    path.split('/').count()
}

/// A file's name up to its first dot: `refund` for `src/refund.ts` and `src/refund.test.ts`.
fn stem_of(path: &str) -> &str {
    let name = path.rsplit('/').next().unwrap_or(path);
    let name = name.trim_start_matches('.');
    name.split('.').next().unwrap_or(name)
}

/// `HTMLPage`, `html-page` and `html_page` as their words in lower case, in any script.
fn words_of(name: &str) -> Vec<String> {
    let mut words = vec![String::new()];
    let mut characters = name.chars().peekable();
    let mut before = None;
    while let Some(character) = characters.next() {
        let starts_word = character.is_uppercase()
            && (before.is_some_and(|before: char| !before.is_uppercase())
                || characters.peek().is_some_and(|next| next.is_lowercase()));
        if starts_word || !character.is_alphanumeric() {
            words.push(String::new());
        }
        if let Some(word) = words.last_mut().filter(|_| character.is_alphanumeric()) {
            word.extend(character.to_lowercase());
        }
        before = Some(character);
    }
    words.retain(|word| !word.is_empty());
    words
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
    /// folder it is read from, or one past the limits above.
    fn of(path: &str) -> Option<Self> {
        if path.is_empty() || path.len() > FILE_PATH_BYTES_MAX || path.contains('\0') {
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
        if parts.is_empty() || parts.len() > FOLDERS_MAX {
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
