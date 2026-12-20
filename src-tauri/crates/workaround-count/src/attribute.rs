//! Which concept owns a file, and the places a count adds up to.
//!
//! A file's *slice folder* is the first of `src/shared/<segment>/<name>`, `src/<layer>/<name>` and
//! `src-tauri/crates/<name>` that holds it, else the folder it is in. A concept covers the files
//! inside the slice folder of its `path`, or of the `path` of an element it contains; among the
//! concepts that cover a file the deepest folder wins, then the concept id in name order. A file no
//! concept covers is off the map, in a place of its own slice folder
//! (`docs/specs/2026-12-19-weeds-lens.md`, Definitions).
//!
//! A slice folder found by the fallback ends at the top of the repository only for a file there:
//! the top would otherwise cover every file, so a concept whose `path` lies at the top covers the
//! files at the top alone.

use std::cmp::Reverse;
use std::collections::{BTreeMap, HashMap};

use crate::{FileCount, PlaceId, ShapeCount, WorkaroundFinding, WorkaroundPlace, shapes};

/// A concept on the map and one path it, or an element it contains, names.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConceptPath {
    pub concept_id: String,
    /// Repository-relative, `/`-separated.
    pub path: String,
}

/// The place a file's workarounds count toward.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Owner {
    /// Null when no concept covers the folder.
    pub concept_id: Option<String>,
    /// The repository-relative folder the place stands for: the covering concept's slice folder,
    /// or the file's own when no concept covers it. Empty for the top of the repository.
    pub folder: String,
}

impl Owner {
    /// `concept:<id>`, or `folder:<folder>` off the map.
    pub fn place_id(&self) -> PlaceId {
        match &self.concept_id {
            Some(concept_id) => format!("concept:{concept_id}"),
            None => format!("folder:{}", self.folder),
        }
    }
}

/// The slice folder of a repository-relative path, without a trailing `/`.
pub fn slice_folder(path: &str) -> String {
    let parts: Vec<&str> = path.split('/').filter(|part| !part.is_empty()).collect();
    // The parts before the file name: a pattern names folders only.
    let folders = parts.len().saturating_sub(1);
    let take = match parts.as_slice() {
        ["src", "shared", ..] if folders >= 4 => 4,
        ["src", ..] if folders >= 3 => 3,
        ["src-tauri", "crates", ..] if folders >= 3 => 3,
        _ => folders,
    };
    parts.get(..take).unwrap_or_default().join("/")
}

/// Whether `file` lies inside `folder`; the top of the repository holds only its own files.
fn holds(folder: &str, file: &str) -> bool {
    if folder.is_empty() {
        return !file.contains('/');
    }
    file.strip_prefix(folder)
        .is_some_and(|rest| rest.starts_with('/'))
}

/// The concepts' slice folders, deepest first and then by concept id, so the first that holds a
/// file owns it.
#[derive(Debug, Clone, Default)]
pub struct Attribution {
    folders: Vec<(String, String)>,
}

impl Attribution {
    pub fn new(concepts: &[ConceptPath]) -> Self {
        let mut folders: Vec<(String, String)> = concepts
            .iter()
            .map(|concept| (slice_folder(&concept.path), concept.concept_id.clone()))
            .collect();
        folders.sort_by(|(one_folder, one_id), (other_folder, other_id)| {
            let depth = |folder: &str| {
                if folder.is_empty() {
                    0
                } else {
                    folder.split('/').count()
                }
            };
            depth(other_folder)
                .cmp(&depth(one_folder))
                .then_with(|| one_id.cmp(other_id))
        });
        folders.dedup();
        Self { folders }
    }

    /// The owner of one repository-relative file.
    pub fn owner(&self, file: &str) -> Owner {
        match self.folders.iter().find(|(folder, _)| holds(folder, file)) {
            Some((folder, concept_id)) => Owner {
                concept_id: Some(concept_id.clone()),
                folder: folder.clone(),
            },
            None => Owner {
                concept_id: None,
                folder: slice_folder(file),
            },
        }
    }
}

/// The owner of one repository-relative file among the concepts' paths.
pub fn owner(file: &str, concepts: &[ConceptPath]) -> Owner {
    Attribution::new(concepts).owner(file)
}

/// How many workarounds each place holds, for the places that hold one. `files` pairs each
/// repository-relative file with its count.
pub fn count_by_place<'a>(
    files: impl IntoIterator<Item = (&'a str, u32)>,
    attribution: &Attribution,
) -> BTreeMap<PlaceId, u32> {
    let mut by_place = BTreeMap::new();
    for (file, count) in files {
        if count > 0 {
            *by_place
                .entry(attribution.owner(file).place_id())
                .or_insert(0) += count;
        }
    }
    by_place
}

/// The places the findings fall in, each with its shapes and files, unranked and in place id order;
/// [`crate::rank::rank`] orders them. A place's folder is the folder its owners' folders share: a
/// concept that covers files in two slices through its elements stands for the folder above both.
pub fn places(findings: &[WorkaroundFinding], attribution: &Attribution) -> Vec<WorkaroundPlace> {
    let mut owners: HashMap<&str, Owner> = HashMap::new();
    let mut grouped: BTreeMap<PlaceId, (Owner, Vec<&WorkaroundFinding>)> = BTreeMap::new();
    for finding in findings {
        let owner = owners
            .entry(finding.file.as_str())
            .or_insert_with(|| attribution.owner(&finding.file))
            .clone();
        let group = grouped
            .entry(owner.place_id())
            .or_insert_with(|| (owner.clone(), Vec::new()));
        group.0.folder = shared_folder(&group.0.folder, &owner.folder);
        group.1.push(finding);
    }
    grouped
        .into_iter()
        .map(|(id, (owner, mut found))| {
            found.sort_by(|one, other| (&one.file, one.line).cmp(&(&other.file, other.line)));
            WorkaroundPlace {
                id,
                concept_id: owner.concept_id,
                folder: owner.folder,
                count: u32::try_from(found.len()).unwrap_or(u32::MAX),
                count_eight_weeks_ago: None,
                rank: None,
                shapes: shape_counts(&found),
                files: file_counts(&found),
            }
        })
        .collect()
}

/// The deepest folder that holds both, by whole parts.
fn shared_folder(one: &str, other: &str) -> String {
    one.split('/')
        .zip(other.split('/'))
        .take_while(|(one, other)| one == other)
        .map(|(part, _)| part)
        .collect::<Vec<_>>()
        .join("/")
}

/// Each shape's count with its first finding, most first, then in `shapes.json` order.
fn shape_counts(found: &[&WorkaroundFinding]) -> Vec<ShapeCount> {
    let mut counts: Vec<ShapeCount> = Vec::new();
    for finding in found {
        match counts.iter_mut().find(|count| count.shape == finding.shape) {
            Some(count) => count.count += 1,
            None => counts.push(ShapeCount {
                shape: finding.shape.clone(),
                count: 1,
                example: (*finding).clone(),
                fix_branch: String::new(),
            }),
        }
    }
    let order = |shape: &str| {
        shapes()
            .iter()
            .position(|row| row.id == shape)
            .unwrap_or(usize::MAX)
    };
    counts.sort_by(|one, other| {
        other
            .count
            .cmp(&one.count)
            .then_with(|| order(&one.shape).cmp(&order(&other.shape)))
            .then_with(|| one.shape.cmp(&other.shape))
    });
    counts
}

/// Each file's count, most first, then by name.
fn file_counts(found: &[&WorkaroundFinding]) -> Vec<FileCount> {
    let mut counts: BTreeMap<&str, u32> = BTreeMap::new();
    for finding in found {
        *counts.entry(finding.file.as_str()).or_insert(0) += 1;
    }
    let mut files: Vec<FileCount> = counts
        .into_iter()
        .map(|(file, count)| FileCount {
            file: file.to_string(),
            count,
        })
        .collect();
    files.sort_by_key(|file| Reverse(file.count));
    files
}

#[cfg(test)]
mod tests {
    use super::*;

    fn concept(concept_id: &str, path: &str) -> ConceptPath {
        ConceptPath {
            concept_id: concept_id.to_string(),
            path: path.to_string(),
        }
    }

    fn finding(shape: &str, file: &str, line: u32) -> WorkaroundFinding {
        WorkaroundFinding {
            shape: shape.to_string(),
            file: file.to_string(),
            line,
            text: format!("line {line}"),
            rule: None,
        }
    }

    #[test]
    fn a_slice_folder_is_the_deepest_pattern_that_holds_the_file_else_its_folder() {
        for (path, folder) in [
            ("src/views/library/ui/LibraryPage.tsx", "src/views/library"),
            ("src/views/library/index.ts", "src/views/library"),
            (
                "src/shared/lib/scheduling/next-frame.ts",
                "src/shared/lib/scheduling",
            ),
            ("src/shared/lib/x.ts", "src/shared/lib"),
            ("src/app/main.tsx", "src/app"),
            ("src/main.tsx", "src"),
            (
                "src-tauri/crates/hardened-git/src/lib.rs",
                "src-tauri/crates/hardened-git",
            ),
            (
                "src-tauri/src/workarounds/count.rs",
                "src-tauri/src/workarounds",
            ),
            ("scripts/ci/rust-test.mjs", "scripts/ci"),
            ("vite.config.ts", ""),
        ] {
            assert_eq!(slice_folder(path), folder, "{path}");
        }
    }

    #[test]
    fn a_concept_owns_its_slice_folder_and_the_deepest_one_wins_then_name_order() {
        let concepts = [
            concept(
                "capabilities/library-workspace",
                "src/views/library/ui/LibraryPage.tsx",
            ),
            concept(
                "capabilities/library-workspace",
                "src/features/library/lib/ask.ts",
            ),
            concept(
                "capabilities/scheduling",
                "src/shared/lib/scheduling/next-frame.ts",
            ),
            concept("capabilities/b-shared", "src/shared/lib/a.ts"),
            concept("capabilities/a-shared", "src/shared/lib/b.ts"),
            concept("capabilities/agent-setup", "src-tauri/src/agent_setup.rs"),
            concept("capabilities/top", "vite.config.ts"),
        ];
        let attribution = Attribution::new(&concepts);
        let owned = |file: &str| attribution.owner(file).concept_id;
        assert_eq!(
            owned("src/views/library/lib/rounds/use-rounds.ts").as_deref(),
            Some("capabilities/library-workspace")
        );
        assert_eq!(
            owned("src/features/library/ui/A.tsx").as_deref(),
            Some("capabilities/library-workspace")
        );
        assert_eq!(
            owned("src/shared/lib/scheduling/after-paint.ts").as_deref(),
            Some("capabilities/scheduling")
        );
        // Two concepts at one depth: the first by name.
        assert_eq!(
            owned("src/shared/lib/other/x.ts").as_deref(),
            Some("capabilities/a-shared")
        );
        assert_eq!(
            owned("src-tauri/src/agent_setup/probe.rs").as_deref(),
            Some("capabilities/agent-setup")
        );
        assert_eq!(
            owned("eslint.config.mjs").as_deref(),
            Some("capabilities/top")
        );
        // A folder that merely starts with a concept's folder name is not inside it.
        assert_eq!(owned("src/views/library-old/a.ts"), None);
        let off = attribution.owner("src/views/change-briefing/ui/CommitInventory.tsx");
        assert_eq!(off.concept_id, None);
        assert_eq!(off.folder, "src/views/change-briefing");
        assert_eq!(off.place_id(), "folder:src/views/change-briefing");
        // The top holds its own files only.
        assert_eq!(owned("scripts/a.mjs"), None);
        assert_eq!(
            owner("src/views/library/a.ts", &concepts).folder,
            "src/views/library"
        );
    }

    #[test]
    fn places_add_up_each_owners_findings_with_shapes_and_files_most_first() {
        let attribution = Attribution::new(&[
            concept(
                "capabilities/library-workspace",
                "src/views/library/ui/LibraryPage.tsx",
            ),
            concept(
                "capabilities/library-workspace",
                "src/features/library/lib/ask.ts",
            ),
        ]);
        let findings = [
            finding("stateLater", "src/views/library/b.ts", 4),
            finding("focusLater", "src/views/library/a.ts", 9),
            finding("focusLater", "src/views/library/a.ts", 2),
            finding("lintOff", "src/views/change-briefing/ui/A.tsx", 1),
        ];
        let counted = places(&findings, &attribution);
        let ids: Vec<&str> = counted.iter().map(|place| place.id.as_str()).collect();
        assert_eq!(
            ids,
            [
                "concept:capabilities/library-workspace",
                "folder:src/views/change-briefing"
            ]
        );
        let library = &counted[0];
        assert_eq!(library.count, 3);
        assert_eq!(library.folder, "src/views/library");
        assert_eq!(library.shapes[0].shape, "focusLater");
        assert_eq!(library.shapes[0].count, 2);
        // The example is the first line of the shape, in file and line order.
        assert_eq!(library.shapes[0].example.line, 2);
        assert_eq!(library.files[0].file, "src/views/library/a.ts");
        assert_eq!(library.files[0].count, 2);
        assert_eq!(counted[1].concept_id, None);
        let both = places(
            &[
                finding("lintOff", "src/views/library/a.ts", 1),
                finding("lintOff", "src/features/library/b.ts", 1),
            ],
            &attribution,
        );
        assert_eq!(both[0].folder, "src");
        let by_place = count_by_place(
            [
                ("src/views/library/a.ts", 2),
                ("src/views/library/b.ts", 1),
                ("src/z.ts", 0),
            ],
            &attribution,
        );
        assert_eq!(by_place.len(), 1);
        assert_eq!(by_place["concept:capabilities/library-workspace"], 3);
    }
}
