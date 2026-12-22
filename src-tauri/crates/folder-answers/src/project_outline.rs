//! The folders a project keeps its source in, for the Map before its first concept. File and folder
//! names only: no file is opened, nothing is kept, and a folder is never called a concept.

use std::collections::VecDeque;

use confined_files::VaultRoot;
use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;

use crate::picked_folder::{MAX_NAMES, below, holds_own_work, is_source_file, names_in};

/// As many as a screen can name.
const MAX_FOLDERS: usize = 12;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct ProjectOutline {
    /// Fullest first.
    pub folders: Vec<OutlineFolder>,
    /// The walk saw every name, so the counts are whole; otherwise they say only which is larger.
    pub is_whole: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct OutlineFolder {
    /// Below the project's root.
    pub path: String,
    /// Source files in it and below it, less those of a folder listed on its own.
    pub files: u32,
}

struct Counted {
    path: String,
    /// `None` for the root and for a folder standing in it.
    parent: Option<usize>,
    own: u32,
    all: u32,
}

/// O(names of the project, at most `MAX_NAMES`). A folder holding more than half of the source is
/// opened into the folders below it, so `src` or `packages` does not stand for the whole project.
pub fn read_project_outline(root: &VaultRoot) -> ProjectOutline {
    let (counted, is_whole) = count_folders(root);
    let total: u32 = counted
        .iter()
        .filter(|folder| folder.parent.is_none())
        .map(|folder| folder.all)
        .sum();
    let mut shown: Vec<(usize, u32)> = below_folder(&counted, None);
    while let Some(place) = shown.iter().position(|(_, files)| files * 2 > total) {
        let (folder, files) = shown[place];
        let inside = below_folder(&counted, Some(folder));
        let is_opened_already = files == counted[folder].own;
        if inside.is_empty() || is_opened_already {
            break;
        }
        shown.swap_remove(place);
        shown.extend(inside);
        if counted[folder].own > 0 {
            shown.push((folder, counted[folder].own));
        }
    }
    let mut folders: Vec<OutlineFolder> = shown
        .into_iter()
        .map(|(folder, files)| OutlineFolder {
            path: counted[folder].path.clone(),
            files,
        })
        .collect();
    folders.sort_by(|left, right| {
        right
            .files
            .cmp(&left.files)
            .then_with(|| left.path.cmp(&right.path))
    });
    folders.truncate(MAX_FOLDERS);
    ProjectOutline { folders, is_whole }
}

/// The folders standing in `parent` with source anywhere in them.
fn below_folder(counted: &[Counted], parent: Option<usize>) -> Vec<(usize, u32)> {
    counted
        .iter()
        .enumerate()
        .filter(|(_, folder)| folder.parent == parent && folder.all > 0)
        .map(|(place, folder)| (place, folder.all))
        .collect()
}

/// Every folder of the project's own work, nearest the top first, and whether no name was left out.
fn count_folders(root: &VaultRoot) -> (Vec<Counted>, bool) {
    let mut counted: Vec<Counted> = Vec::new();
    let mut pending: VecDeque<Option<usize>> = VecDeque::from([None]);
    let mut names_left = MAX_NAMES;
    let mut is_whole = true;
    while let Some(place) = pending.pop_front() {
        let path = place.map_or_else(String::new, |place| counted[place].path.clone());
        let names = names_in(root, &path);
        if names.len() > names_left {
            is_whole = false;
        }
        for entry in names.into_iter().take(names_left) {
            names_left -= 1;
            if !entry.is_folder {
                if let Some(place) = place {
                    counted[place].own += u32::from(is_source_file(&entry.name));
                }
            } else if holds_own_work(&path, &entry.name) {
                pending.push_back(Some(counted.len()));
                counted.push(Counted {
                    path: below(&path, &entry.name),
                    parent: place,
                    own: 0,
                    all: 0,
                });
            }
        }
    }
    // A folder is counted after the one it stands in, so from the end each is whole when added.
    for place in (0..counted.len()).rev() {
        counted[place].all += counted[place].own;
        if let Some(parent) = counted[place].parent {
            counted[parent].all += counted[place].all;
        }
    }
    (counted, is_whole)
}

#[cfg(test)]
mod tests {
    use super::*;
    use open_folder::{SentFile, SentFolder};

    fn outline(files: &[&str]) -> Vec<(String, u32)> {
        let files: Vec<SentFile> = files
            .iter()
            .map(|path| SentFile {
                relative_path: (*path).to_string(),
                mtime_ms: 1,
                bytes: Some(String::new()),
            })
            .collect();
        let outline = read_project_outline(SentFolder::new(&files).expect("files").root());
        assert!(outline.is_whole);
        outline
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
    fn at_most_twelve_are_named() {
        let files: Vec<String> = (10..40)
            .map(|number| format!("part{number}/a.rs"))
            .collect();
        let files: Vec<&str> = files.iter().map(String::as_str).collect();
        assert_eq!(outline(&files).len(), MAX_FOLDERS);
    }
}
