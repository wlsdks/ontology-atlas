//! The folders a project keeps its source or its documents in, for the Map before its first concept.
//! File and folder names only: no file is opened, nothing is kept, and a folder is never called a
//! concept.

use std::{cmp::Reverse, collections::VecDeque};

use confined_files::VaultRoot;
use serde::{Deserialize, Serialize};
#[cfg(feature = "typescript")]
use ts_rs::TS;

use crate::picked_folder::{
    MAX_NAMES, below, holds_own_work, is_borrowed, is_note_file, is_source_file, names_in,
};

/// As many as a screen can name.
const MAX_FOLDERS: usize = 12;
/// Fewer than this and the picture says little of the project.
const FEW_FOLDERS: usize = 6;

/// Which files make a folder worth naming.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "kebab-case")]
pub enum OutlineOf {
    Source,
    Notes,
}

impl OutlineOf {
    fn counts(self, name: &str) -> bool {
        match self {
            Self::Source => is_source_file(name),
            Self::Notes => is_note_file(name),
        }
    }

    fn enters(self, folder: &str, name: &str) -> bool {
        match self {
            Self::Source => holds_own_work(folder, name),
            Self::Notes => !is_borrowed(name),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct ProjectOutline {
    /// Fullest first.
    pub folders: Vec<OutlineFolder>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct OutlineFolder {
    /// Below the project's root.
    pub path: String,
    /// Files in it and below it, less those of a folder listed on its own. A walk that stops at
    /// `MAX_NAMES` makes it only a size beside the others, so no screen writes it as a number.
    pub files: u32,
}

struct Counted {
    path: String,
    /// `None` for the root and for a folder standing in it.
    parent: Option<usize>,
    own: u32,
    all: u32,
}

/// A folder the outline names: itself, its place in the count, and the files it is named for.
struct Shown<'a> {
    place: usize,
    folder: &'a Counted,
    files: u32,
}

/// O(names of the project, at most `MAX_NAMES`). A folder holding more than half of the files is
/// opened into the folders below it, so `src` or `packages` does not stand for the whole project;
/// while few are named, the fullest that divides is opened too, since `apps` and `packages` alone
/// say little of what is in them.
pub fn read_project_outline(root: &VaultRoot, of: OutlineOf) -> ProjectOutline {
    let counted = count_folders(root, of);
    let total: u32 = counted
        .iter()
        .filter(|folder| folder.parent.is_none())
        .map(|folder| folder.all)
        .sum();
    let mut shown = below_folder(&counted, None);
    while let Some((place, inside)) = next_opened(&counted, &shown, total) {
        let opened = shown.swap_remove(place);
        shown.extend(inside);
        if opened.folder.own > 0 {
            shown.push(Shown {
                files: opened.folder.own,
                ..opened
            });
        }
    }
    let mut folders: Vec<OutlineFolder> = shown
        .into_iter()
        .map(|shown| OutlineFolder {
            path: shown.folder.path.clone(),
            files: shown.files,
        })
        .collect();
    folders.sort_by(|left, right| {
        right
            .files
            .cmp(&left.files)
            .then_with(|| left.path.cmp(&right.path))
    });
    folders.truncate(MAX_FOLDERS);
    ProjectOutline { folders }
}

/// The place in `shown` of the folder to open next, with what stands in it.
fn next_opened<'a>(
    counted: &'a [Counted],
    shown: &[Shown<'a>],
    total: u32,
) -> Option<(usize, Vec<Shown<'a>>)> {
    shown
        .iter()
        .enumerate()
        // One listed for the files right in it has been opened already.
        .filter(|(_, one)| one.files != one.folder.own)
        .map(|(place, one)| (place, one.files, below_folder(counted, Some(one.place))))
        .filter(|(_, files, inside)| {
            files * 2 > total
                || (shown.len() < FEW_FOLDERS
                    && inside.len() > 1
                    && shown.len() + inside.len() <= MAX_FOLDERS)
        })
        .max_by_key(|(place, files, _)| (*files, Reverse(*place)))
        .map(|(place, _, inside)| (place, inside))
}

/// The folders standing in `parent` with a counted file anywhere in them.
fn below_folder(counted: &[Counted], parent: Option<usize>) -> Vec<Shown<'_>> {
    counted
        .iter()
        .enumerate()
        .filter(|(_, folder)| folder.parent == parent && folder.all > 0)
        .map(|(place, folder)| Shown {
            place,
            folder,
            files: folder.all,
        })
        .collect()
}

/// Every folder of the project's own work, nearest the top first.
fn count_folders(root: &VaultRoot, of: OutlineOf) -> Vec<Counted> {
    let mut counted: Vec<Counted> = Vec::new();
    let mut pending: VecDeque<Option<usize>> = VecDeque::from([None]);
    let mut names_left = MAX_NAMES;
    while names_left > 0 {
        let Some(place) = pending.pop_front() else {
            break;
        };
        let path = place
            .and_then(|place| counted.get(place))
            .map_or_else(String::new, |folder| folder.path.clone());
        let mut own = 0;
        for entry in names_in(root, &path).into_iter().take(names_left) {
            names_left -= 1;
            if !entry.is_folder {
                own += u32::from(of.counts(&entry.name));
            } else if of.enters(&path, &entry.name) {
                pending.push_back(Some(counted.len()));
                counted.push(Counted {
                    path: below(&path, &entry.name),
                    parent: place,
                    own: 0,
                    all: 0,
                });
            }
        }
        if let Some(folder) = place.and_then(|place| counted.get_mut(place)) {
            folder.own = own;
            folder.all = own;
        }
    }
    // A folder is counted after the one it stands in, so from the end each is whole when added.
    for place in (0..counted.len()).rev() {
        let Some((all, Some(parent))) =
            counted.get(place).map(|folder| (folder.all, folder.parent))
        else {
            continue;
        };
        if let Some(parent) = counted.get_mut(parent) {
            parent.all += all;
        }
    }
    counted
}

#[cfg(test)]
mod tests {
    use super::*;
    use open_folder::{SentFile, SentFolder};

    fn outline(files: &[&str]) -> Vec<(String, u32)> {
        outline_of(OutlineOf::Source, files)
    }

    fn outline_of(of: OutlineOf, files: &[&str]) -> Vec<(String, u32)> {
        let files: Vec<SentFile> = files
            .iter()
            .map(|path| SentFile {
                relative_path: (*path).to_string(),
                mtime_ms: 1,
                bytes: Some(String::new()),
            })
            .collect();
        read_project_outline(SentFolder::new(&files).expect("files").root(), of)
            .folders
            .into_iter()
            .map(|folder| (folder.path, folder.files))
            .collect()
    }

    fn row(path: &str, files: u32) -> (String, u32) {
        (path.to_string(), files)
    }

    #[test]
    fn folders_with_source_stand_fullest_first() {
        assert_eq!(
            outline(&[
                "api/a.go",
                "api/b.go",
                "web/a.ts",
                "web/b.ts",
                "tools/run.sh",
                "design/logo.svg",
                "main.go"
            ]),
            [row("api", 2), row("web", 2), row("tools", 1)]
        );
        assert_eq!(outline(&["main.go", "README.md"]), []);
        assert_eq!(outline(&[]), []);
    }

    #[test]
    fn a_folder_with_most_of_the_source_is_opened() {
        assert_eq!(
            outline(&[
                "src/orders/a.ts",
                "src/orders/b.ts",
                "src/stock/a.ts",
                "src/stock/b.ts",
                "src/index.ts",
                "test/a.ts"
            ]),
            [
                row("src/orders", 2),
                row("src/stock", 2),
                row("src", 1),
                row("test", 1)
            ]
        );
        // Opened again while one still holds most, and never without end.
        assert_eq!(
            outline(&["packages/web/src/a.ts", "packages/web/src/b.ts"]),
            [row("packages/web/src", 2)]
        );
        assert_eq!(
            outline(&["src/a.ts", "src/b.ts", "src/c.ts", "src/lib/a.ts"]),
            [row("src", 3), row("src/lib", 1)]
        );
    }

    #[test]
    fn a_folder_that_divides_is_opened_while_few_are_named() {
        assert_eq!(
            outline(&[
                "apps/admin/a.ts",
                "apps/web/a.ts",
                "apps/web/b.ts",
                "packages/core/a.ts",
                "packages/ui/a.ts",
                "packages/ui/b.ts",
                "tools/run.ts"
            ]),
            [
                row("apps/web", 2),
                row("packages/ui", 2),
                row("apps/admin", 1),
                row("packages/core", 1),
                row("tools", 1)
            ]
        );
    }

    #[test]
    fn only_the_projects_own_work_counts() {
        assert_eq!(
            outline(&[
                "src/a.ts",
                "node_modules/x/a.js",
                "vendor/b.js",
                "docs/conf.py",
                ".cache/a.js",
                "atlas/domains/pay.md"
            ]),
            [row("src", 1)]
        );
    }

    #[test]
    fn a_notes_folder_is_told_by_its_notes() {
        assert_eq!(
            outline_of(
                OutlineOf::Notes,
                &[
                    "docs/plan.md",
                    "meetings/one.md",
                    "meetings/two.md",
                    "meetings/export.ts",
                    "node_modules/x/README.md",
                    "inbox.md"
                ]
            ),
            [row("meetings", 2), row("docs", 1)]
        );
    }

    #[test]
    fn at_most_twelve_are_named() {
        let files: Vec<String> = (10..40)
            .map(|number| format!("part{number}/a.rs"))
            .collect();
        let files: Vec<&str> = files.iter().map(String::as_str).collect();
        assert_eq!(outline(&files).len(), MAX_FOLDERS);
    }
}
