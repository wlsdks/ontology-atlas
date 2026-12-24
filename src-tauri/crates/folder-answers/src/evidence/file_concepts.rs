//! Which concepts a changed file touches, and why: the one rule behind Review, the map's agent marks
//! and Monitor. The answer is about names alone: no file is opened, and a path outside every known
//! code folder is not looked at, which the answer says.
//!
//! Facts first, then a likeness:
//!
//! 1. The concept whose own note the file is ([`FileReason::Document`]).
//! 2. Every concept that cites the file by path: its `path:`, or an element entry that is a path, is
//!    the file or the deepest folder over it that any names ([`FileReason::Path`]). A file commits
//!    moved is still the one an earlier name of it cites.
//! 3. Every other concept whose text names the file ([`FileReason::Text`]).
//! 4. Without any of these, the one concept or domain the file lies near ([`FileReason::Near`]).
//!
//! A project's text is not read for step 3: it lists the areas the map does not cover yet.
//!
//! Near is, in this order: the concept whose file has this one's name in the same folder, as a test
//! has; the one concept of the deepest folder over the file that holds any, when a folder there is
//! its module ([`Held::speaks_for`]), where an element speaks only from the folder of its own file;
//! the domain, when several concepts have their files beside this one and all lie in it. Being alone
//! near a file is chance on a map that has only begun, so the last two ask more: the module carries
//! the concept's name, and concepts in a folder beside it show that this is where modules lie.
//! Without the name, `packages/api` with a login under it and `views/library` with a page under it
//! are one shape. What each step was measured to say, and how often it was right, is in the commits
//! that shaped it.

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
use vault_validation::CONCEPT_KINDS;

use super::{CodeFacts, EvidenceReply, EvidenceRows, SourceChoice};

/// The most files one question may name; the caller asks about more in several.
pub const FILES_PER_QUESTION_MAX: usize = 2000;
/// A longer or deeper path names nothing: looking one up costs its length for every folder over it.
pub const FILE_PATH_BYTES_MAX: usize = 1024;
const FOLDERS_MAX: usize = 64;
/// Folders between a concept's file and the module it is in, as `ui/page` in `library/ui/page/a.ts`.
const FOLDERS_IN_MODULE: usize = 2;

/// What the map says of one file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum FileAnswer {
    /// The concepts it touches, a surer reason first; never empty.
    Touches {
        marks: Vec<FileMark>,
    },
    /// No concept cites it, and it lies near none.
    NoConcept,
    NotLookedAt {
        why: NotLookedAt,
    },
}

/// A concept a file touches.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct FileMark {
    /// Its id in the graph.
    pub concept: String,
    /// The slug of its note.
    pub note: String,
    pub reason: FileReason,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum FileReason {
    /// The file is the concept's own note.
    Document,
    /// The concept cites the file, or a folder that holds it, by path.
    Path,
    /// The concept's text names the file.
    Text,
    /// Nothing cites it, and it lies in the concept's module by its folders: a likeness, never a fact.
    Near {
        /// The folder it rests on, from the top of the code folder; empty for that top.
        folder: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "kebab-case")]
pub enum NotLookedAt {
    /// The path names no file.
    NoPath,
    /// It lies in none of the code folders this map is about.
    OutsideCode,
    /// A relative path that concepts of two code folders answer to: nothing says which is meant.
    SeveralFolders,
    /// It came after the most files one question may name.
    PastLimit,
}

/// The code folders files lie in, and the cited files commits moved in them.
#[derive(Clone, Copy)]
struct Places<'p> {
    folders: &'p CodeFolders,
    moved: &'p MovedFiles,
}

/// The place of a concept in [`FileConcepts::concepts`].
type At = u32;

/// A path, and itself in lower case: worked out once, however many folders over it are looked up.
#[derive(Debug, Clone, Copy)]
struct Spelled<'p> {
    path: &'p str,
    folded: &'p str,
}

impl Spelled<'_> {
    /// The folder it lies in; empty at the top.
    fn folder(self) -> Self {
        Self {
            path: parent_of(self.path),
            folded: parent_of(self.folded),
        }
    }

    /// Itself, then every folder over it, the deepest first; the top is none of them.
    fn with_folders_over(self) -> impl Iterator<Item = Self> {
        let over = |place: &Self| Some(place.folder()).filter(|over| !over.path.is_empty());
        std::iter::successors(Some(self), over)
    }
}

/// A concept, and how it spells the path; `None` for all in lower case.
type Naming = (At, Option<Box<str>>);

/// Concepts by path, found by the same spelling first and then by the only one that differs in letter
/// case alone, as a disk that folds case finds a file. Unicode forms are one spelling.
#[derive(Debug, Clone, Default)]
struct ByPath {
    /// By the path in lower case.
    folded: HashMap<Box<str>, Vec<Naming>>,
}

impl ByPath {
    fn add(&mut self, path: &str, at: At) {
        let folded = path.to_lowercase();
        let spelling = (folded != path).then(|| path.into());
        let concepts = self.folded.entry(folded.into()).or_default();
        let named = (at, spelling);
        // Concepts are added one after another, so one that comes again under a path is the last.
        if concepts.last() != Some(&named) {
            concepts.push(named);
        }
    }

    /// `None` where no concept names the path; empty where several spellings are as near.
    fn at(&self, place: Spelled) -> Option<Vec<At>> {
        self.at_among(place, &|_| true)
    }

    /// [`Self::at`] as if the paths named only the concepts `is_asked` lets through.
    fn at_among(&self, place: Spelled, is_asked: &dyn Fn(At) -> bool) -> Option<Vec<At>> {
        let concepts = self.folded.get(place.folded)?;
        let asked = || concepts.iter().filter(|(at, _)| is_asked(*at));
        let spelled = |(at, spelling): &Naming| {
            let is_it = spelling.as_deref().unwrap_or(place.folded) == place.path;
            is_it.then_some(*at)
        };
        let same: Vec<At> = asked().filter_map(spelled).collect();
        if !same.is_empty() {
            return Some(same);
        }
        let first = &asked().next()?.1;
        let is_one = asked().all(|(_, spelling)| spelling == first);
        is_one.then(|| asked().map(|(at, _)| *at).collect())
    }
}

/// The folders on this computer whose files the concepts' paths can name, each with the source it is
/// ([`SourceChoice`]): a repository, and every worktree of it.
#[derive(Debug, Clone, Default)]
pub struct CodeFolders {
    /// By the folder in lower case, as a disk that folds case finds it.
    sources: HashMap<String, usize>,
    /// The source the ontology folder lies in, and its path from there in lower case: empty for the
    /// source itself.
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
                .map(|(source, path)| (source, path.to_lowercase())),
        };
    }

    /// The path under the ontology folder of a file at `path` in `source`.
    fn note_path<'a>(&self, source: usize, place: Spelled<'a>) -> Option<Spelled<'a>> {
        let (held, folder) = self.ontology.as_ref()?;
        if *held != source {
            return None;
        }
        if folder.is_empty() {
            return Some(place);
        }
        let below = place
            .folded
            .strip_prefix(&**folder)
            .and_then(|rest| rest.strip_prefix('/'))?;
        let folders = folder.split('/').count();
        let path = place.path.splitn(folders + 1, '/').last()?;
        Some(Spelled {
            path,
            folded: below,
        })
    }

    /// The source `path` lies in, by the deepest folder that holds it, and its path from there.
    fn place<'a>(&self, path: &'a str) -> Option<(usize, &'a str)> {
        let folded = path.to_lowercase();
        let place = Spelled {
            path,
            folded: &folded,
        };
        place.with_folders_over().skip(1).find_map(|folder| {
            let source = self.sources.get(folder.folded)?;
            Some((*source, path.get(folder.path.len() + 1..)?))
        })
    }
}

/// The concepts of one source by the paths they name.
#[derive(Debug, Clone, Default)]
struct SourceConcepts {
    named: ByPath,
    /// By each file a concept's text names.
    in_text: ByPath,
    /// By the folder a concept's file lies in.
    beside: ByPath,
    /// By every folder over a concept's path, in lower case, the one concept there; `None` for more.
    under: HashMap<Box<str>, Option<At>>,
    /// Each folder's folders that hold a concept's path, in lower case.
    inside: HashMap<Box<str>, HashSet<Box<str>>>,
}

/// A concept as the paths hold it.
#[derive(Debug, Clone)]
struct Held {
    concept: Arc<Concept>,
    is_element: bool,
    /// The domain its note names; a domain's own.
    domain: Option<Arc<Concept>>,
    code: Option<CodePlace>,
}

#[derive(Debug)]
struct Concept {
    id: Arc<str>,
    /// The slug of its note.
    note: Arc<str>,
    /// The projects that contain it, by the name after `project:` in their ids.
    projects: Vec<Arc<str>>,
}

impl Concept {
    fn mark(&self, reason: FileReason) -> FileMark {
        FileMark {
            concept: self.id.to_string(),
            note: self.note.to_string(),
            reason,
        }
    }
}

/// Where a concept's `path:` lies.
#[derive(Debug, Clone)]
struct CodePlace {
    /// The name of its file up to the first dot, in lower case; `None` for a folder.
    file: Option<String>,
    modules: Vec<Module>,
}

/// A folder over a concept's file that carries its name.
#[derive(Debug, Clone)]
struct Module {
    /// In lower case.
    folder: String,
    /// The concept's file lies right in it.
    is_own: bool,
    /// Its name is the concept's or the file's, whole: `pay` for `pay/Pay.java`, where `shop` is a
    /// part of `ShopApp`.
    is_namesake: bool,
}

/// The names that cite a file commits moved, by its source and each name commits gave it since.
struct MovedFiles(HashMap<(usize, String), Vec<String>>);

impl MovedFiles {
    /// `code` by source. O(cited files).
    fn of(code: &[CodeFacts]) -> Self {
        let mut cited_as: HashMap<(usize, String), Vec<String>> = HashMap::new();
        for (source, facts) in code.iter().enumerate() {
            for (cited, change) in &facts.cited {
                let Some(Named::Relative(cited)) = Named::of(cited) else {
                    continue;
                };
                for later in &change.later_names {
                    let names = cited_as.entry((source, nfc(later).into_owned()));
                    names.or_default().push(cited.clone());
                }
            }
        }
        Self(cited_as)
    }

    fn cited_as(&self, source: usize, path: &str) -> &[String] {
        if self.0.is_empty() {
            return &[];
        }
        let names = self.0.get(&(source, path.to_string()));
        names.map_or(&[], Vec::as_slice)
    }
}

/// Every concept with a note, ready to be asked about files.
#[derive(Debug, Clone, Default)]
pub struct FileConcepts {
    concepts: Vec<Held>,
    by_source: HashMap<usize, SourceConcepts>,
    /// By the note's path under the ontology folder.
    notes: ByPath,
    /// The name of each project, by its note's slug.
    projects: HashMap<Arc<str>, Arc<str>>,
}

impl FileConcepts {
    /// O(notes + concepts + the paths they name × their depth).
    pub fn of(rows: &EvidenceRows, choice: &SourceChoice) -> Self {
        let sources = rows.note_sources(choice);
        let cited = rows.cited_paths();
        let notes: HashMap<&str, &DocumentRow> = rows
            .notes
            .iter()
            .map(|note| (&*note.slug, &**note))
            .collect();
        let known: Vec<(&DocumentRow, Arc<Concept>, &str)> = rows
            .concepts
            .iter()
            .filter(|row| row.has_own_document && MAP_KINDS.contains(&&*row.kind))
            .filter_map(|row| {
                let concept = Concept {
                    id: row.id.clone(),
                    note: row.source.clone(),
                    projects: row.project_ids.clone(),
                };
                Some((*notes.get(&*row.source)?, Arc::new(concept), &*row.kind))
            })
            .collect();
        let of_kind = |kind: &'static str| {
            let of_it = known.iter().filter(move |(.., its)| *its == kind);
            of_it.map(|(_, concept, _)| concept)
        };
        let domains: HashMap<&str, &Arc<Concept>> = of_kind("domain")
            .map(|domain| (&*domain.note, domain))
            .collect();
        let projects = of_kind("project")
            .filter_map(|project| {
                let name = project.id.strip_prefix("project:")?;
                Some((project.note.clone(), name.into()))
            })
            .collect();
        let mut made = Self {
            projects,
            ..Self::default()
        };
        for (at, (note, concept, kind)) in (0..).zip(&known) {
            let domain = match *kind {
                "domain" => Some(concept),
                _ => note
                    .frontmatter
                    .text("domain")
                    .and_then(|domain| domains.get(trim(domain)).copied()),
            };
            made.notes.add(&nfc(&note.path), at);
            let source = made.by_source.entry(sources.of(&concept.note)).or_default();
            let slug = concept.note.rsplit('/').next().unwrap_or_default();
            let own = note.frontmatter.text("path").map(trim);
            let code = own.and_then(|path| source.add_own(path, at, &words_of(slug)));
            for path in cited.path_entries(&note.frontmatter) {
                source.add_named(path, at);
            }
            if CONCEPT_KINDS.contains(kind) {
                for path in &note.files_named {
                    source.in_text.add(path, at);
                }
            }
            made.concepts.push(Held {
                concept: Arc::clone(concept),
                is_element: *kind == "element",
                domain: domain.cloned(),
                code,
            });
        }
        made
    }

    /// For each of `paths` in order, what the map says of it. A relative path is read from `from`, the
    /// folder its agent works in, and without one from every code folder. With `project`, the slug of
    /// a project's note, a concept other projects alone contain is left out. `code` tells, by source,
    /// which cited files commits moved. O(cited files + paths × their depth), whatever the size of the
    /// map.
    pub fn answer(
        &self,
        folders: &CodeFolders,
        code: &[CodeFacts],
        paths: &[String],
        from: Option<&str>,
        project: Option<&str>,
    ) -> EvidenceReply {
        let project = project.and_then(|slug| self.projects.get(slug));
        let places = Places {
            folders,
            moved: &MovedFiles::of(code),
        };
        let asked = |(at, path): (usize, &String)| {
            if at >= FILES_PER_QUESTION_MAX {
                return FileAnswer::NotLookedAt {
                    why: NotLookedAt::PastLimit,
                };
            }
            self.answer_of(places, path, from, project)
        };
        EvidenceReply::ConceptsOf {
            files: paths.iter().enumerate().map(asked).collect(),
        }
    }

    fn answer_of(
        &self,
        places: Places,
        path: &str,
        from: Option<&str>,
        project: Option<&Arc<str>>,
    ) -> FileAnswer {
        let not_looked_at = |why| FileAnswer::NotLookedAt { why };
        let named = match from.filter(|_| !is_absolute(path)) {
            Some(from) if !path.is_empty() => Named::of(&format!("{from}/{path}")),
            _ => Named::of(path),
        };
        let marks = match named {
            None => return not_looked_at(NotLookedAt::NoPath),
            Some(Named::Absolute(path)) => {
                let Some((source, path)) = places.folders.place(&path) else {
                    return not_looked_at(NotLookedAt::OutsideCode);
                };
                self.marks_in(places, source, path, project)
            }
            Some(Named::Relative(path)) => {
                let ontology = places.folders.ontology.as_ref().map(|(source, _)| *source);
                let sources: BTreeSet<usize> =
                    self.by_source.keys().copied().chain(ontology).collect();
                let mut found = sources
                    .into_iter()
                    .map(|source| self.marks_in(places, source, &path, project))
                    .filter(|marks| !marks.is_empty());
                let marks = found.next().unwrap_or_default();
                if found.next().is_some() {
                    return not_looked_at(NotLookedAt::SeveralFolders);
                }
                marks
            }
        };
        if marks.is_empty() {
            FileAnswer::NoConcept
        } else {
            FileAnswer::Touches { marks }
        }
    }

    fn marks_in(
        &self,
        Places { folders, moved }: Places,
        at_source: usize,
        path: &str,
        project: Option<&Arc<str>>,
    ) -> Vec<FileMark> {
        let of = |at: &At| self.concepts.get(*at as usize);
        let is_in_project = |concept: &Concept| {
            project.is_none_or(|project| {
                concept.projects.is_empty() || concept.projects.contains(project)
            })
        };
        let is_asked = |at: At| of(&at).is_some_and(|held| is_in_project(&held.concept));
        let folded = path.to_lowercase();
        let place = Spelled {
            path,
            folded: &folded,
        };
        let note = folders
            .note_path(at_source, place)
            .and_then(|note| self.notes.at(note));
        if let Some(own) = note {
            let own = only(&own).and_then(of).map(|held| &held.concept);
            let mark = own.map(|concept| concept.mark(FileReason::Document));
            return mark.into_iter().collect();
        }
        let Some(source) = self.by_source.get(&at_source) else {
            return Vec::new();
        };
        let by_path = source.citing(place, moved.cited_as(at_source, path), &is_asked);
        let in_text = source
            .in_text
            .at_among(place, &is_asked)
            .unwrap_or_default();
        let in_text = in_text.iter().filter(|at| !by_path.contains(at));
        let cited = by_path
            .iter()
            .map(|at| (at, FileReason::Path))
            .chain(in_text.map(|at| (at, FileReason::Text)));
        let marks: Vec<FileMark> = cited
            .filter_map(|(at, reason)| Some((&of(at)?.concept, reason)))
            .map(|(concept, reason)| concept.mark(reason))
            .collect();
        if !marks.is_empty() {
            return marks;
        }
        let near = source.near(&self.concepts, place);
        near.filter(|(concept, _)| is_in_project(concept))
            .map(|(concept, folder)| {
                concept.mark(FileReason::Near {
                    folder: folder.to_string(),
                })
            })
            .into_iter()
            .collect()
    }
}

impl SourceConcepts {
    /// A concept's own `path:`, and where that lies.
    fn add_own(&mut self, stated: &str, at: At, concept: &[String]) -> Option<CodePlace> {
        let path = self.add_named(stated, at)?;
        let is_file = !stated.ends_with(['/', '\\']) && names_a_file(&path);
        let (folder, name) = match path.rsplit_once('/') {
            _ if !is_file => (&*path, None),
            Some((folder, name)) => (folder, Some(name)),
            None => ("", Some(&*path)),
        };
        if is_file {
            self.beside.add(folder, at);
        }
        let folder_below = folder.to_lowercase();
        for over in with_folders_over(&folder_below).filter(|over| !over.is_empty()) {
            let one = self.under.entry(over.into()).or_insert(Some(at));
            if *one != Some(at) {
                *one = None;
            }
            let parent = self.inside.entry(parent_of(over).into()).or_default();
            parent.insert(over.into());
        }
        Some(CodePlace::of(folder, name, concept))
    }

    /// The path as it is held; `None` for one that names nothing under the code folder.
    fn add_named(&mut self, stated: &str, at: At) -> Option<String> {
        let Named::Relative(path) = Named::of(stated)? else {
            return None;
        };
        self.named.add(&path, at);
        Some(path)
    }

    /// The concepts that cite the file at `place` by that name or by one it had `before`, else those
    /// that cite the deepest folder over it that any cites: of the concepts `is_asked` lets through.
    fn citing(&self, place: Spelled, before: &[String], is_asked: &dyn Fn(At) -> bool) -> Vec<At> {
        let by_earlier = before.iter().filter_map(|name| {
            let folded = name.to_lowercase();
            let earlier = Spelled {
                path: name,
                folded: &folded,
            };
            self.named.at_among(earlier, is_asked)
        });
        let mut cited: Vec<At> = by_earlier.flatten().collect();
        if !cited.is_empty() {
            cited.extend(self.named.at_among(place, is_asked).unwrap_or_default());
            cited.sort_unstable();
            cited.dedup();
            return cited;
        }
        place
            .with_folders_over()
            .find_map(|named| self.named.at_among(named, is_asked))
            .unwrap_or_default()
    }

    /// The concept `path` lies near, and the folder that says so.
    fn near<'a, 'p>(
        &self,
        concepts: &'a [Held],
        place: Spelled<'p>,
    ) -> Option<(&'a Arc<Concept>, &'p str)> {
        let folder = place.folder();
        let of = |at: At| concepts.get(at as usize);
        let beside: Vec<&Held> = self
            .beside
            .at(folder)
            .unwrap_or_default()
            .iter()
            .filter_map(|at| of(*at))
            .collect();
        let name = stem_of(place.folded);
        let mut of_one_name = beside.iter().filter(|held| held.file() == Some(name));
        if let Some(held) = of_one_name.next().filter(|_| of_one_name.next().is_none()) {
            return Some((&held.concept, folder.path));
        }
        let speaks = |(from, held): (&str, &'_ Held)| {
            held.speaks_for(from, from == folder.path, |module| {
                self.is_among_modules(module)
            })
        };
        let nearest = || {
            let (from, held) = folder
                .with_folders_over()
                .find_map(|over| Some((over.path, self.beside.at(over)?)))?;
            Some((from, of(*only(&held)?)?)).filter(|found| speaks(*found))
        };
        let module = || {
            let (from, one) = folder
                .with_folders_over()
                .find_map(|over| Some((over.path, self.under.get(over.folded)?)))?;
            Some((from, of((*one)?)?))
                .filter(|(from, held)| !held.is_element && speaks((from, held)))
        };
        if let Some((from, held)) = nearest().or_else(module) {
            return Some((&held.concept, from));
        }
        let is_one_part = folder.path.contains('/') && self.is_among_modules(folder.folded);
        let domain = one_domain(&beside).filter(|_| beside.len() > 1 && is_one_part)?;
        Some((domain, folder.path))
    }

    /// Whether the folder that holds `folder`, in lower case, has another with a concept's code.
    fn is_among_modules(&self, folder: &str) -> bool {
        let beside = self.inside.get(parent_of(folder));
        beside.is_some_and(|folders| folders.len() > 1)
    }
}

impl Held {
    fn file(&self) -> Option<&str> {
        self.code.as_ref()?.file.as_deref()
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

/// The folders that hold `path`, the deepest first; the top of its repository is none of them.
fn folders_over(path: &str) -> impl Iterator<Item = &str> {
    let named = |(slash, _): (usize, _)| path.get(..slash).filter(|folder| !folder.is_empty());
    path.rmatch_indices('/').filter_map(named)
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

fn only(held: &[At]) -> Option<&At> {
    match held {
        [held] => Some(held),
        _ => None,
    }
}

/// The domain all of `held` lie in.
fn one_domain<'a>(held: &[&'a Held]) -> Option<&'a Arc<Concept>> {
    let domain = held.first()?.domain.as_ref()?;
    let is_it = |held: &&Held| {
        let its = held.domain.as_ref();
        its.is_some_and(|its| Arc::ptr_eq(its, domain))
    };
    held.iter().all(is_it).then_some(domain)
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
