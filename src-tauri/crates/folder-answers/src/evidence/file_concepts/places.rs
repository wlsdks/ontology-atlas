//! The one place a changed file stands in, for a list that counts each file once.
//!
//! It is narrower than what a file touches: of several concepts that cite the file the surest answers,
//! and of the likenesses only a module folder in which one concept alone has a file.

use std::collections::{HashMap, HashSet};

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

/// Where a file stands, and every concept that can claim it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Belonging {
    pub place: Placing,
    /// The slugs of the notes of all that cite it, or that it lies near, and of their domains.
    pub claimed_by: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Belongings {
    /// In the order of the files that were asked for.
    pub files: Vec<Belonging>,
    /// The notes asked for that are no concept of the map.
    pub missing: Vec<String>,
}

impl FileConcepts {
    /// [`Self::places`] with all that can claim each file, and which of `notes` are no concept here.
    /// O(files × concepts citing one + concepts).
    pub fn belongings(
        &self,
        folders: &CodeFolders,
        code: &[CodeFacts],
        files: &[Vec<String>],
        notes: &[String],
    ) -> Belongings {
        let places = Places {
            folders,
            moved: &MovedFiles::of(code),
        };
        let domains: HashMap<&str, &str> = self
            .concepts
            .iter()
            .filter_map(|held| Some((&*held.concept.note, &*held.domain.as_ref()?.note)))
            .collect();
        let belonging = |names: &Vec<String>| {
            let marks = absolute_names(names)
                .filter_map(|name| {
                    let (source, path) = folders.place(&name)?;
                    Some(self.marks_in(places, source, path, &[], None))
                })
                .flatten();
            let mut claimed_by: Vec<String> = Vec::new();
            for mark in marks {
                let domain = domains.get(&*mark.note).map(ToString::to_string);
                for note in [Some(mark.note), domain].into_iter().flatten() {
                    if !claimed_by.contains(&note) {
                        claimed_by.push(note);
                    }
                }
            }
            Belonging {
                place: self.place_of(places, names),
                claimed_by,
            }
        };
        let known: HashSet<&str> = self.concepts.iter().map(|held| &*held.concept.note).collect();
        let missing = notes.iter().filter(|note| !known.contains(note.as_str()));
        Belongings {
            files: files.iter().map(belonging).collect(),
            missing: missing.cloned().collect(),
        }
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
