//! Unit-to-unit import edges from product code: no test file and no type-only import. The edges
//! are the import scan's own, placed on the units the map lists.

use std::collections::{BTreeSet, HashMap};

use confined_files::SourceFiles;
use source_scan::{ImportScanOptions, ImportUsage, SourceRole, scan_imports};

use crate::unit_collection::Collection;

/// A unit lists at most this many imports.
pub const IMPORTS_PER_UNIT: usize = 8;

/// For each unit, by index, the paths of the other units its product code imports, in UTF-16
/// order. A scan that finds nothing, or that a census refused a read of, leaves every set empty.
pub fn unit_imports(
    source: &dyn SourceFiles,
    root_label: &str,
    collection: &Collection,
    ignore: &[String],
) -> Vec<BTreeSet<String>> {
    let mut edges: Vec<BTreeSet<String>> = vec![BTreeSet::new(); collection.units.len()];
    let scan = scan_imports(
        source,
        root_label,
        &ImportScanOptions {
            ignore: ignore.to_vec(),
            ..ImportScanOptions::default()
        },
    );
    if source.refused_a_read() {
        return edges;
    }
    let units_by_folder = UnitsByFolder::of(collection);
    let mut add = |from: &str, target: Option<usize>| {
        let (Some(from_unit), Some(target)) = (collection.unit_of_file.get(from), target) else {
            return;
        };
        if *from_unit == target {
            return;
        }
        if let (Some(row), Some(unit)) = (edges.get_mut(*from_unit), collection.units.get(target)) {
            row.insert(unit.path.clone());
        }
    };
    for edge in &scan.edges {
        if edge.source_role != SourceRole::Production || edge.import_usage == ImportUsage::TypeOnly
        {
            continue;
        }
        add(&edge.from, collection.unit_of_file.get(&edge.to).copied());
    }
    if let Some(evidence) = &scan.package_import_evidence {
        for row in &evidence.package_imports {
            if row.source_role == SourceRole::Production {
                add(&row.from_file, units_by_folder.unit_of(&row.to_package));
            }
        }
    }
    let mut unit_of_member: HashMap<&str, usize> = HashMap::new();
    for member in &collection.members {
        let Some(name) = member.name.as_deref().filter(|name| !name.is_empty()) else {
            continue;
        };
        let mut inside: Vec<usize> = collection
            .units
            .iter()
            .enumerate()
            .filter(|(_, unit)| {
                unit.path == member.path
                    || unit
                        .path
                        .strip_prefix(&member.path)
                        .is_some_and(|rest| rest.starts_with('/'))
            })
            .map(|(index, _)| index)
            .collect();
        inside.sort_by(|left, right| {
            let lines = |index: &usize| collection.units.get(*index).map_or(0, |unit| unit.lines);
            lines(right).cmp(&lines(left))
        });
        if let Some(biggest) = inside.first() {
            unit_of_member.insert(name, *biggest);
        }
    }
    for external in &scan.external_imports {
        for name in names_reached_by(&external.spec) {
            if let Some(unit) = unit_of_member.get(name) {
                add(&external.from, Some(*unit));
            }
        }
    }
    edges
}

/// The package names an import of `spec` reaches: the whole spec, and each part of it that ends
/// before a `/` (`@shop/ui/button` reaches `@shop/ui/button`, `@shop/ui` and `@shop`).
fn names_reached_by(spec: &str) -> impl Iterator<Item = &str> {
    spec.match_indices('/')
        .filter_map(|(at, _)| spec.get(..at))
        .chain(std::iter::once(spec))
}

/// The unit a package folder names, looked up from a table built once: the unit of the first
/// product file listed directly in the folder, else the unit at that folder.
struct UnitsByFolder<'a> {
    /// `None` for a folder whose first product file is in no unit.
    of_folder: HashMap<&'a str, Option<usize>>,
    at_path: HashMap<&'a str, usize>,
}

impl<'a> UnitsByFolder<'a> {
    fn of(collection: &'a Collection) -> Self {
        let mut of_folder = HashMap::new();
        for file in collection.product_files_listed() {
            let folder = file.path.rsplit_once('/').map_or(".", |(folder, _)| folder);
            of_folder
                .entry(folder)
                .or_insert_with(|| collection.unit_of_file.get(&file.path).copied());
        }
        let mut at_path = HashMap::new();
        for (index, unit) in collection.units.iter().enumerate() {
            at_path.entry(unit.path.as_str()).or_insert(index);
        }
        Self { of_folder, at_path }
    }

    fn unit_of(&self, directory: &str) -> Option<usize> {
        match self.of_folder.get(directory) {
            Some(unit) => *unit,
            None => self.at_path.get(directory).copied(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::folder_tree::TreeFile;
    use crate::source_class::SourceClass;
    use crate::unit_collection::{SurveyedFile, Unit, UnitScope};

    fn file(path: &str, class: SourceClass) -> SurveyedFile {
        SurveyedFile {
            path: path.to_string(),
            class,
            lines: 1,
            reading: None,
            digest: None,
            stamp: None,
        }
    }

    fn unit(path: &str) -> Unit {
        Unit {
            path: path.to_string(),
            scope: UnitScope::Tree,
            files: vec![TreeFile {
                path: format!("{path}/a.go"),
                lines: 1,
            }],
            lines: 1,
        }
    }

    #[test]
    fn a_folder_names_the_unit_of_its_first_product_file_and_else_the_unit_at_it() {
        let collection = Collection {
            files: vec![
                file("pkg/a/a_test.go", SourceClass::Test),
                file("pkg/a/x.go", SourceClass::Product),
                file("pkg/a/y.go", SourceClass::Product),
                file("pkg/b/x.go", SourceClass::Product),
                file("main.go", SourceClass::Product),
            ],
            units: vec![unit("pkg/a"), unit("pkg/b"), unit("pkg/c"), unit("pkg/c")],
            unit_of_file: HashMap::from([
                ("pkg/a/x.go".to_string(), 0),
                ("pkg/a/y.go".to_string(), 1),
                ("main.go".to_string(), 1),
            ]),
            members: Vec::new(),
            excluded: Vec::new(),
            product_files: 4,
            product_lines: 4,
            truncated: false,
        };
        let units = UnitsByFolder::of(&collection);
        assert_eq!(
            units.unit_of("pkg/a"),
            Some(0),
            "the first product file decides"
        );
        assert_eq!(units.unit_of("pkg/b"), None, "its first file is in no unit");
        assert_eq!(
            units.unit_of("pkg/c"),
            Some(2),
            "no file: the first unit at the folder"
        );
        assert_eq!(units.unit_of("."), Some(1));
        assert_eq!(units.unit_of("pkg/d"), None);
    }

    #[test]
    fn an_import_reaches_its_whole_name_and_each_name_above_a_slash() {
        let reached: Vec<&str> = names_reached_by("@shop/ui/button").collect();
        assert_eq!(reached, ["@shop", "@shop/ui", "@shop/ui/button"]);
        assert_eq!(names_reached_by("lodash").collect::<Vec<_>>(), ["lodash"]);
        assert_eq!(names_reached_by("a/").collect::<Vec<_>>(), ["a", "a/"]);
    }
}
