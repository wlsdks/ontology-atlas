//! The one place a changed file stands in, for a list that counts each file once.
//!
//! It is narrower than what a file touches: of several concepts that cite the file the surest answers,
//! and of the likenesses only a module folder in which one concept alone has a file.

use std::collections::{BTreeSet, HashMap};

use super::super::ConceptReach;
use super::names::{Named, Spelled};
use super::{CodeFacts, CodeFolders, FileConcepts, FileMark, FileReason, MovedFiles, Places};

/// Where a file stands on the map.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Placing {
    /// The concept cites it, or it is the concept's own note.
    Concept {
        concept: String,
        note: String,
    },
    /// Nothing cites it, and it lies in the module folder of the concept.
    ModuleOf {
        concept: String,
        note: String,
        folder: String,
    },
    Nowhere,
    /// It lies in none of the code folders this map is about.
    OutsideCode,
}

/// Where a file stands, and in which of the concepts that were asked for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Belonging {
    pub place: Placing,
    /// Those that cite it or name it in their text, or contain one that does.
    pub lies_in: Vec<String>,
    /// Those whose code it only lies near, cited by nothing of theirs: a likeness.
    pub lies_near: Vec<String>,
}

impl FileConcepts {
    /// [`Self::places`] with the concepts of `asked` that have each file. O(notes of `asked` + files ×
    /// concepts citing one × those of `asked` with its note).
    pub fn belongings(
        &self,
        folders: &CodeFolders,
        code: &[CodeFacts],
        files: &[Vec<String>],
        asked: &HashMap<String, ConceptReach>,
    ) -> Vec<Belonging> {
        let places = Places {
            folders,
            moved: &MovedFiles::of(code),
        };
        let mut asked_with: HashMap<&str, Vec<&String>> = HashMap::new();
        for (slug, reach) in asked {
            for note in &reach.notes {
                asked_with.entry(note).or_default().push(slug);
            }
        }
        let belonging = |names: &Vec<String>| {
            let marks = absolute_names(names).filter_map(|name| {
                let (source, path) = folders.place(&name)?;
                Some(self.marks_in(places, source, path, &[], None))
            });
            let mut lies_in: BTreeSet<&String> = BTreeSet::new();
            let mut near = BTreeSet::new();
            for mark in marks.flatten() {
                let slugs = asked_with.get(&*mark.note).into_iter().flatten().copied();
                match mark.reason {
                    FileReason::Near { .. } => near.extend(slugs),
                    _ => lies_in.extend(slugs),
                }
            }
            Belonging {
                place: self.place_of(places, names),
                lies_near: near
                    .difference(&lies_in)
                    .map(|slug| (*slug).clone())
                    .collect(),
                lies_in: lies_in.into_iter().cloned().collect(),
            }
        };
        files.iter().map(belonging).collect()
    }

    /// For each file, by the absolute paths it has and had. A concept that cites a name it had is
    /// surer than one that cites a folder it moved into. `code` as [`FileConcepts::answer`] takes it.
    pub fn places(
        &self,
        folders: &CodeFolders,
        code: &[CodeFacts],
        files: &[Vec<String>],
    ) -> Vec<Placing> {
        let places = Places {
            folders,
            moved: &MovedFiles::of(code),
        };
        let place = |names: &Vec<String>| self.place_of(places, names);
        files.iter().map(place).collect()
    }

    fn place_of(&self, places: Places, names: &[String]) -> Placing {
        let absolute: Vec<_> = absolute_names(names).collect();
        let mut lying = absolute
            .iter()
            .filter_map(|name| places.folders.place(name));
        let Some((source, path)) = lying.next() else {
            return Placing::OutsideCode;
        };
        let before: Vec<(usize, &str)> = lying.collect();
        let names_before: Vec<String> = before
            .iter()
            .filter(|(its, _)| *its == source)
            .map(|(_, path)| (*path).to_string())
            .collect();
        let now = std::iter::once_with(|| self.citing(places, source, path, &names_before));
        let before = before
            .iter()
            .map(|(source, path)| self.citing(places, *source, path, &[]));
        if let Some(FileMark { concept, note, .. }) = now.chain(before).flatten().next() {
            return Placing::Concept { concept, note };
        }
        let lower = path.to_lowercase();
        let folder = Spelled {
            path,
            folded: &lower,
        }
        .folder();
        let module = self.by_source.get(&source);
        let module = module.and_then(|source| source.module_of(&self.concepts, folder));
        module.map_or(Placing::Nowhere, |(folder, held)| Placing::ModuleOf {
            concept: held.concept.id.to_string(),
            note: held.concept.note.to_string(),
            folder: folder.to_string(),
        })
    }

    fn citing(
        &self,
        places: Places,
        source: usize,
        path: &str,
        before: &[String],
    ) -> Option<FileMark> {
        let marks = self.marks_in(places, source, path, before, None);
        let is_citing = |mark: &FileMark| !matches!(mark.reason, FileReason::Near { .. });
        marks.into_iter().find(is_citing)
    }
}

fn absolute_names(names: &[String]) -> impl Iterator<Item = String> + '_ {
    names.iter().filter_map(|name| match Named::of(name)? {
        Named::Absolute(name) => Some(name),
        Named::Relative(_) => None,
    })
}

#[cfg(test)]
mod tests;
