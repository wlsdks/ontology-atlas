//! Which concept owns a file, and the places a count adds up to.
//!
//! A file's *slice folder* is the first of `src/shared/<segment>/<name>`, `src/<layer>/<name>`
//! (at any depth of a monorepo) and `src-tauri/crates/<name>` that holds it, else the folder it is
//! in. A concept's `path` speaks for the slice folder it is in, but only for itself when it stands
//! straight in a source root, a layer or a shared segment (`src/main.ts`, `src/hooks/use-x.ts`):
//! the files beside it there have nothing in common with it. Among the concepts that reach a file
//! the one naming the file wins, then the one whose own folder holds it most closely, then the
//! deepest slice folder, then the concept id in name order. A file no concept reaches is off the
//! map, in a place of its own slice folder (`docs/specs/2026-12-19-weeds-lens.md`, Definitions).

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

/// Folders a file stands in, and how many of them make its slice folder.
struct Slice<'a> {
    folders: Vec<&'a str>,
    /// `None` where the folder groups files by kind, so no file there speaks for another.
    named: Option<usize>,
}

impl<'a> Slice<'a> {
    fn of(path: &'a str) -> Self {
        let mut folders: Vec<&str> = path.split('/').filter(|part| !part.is_empty()).collect();
        folders.pop();
        let whole = folders.len();
        let source_root = folders.iter().position(|part| *part == "src");
        let named = match (folders.as_slice(), source_root) {
            (["src-tauri", "crates", _, ..], _) => Some(3),
            (["src-tauri", ..], _) | (_, None) => Some(whole),
            (_, Some(root)) => {
                let name_at = if folders.get(root + 1) == Some(&"shared") {
                    root + 4
                } else {
                    root + 3
                };
                (whole >= name_at).then_some(name_at)
            }
        };
        Self { folders, named }
    }
}

/// The slice folder of a repository-relative path, without a trailing `/`.
pub fn slice_folder(path: &str) -> String {
    let slice = Slice::of(path);
    let take = slice.named.unwrap_or(slice.folders.len());
    slice.folders.get(..take).unwrap_or_default().join("/")
}

/// Whether `file` lies inside `folder`; the top of the repository holds only its own files.
fn holds(folder: &str, file: &str) -> bool {
    if folder.is_empty() {
        return !file.contains('/');
    }
    file.strip_prefix(folder)
        .is_some_and(|rest| rest.starts_with('/'))
}

fn depth(folder: &str) -> usize {
    folder.split('/').filter(|part| !part.is_empty()).count()
}

/// One concept's path and how far it speaks.
#[derive(Debug, Clone)]
struct Claim {
    concept_id: String,
    path: String,
    own_folder: String,
    slice_folder: String,
    speaks_for_folder: bool,
}

/// How closely a claim reaches a file, the greater the closer.
type Closeness = (bool, usize, usize);

impl Claim {
    fn new(concept: &ConceptPath) -> Self {
        let slice = Slice::of(&concept.path);
        Self {
            concept_id: concept.concept_id.clone(),
            path: concept.path.clone(),
            own_folder: slice.folders.join("/"),
            slice_folder: slice_folder(&concept.path),
            speaks_for_folder: slice.named.is_some(),
        }
    }

    fn reaches(&self, file: &str) -> Option<Closeness> {
        let names_it = self.path == file;
        let covers_it = self.speaks_for_folder && holds(&self.slice_folder, file);
        (names_it || covers_it).then(|| {
            let own_depth = if holds(&self.own_folder, file) {
                depth(&self.own_folder)
            } else {
                0
            };
            (names_it, own_depth, depth(&self.slice_folder))
        })
    }
}

/// The concepts' claims in concept id order, so the first of the closest owns a file.
#[derive(Debug, Clone, Default)]
pub struct Attribution {
    claims: Vec<Claim>,
}

impl Attribution {
    pub fn new(concepts: &[ConceptPath]) -> Self {
        let mut claims: Vec<Claim> = concepts.iter().map(Claim::new).collect();
        claims.sort_by(|one, other| one.concept_id.cmp(&other.concept_id));
        Self { claims }
    }

    /// The owner of one repository-relative file, in one pass over the claims.
    pub fn owner(&self, file: &str) -> Owner {
        let closest = self
            .claims
            .iter()
            .filter_map(|claim| Some((claim.reaches(file)?, claim)))
            .reduce(|best, next| if next.0 > best.0 { next } else { best });
        match closest {
            Some((_, claim)) => Owner {
                concept_id: Some(claim.concept_id.clone()),
                folder: claim.slice_folder.clone(),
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
            Some(count) => {
                count.count += 1;
                if count.rule != finding.rule {
                    count.rule = None;
                }
            }
            None => counts.push(ShapeCount {
                shape: finding.shape.clone(),
                count: 1,
                rule: finding.rule.clone(),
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
        // A file straight in a shared segment names itself, never its neighbours.
        assert_eq!(
            owned("src/shared/lib/a.ts").as_deref(),
            Some("capabilities/b-shared")
        );
        assert_eq!(owned("src/shared/lib/other/x.ts"), None);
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
    fn in_another_repositorys_layout_a_file_goes_to_the_concept_nearest_it_or_to_none() {
        let editor = "web/src/components/MemoEditor";
        let attribution = Attribution::new(&[
            concept("elements/client", "web/src/connect.ts"),
            concept("capabilities/filter", "web/src/hooks/use-filters.ts"),
            concept("capabilities/tags", "web/src/lib/tag.ts"),
            concept("capabilities/compose", &format!("{editor}/index.tsx")),
            concept("capabilities/autosave", &format!("{editor}/hooks/auto.ts")),
        ]);
        let owned = |file: &str| attribution.owner(file).concept_id;
        for (file, owner) in [
            ("web/src/connect.ts", Some("elements/client")),
            ("web/src/sw/sw.ts", None),
            ("web/src/components/Settings/Playground.tsx", None),
            ("web/src/hooks/use-filters.ts", Some("capabilities/filter")),
            ("web/src/hooks/use-queries.ts", None),
            ("web/src/lib/offline/db.ts", None),
            (
                "web/src/components/MemoEditor/hooks/b.ts",
                Some("capabilities/autosave"),
            ),
        ] {
            assert_eq!(owned(file).as_deref(), owner, "{file}");
        }
        assert_eq!(
            attribution.owner("web/src/lib/offline/db.ts").folder,
            "web/src/lib/offline"
        );
    }

    #[test]
    fn a_shape_names_a_lint_rule_only_when_every_line_turns_that_one_off() {
        let off = |line: u32, rule: Option<&str>| WorkaroundFinding {
            rule: rule.map(str::to_string),
            ..finding("lintOff", "src/views/a/x.ts", line)
        };
        let named = |found: &[WorkaroundFinding]| {
            places(found, &Attribution::default())[0].shapes[0]
                .rule
                .clone()
        };
        assert_eq!(
            named(&[off(1, Some("r")), off(2, Some("r"))]).as_deref(),
            Some("r")
        );
        assert_eq!(named(&[off(1, Some("r")), off(2, None)]), None);
        assert_eq!(
            named(&[off(1, Some("r")), off(2, None), off(3, Some("r"))]),
            None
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
