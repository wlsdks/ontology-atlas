//! What taking folders off the app's list takes with it, told before the press by the code that takes
//! it (`grants::TakenOff`).

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use atlas_contract::{Budget, Count, Late, wire};

use super::grants::removal::{NotRecorded, Repositories, recorded};
use super::grants::{ListedFolder, TakenOff, is_vault_granted, place_of};
use super::opened_project::is_code_itself;
use super::scope::may_look_at;

/// What one press would take besides the folders it names.
#[derive(Default)]
#[wire(output)]
pub(crate) struct Taken {
    /// The rows that stay and whose map can no longer read its code, each as it was asked.
    maps: Vec<String>,
    /// The code folders Atlas gives up its permission for.
    code_folders: Vec<String>,
}

/// What each press asked about would take.
#[wire(output)]
pub(crate) struct RemovalsTold {
    /// In the order they were asked.
    removals: Vec<Taken>,
    /// Recorded permissions that would be left with every row gone.
    unlisted: Count,
}

pub(super) enum NotTold {
    Starting,
    Unreadable,
    Late,
}

impl From<Late> for NotTold {
    fn from(_: Late) -> Self {
        Self::Late
    }
}

/// The folder a row names, with the code its map reads.
pub(super) fn listed_folder(path: &Path) -> ListedFolder {
    let place = at_its_place(path);
    let code = code_of(&place);
    ListedFolder { place, code }
}

fn at_its_place(path: &Path) -> PathBuf {
    if may_look_at(path) {
        place_of(path)
    } else {
        path.to_path_buf()
    }
}

/// The code folders the map at `place` is connected to; for a map connected to none, or one that
/// cannot be read now, the project it was made in.
fn code_of(place: &Path) -> Vec<PathBuf> {
    if is_vault_granted(place) {
        let bound = ::project_source::read_project_source_bindings(place, |_| false).bindings;
        if !bound.is_empty() {
            return bound
                .iter()
                .map(|binding| at_its_place(Path::new(&binding.root_path)))
                .collect();
        }
    }
    project_around(place)
        .filter(|_| !is_code_itself(place))
        .map(Path::to_path_buf)
        .into_iter()
        .collect()
}

/// The project of a map kept where Atlas or a person puts one: `atlas`, or `docs/ontology`.
fn project_around(place: &Path) -> Option<&Path> {
    let project = if place.ends_with("docs/ontology") {
        place.parent()?.parent()?
    } else if place.ends_with("atlas") {
        place.parent()?
    } else {
        return None;
    };
    // A filesystem root is nobody's project.
    project.parent().map(|_| project)
}

/// Tells what each of `removals` would take off `listed`, the whole list as the page holds it.
pub(super) fn tell(
    listed: &[String],
    removals: &[&[String]],
    budget: &Budget,
) -> Result<RemovalsTold, NotTold> {
    let before = match recorded() {
        Ok(before) => before,
        // This build takes nothing off a newer Atlas's list; the press says so.
        Err(NotRecorded::Newer) => {
            return Ok(RemovalsTold {
                removals: removals.iter().map(|_| Taken::default()).collect(),
                unlisted: Count::of(0),
            });
        }
        Err(NotRecorded::Starting) => return Err(NotTold::Starting),
        Err(NotRecorded::Unreadable(error)) => {
            log::debug!("what a removal takes was not told: {error}");
            return Err(NotTold::Unreadable);
        }
    };
    let mut folders: HashMap<&String, ListedFolder> = HashMap::new();
    for path in listed.iter().chain(removals.iter().copied().flatten()) {
        budget.left()?;
        folders
            .entry(path)
            .or_insert_with(|| listed_folder(Path::new(path)));
    }
    let folders_of = |paths: &[&String]| -> Vec<ListedFolder> {
        paths
            .iter()
            .filter_map(|path| folders.get(path).cloned())
            .collect()
    };
    let mut repositories = Repositories::default();
    let mut told = Vec::with_capacity(removals.len());
    for removal in removals {
        budget.left()?;
        let staying: Vec<&String> = listed.iter().filter(|row| !removal.contains(row)).collect();
        let staying_folders = folders_of(&staying);
        let removed = folders_of(&removal.iter().collect::<Vec<_>>());
        let off = TakenOff {
            removed: &removed,
            staying: &staying_folders,
        };
        let after = before.after(&off);
        let mut is_lost = |code: &Path| {
            !after.lets_read(code, &mut repositories) && before.lets_read(code, &mut repositories)
        };
        let maps = staying
            .iter()
            .zip(&staying_folders)
            .filter(|(_, folder)| folder.code.iter().any(|code| is_lost(code)))
            .map(|(row, _)| (*row).clone())
            .collect();
        let mut code_folders: Vec<String> = before
            .code_let_go(&after, &off)
            .filter(|code| is_lost(code))
            .map(|code| code.to_string_lossy().into_owned())
            .collect();
        code_folders.sort();
        code_folders.dedup();
        told.push(Taken { maps, code_folders });
    }
    let everything = folders_of(&listed.iter().collect::<Vec<_>>());
    let left = before.after(&TakenOff {
        removed: &everything,
        staying: &[],
    });
    Ok(RemovalsTold {
        removals: told,
        unlisted: Count::of(left.len() as u64),
    })
}

#[cfg(test)]
#[path = "removal_tests.rs"]
mod tests;
