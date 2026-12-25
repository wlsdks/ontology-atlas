//! Where an imported name is declared, found by structure: an import names a module, the module is
//! resolved to its files once, and the name is looked up in those files' declarations only. A
//! same-named declaration anywhere else neither competes with the import nor costs time.
//!
//! One survey is built per call from the product files and holds each file's declarations by name,
//! every module path a file answers to, and each spec's resolution. After that pass, a read costs
//! the number of imports and calls it examines: each lookup is a few map reads.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};

use crate::import_bindings::{Imports, Spec, language_of, segment_suffixes, stems_of};
use crate::posix_path::dirname;
use crate::product_index::{DeclarationRow, ProductIndex};

/// A spec answering to more files than this names no one module (`utils`).
const MODULE_FILES: usize = 8;

/// Adds `value` to the list of `key` once. All of one value's keys are added before the next value's,
/// so a repeat can only be the last entry.
fn push_unique(map: &mut HashMap<String, Vec<String>>, key: String, value: &str) {
    let list = map.entry(key).or_default();
    if list.last().is_none_or(|held| held != value) {
        list.push(value.to_string());
    }
}

pub struct DeclarationSurvey {
    /// name, and `*.name` for a `Receiver.name` method, to the declarations of it.
    index: HashMap<String, Vec<DeclarationRow>>,
    stems: HashMap<String, Vec<String>>,
    suffixes: HashMap<String, Vec<String>>,
    folders: HashMap<String, Vec<String>>,
    resolved: RefCell<HashMap<String, Vec<String>>>,
}

impl DeclarationSurvey {
    pub fn of(products: &ProductIndex) -> Self {
        let mut index: HashMap<String, Vec<DeclarationRow>> = HashMap::new();
        for file in &products.files {
            for row in &file.declarations {
                // A Go method `Node.Subscribe` is also found by the bare name its callers write.
                let mut keys = vec![row.name.clone()];
                if row.name.contains('.') {
                    keys.push(format!("*.{}", row.name.rsplit('.').next().unwrap_or("")));
                }
                for key in keys {
                    index.entry(key).or_default().push(row.clone());
                }
            }
        }
        let mut stems = HashMap::new();
        let mut suffixes = HashMap::new();
        let mut folders = HashMap::new();
        for file in &products.files {
            let path = file.path.as_str();
            push_unique(&mut folders, dirname(path), path);
            for stem in stems_of(path) {
                push_unique(&mut stems, stem.clone(), path);
                for suffix in segment_suffixes(&stem) {
                    push_unique(&mut suffixes, suffix, path);
                }
            }
        }
        Self {
            index,
            stems,
            suffixes,
            folders,
            resolved: RefCell::new(HashMap::new()),
        }
    }

    /// The files a spec names: none when it names no file or too many to be one module.
    pub fn module_paths(&self, spec: &Spec) -> Vec<String> {
        let key = spec.key();
        if let Some(held) = self.resolved.borrow().get(&key) {
            return held.clone();
        }
        let mut list: Vec<String> = Vec::new();
        if let Some(go) = spec.go_path() {
            for suffix in segment_suffixes(go) {
                if let Some(found) = self.folders.get(&suffix).filter(|_| !suffix.is_empty()) {
                    list.clone_from(found);
                    break;
                }
            }
        } else if let Some(exact) = spec.exact_path() {
            list = self.stems.get(exact).cloned().unwrap_or_default();
        } else if let Some(tail) = spec.tail_path() {
            list = self.suffixes.get(tail).cloned().unwrap_or_default();
        }
        if list.len() > MODULE_FILES {
            list.clear();
        }
        self.resolved.borrow_mut().insert(key, list.clone());
        list
    }

    /// Declarations of `key` in the files of `list`, in its order.
    pub fn rows_among(&self, list: &[String], key: &str) -> Vec<DeclarationRow> {
        if list.is_empty() {
            return Vec::new();
        }
        let place_of: HashMap<&str, usize> = list.iter().map(String::as_str).zip(0..).collect();
        let mut rows: Vec<(usize, &DeclarationRow)> = self
            .index
            .get(key)
            .into_iter()
            .flatten()
            .filter_map(|row| Some((*place_of.get(row.path.as_str())?, row)))
            .collect();
        rows.sort_by_key(|(place, _)| *place);
        rows.into_iter().map(|(_, row)| row.clone()).collect()
    }

    /// Every file in one folder (a Go package).
    pub fn folder(&self, path: &str) -> Vec<String> {
        self.folders
            .get(&dirname(path))
            .cloned()
            .unwrap_or_default()
    }

    /// Declarations of `name` (or a `Type.name` method) in the module `spec` names.
    pub fn rows_in(&self, spec: &Spec, name: &str) -> Vec<DeclarationRow> {
        let list = self.module_paths(spec);
        let mut rows = self.rows_among(&list, name);
        rows.extend(self.rows_among(&list, &format!("*.{name}")));
        rows
    }

    /// Every file the modules `imports` names resolve to, in `path`'s language.
    pub fn imported_paths(&self, path: &str, imports: &Imports) -> Vec<String> {
        let language = language_of(path);
        let mut seen = HashSet::new();
        imports
            .specs
            .iter()
            .flat_map(|spec| self.module_paths(spec))
            .filter(|found| seen.insert(found.clone()))
            .filter(|found| language_of(found) == language)
            .collect()
    }

    /// Files the specs name, merged and in `path`'s language, never `path` itself.
    pub fn paths_for(&self, path: &str, specs: &[Spec]) -> Vec<String> {
        let language = language_of(path);
        let mut seen = HashSet::new();
        specs
            .iter()
            .flat_map(|spec| self.module_paths(spec))
            .filter(|found| seen.insert(found.clone()))
            .filter(|found| language_of(found) == language && found != path)
            .collect()
    }

    /// Every declaration of `name` anywhere: only for a binding whose module names no file.
    pub fn everywhere(&self, name: &str) -> Vec<DeclarationRow> {
        let mut rows = self.index.get(name).cloned().unwrap_or_default();
        rows.extend(
            self.index
                .get(&format!("*.{name}"))
                .cloned()
                .unwrap_or_default(),
        );
        rows
    }
}
