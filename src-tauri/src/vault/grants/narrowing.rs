//! What taking a folder off the app's list changes in the recorded roots. A person picks a project and
//! the app opens and lists the map inside it, so the root to take out is often above the folder.

use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path, PathBuf};

use ::confined_files::{is_within, real_path};

use super::comparable;

/// Links followed for one path, so a ring of them ends.
const LINKS_FOLLOWED: usize = 40;

/// A folder on the app's list, at its real place.
#[derive(Debug, Clone)]
pub(crate) struct ListedFolder {
    pub(crate) place: PathBuf,
    pub(crate) code: MapCode,
    pub(crate) by: ListedBy,
}

/// What stands for a folder on the list.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ListedBy {
    Row,
    /// A row whose projects were chosen: only their choice grants them, and the folder is granted
    /// nothing, so a removal records neither.
    RowOfChoices,
    /// The choice in a picked folder, without a row of its own.
    Choice,
}

/// The code folders a map reads.
#[derive(Debug, Clone)]
pub(crate) enum MapCode {
    Known(Vec<PathBuf>),
    /// Its connections cannot be read now; `likely` is the project it was made in.
    Unknown {
        likely: Vec<PathBuf>,
    },
}

impl MapCode {
    pub(crate) fn likely(&self) -> &[PathBuf] {
        match self {
            Self::Known(code) | Self::Unknown { likely: code } => code,
        }
    }

    fn reads_in(&self, root: &Path) -> bool {
        self.likely().iter().any(|code| is_within(root, code))
    }

    fn may_read_in(&self, root: &Path) -> bool {
        matches!(self, Self::Unknown { .. }) || self.reads_in(root)
    }
}

/// Folders taken off the list, and those that stay on it. What a removal is told to take and what it
/// takes are both answered here.
#[derive(Debug, Clone, Copy)]
pub(crate) struct TakenOff<'a> {
    pub(crate) removed: &'a [ListedFolder],
    pub(crate) staying: &'a [ListedFolder],
}

#[derive(Debug, Default)]
pub(crate) struct Narrowing {
    pub(super) taken: Vec<PathBuf>,
    /// The folders still listed that only a root of `taken` granted. Each is inside one, so nothing
    /// the page names widens a grant.
    pub(super) added: Vec<PathBuf>,
}

impl Narrowing {
    pub(super) fn apply(&self, roots: &mut HashSet<PathBuf>) {
        roots.retain(|root| !self.taken.contains(root));
        roots.extend(self.added.iter().cloned());
    }

    /// What puts back what this changed.
    pub(super) fn reversed(&self) -> Self {
        Self {
            taken: self.added.clone(),
            added: self.taken.clone(),
        }
    }
}

/// Whether a root of `roots` grants `path`.
pub(super) fn covers<'a>(roots: impl IntoIterator<Item = &'a Path>, path: &Path) -> bool {
    roots.into_iter().any(|root| is_within(root, path))
}

impl TakenOff<'_> {
    /// Takes every root out of `roots` that is above a removed folder or at it, or that only its map
    /// read code from; but none the person still lists.
    pub(super) fn vaults<'a>(&self, roots: impl IntoIterator<Item = &'a Path>) -> Narrowing {
        let (taken, left): (Vec<&Path>, Vec<&Path>) = roots.into_iter().partition(|root| {
            !self.is_listed_still(root)
                && (self.holds_a_removed(root) || self.is_code_of_a_row_let_go(root))
        });
        let added = self
            .staying
            .iter()
            .filter(|folder| folder.by == ListedBy::Row)
            .map(|folder| comparable(&folder.place))
            .filter(|place| {
                covers(taken.iter().copied(), place) && !covers(left.iter().copied(), place)
            })
            .map(Path::to_path_buf)
            .collect();
        Narrowing {
            taken: taken.into_iter().map(Path::to_path_buf).collect(),
            added,
        }
    }

    /// Takes every picked code folder out of `roots` that a removed map read and no other does. A map
    /// that stays and cannot say what it reads keeps them all.
    pub(super) fn sources<'a>(&self, roots: impl IntoIterator<Item = &'a Path>) -> Narrowing {
        Narrowing {
            taken: roots
                .into_iter()
                .filter(|root| !self.is_listed_still(root) && self.is_code_let_go(root))
                .map(Path::to_path_buf)
                .collect(),
            added: Vec::new(),
        }
    }

    pub(super) fn holds_a_removed(&self, root: &Path) -> bool {
        self.leaving().any(|folder| match folder.by {
            ListedBy::Row => is_within(root, &folder.place),
            // No root above it granted it.
            ListedBy::RowOfChoices => comparable(root) == comparable(&folder.place),
            // One at it is of a pick of its own, which a map in it may still stand for.
            ListedBy::Choice => {
                comparable(root) == comparable(&folder.place) && !self.has_a_row_in(root)
            }
        })
    }

    fn has_a_row_in(&self, root: &Path) -> bool {
        (self.staying.iter())
            .any(|folder| folder.by == ListedBy::Row && is_within(root, &folder.place))
    }

    fn is_code_of_a_row_let_go(&self, root: &Path) -> bool {
        self.leaving().any(|folder| folder.by == ListedBy::Row) && self.is_code_let_go(root)
    }

    fn is_code_let_go(&self, root: &Path) -> bool {
        self.leaving().any(|folder| folder.code.reads_in(root))
            && !self
                .staying
                .iter()
                .any(|folder| folder.code.may_read_in(root))
    }

    fn is_listed_still(&self, root: &Path) -> bool {
        self.staying.iter().any(|folder| {
            folder.by != ListedBy::Choice && comparable(&folder.place) == comparable(root)
        })
    }

    /// The removed folders, but one that another row lists by another name.
    fn leaving(&self) -> impl Iterator<Item = &ListedFolder> {
        self.removed
            .iter()
            .filter(|folder| !self.is_listed_still(&folder.place))
    }
}

/// `path` as the disk tells it now: its real place, or, for one that is not there, every link still
/// on it followed. A folder picked through a link is recorded at its real place, and the link stays
/// when the drive it names is detached.
pub(crate) fn place_of(path: &Path) -> PathBuf {
    real_path(path).unwrap_or_else(|_| {
        let mut left = LINKS_FOLLOWED;
        comparable(&followed(PathBuf::new(), path, &mut left)).to_path_buf()
    })
}

fn followed(mut place: PathBuf, path: &Path, left: &mut usize) -> PathBuf {
    for part in path.components() {
        match part {
            Component::CurDir => {}
            Component::ParentDir => {
                place.pop();
            }
            Component::Prefix(_) | Component::RootDir | Component::Normal(_) => {
                place.push(part);
                if *left > 0
                    && let Ok(target) = fs::read_link(&place)
                {
                    *left -= 1;
                    place.pop();
                    place = followed(place, &target, left);
                }
            }
        }
    }
    place
}

/// Whether the list a newer Atlas wrote at `store` grants `path`, as far as this build can tell: any
/// text in it that is a path counts as a root. A list without one cannot be judged, and answers yes.
pub(super) fn newer_list_may_grant(store: &Path, path: &Path) -> bool {
    let Some(list) = fs::read(store)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
    else {
        return true;
    };
    let mut roots = Vec::new();
    collect_paths(&list, &mut roots);
    roots.is_empty() || covers(roots, path)
}

fn collect_paths<'a>(value: &'a serde_json::Value, found: &mut Vec<&'a Path>) {
    match value {
        serde_json::Value::String(text) => found.extend(a_path(text)),
        serde_json::Value::Array(items) => {
            for item in items {
                collect_paths(item, found);
            }
        }
        serde_json::Value::Object(fields) => {
            for (name, item) in fields {
                found.extend(a_path(name));
                collect_paths(item, found);
            }
        }
        _ => {}
    }
}

fn a_path(text: &str) -> Option<&Path> {
    Some(Path::new(text)).filter(|path| path.has_root())
}
