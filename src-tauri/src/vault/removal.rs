//! What taking folders off the app's list takes with it, told before the press by the code that takes
//! it (`grants::TakenOff`).

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use ::project_source::ProjectSourceReadStatus;
use atlas_contract::{Budget, Count, Late, wire};

use super::grants::removal::{NotRecorded, Recorded, Repositories, recorded};
use super::grants::{ListedBy, ListedFolder, MapCode, TakenOff, is_vault_granted, place_of};
use super::opened_project::is_code_itself;
use super::scope::may_look_at;

/// What one press would take besides the folders it names.
#[derive(Default)]
#[wire(output)]
pub(crate) struct Taken {
    /// The rows that stay and whose map can no longer read its code, each as it was asked.
    maps: Vec<String>,
    /// The code folders Atlas can no longer read after a restart.
    code_folders: Vec<String>,
    /// Whether a map that stays, whose connections cannot be read now, may lose code that lay in a
    /// folder taken off.
    unchecked: bool,
}

/// What each press asked about would take.
#[wire(output)]
pub(crate) struct RemovalsTold {
    /// In the order they were asked.
    removals: Vec<Taken>,
    /// Recorded permissions that would be left with every row gone. Absent when this build cannot tell:
    /// a newer Atlas wrote one of the records.
    unlisted: Option<Count>,
    /// Whether undo history that clearing everything was to delete is still there.
    undo_left: bool,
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
    ListedFolder {
        place,
        code,
        by: ListedBy::Row,
    }
}

/// `folder`, a real place as it was kept when a choice granted it. One that a link took the place of
/// reads no code: what is there now is another folder.
pub(super) fn chosen_folder(folder: &Path, by: ListedBy) -> ListedFolder {
    let code = if leads_elsewhere(folder) {
        MapCode::Known(Vec::new())
    } else {
        code_of(folder)
    };
    ListedFolder {
        place: folder.to_path_buf(),
        code,
        by,
    }
}

/// Whether a link stands at `folder` or on the way to it, also where nothing is behind it.
pub(super) fn leads_elsewhere(folder: &Path) -> bool {
    let there = |above: &Path| {
        let real = confined_files::real_path(above).ok()?;
        Some(confined_files::is_within(&real, above) && confined_files::is_within(above, &real))
    };
    let is_itself = folder.ancestors().find_map(there);
    is_itself == Some(false)
}

fn at_its_place(path: &Path) -> PathBuf {
    if may_look_at(path) {
        place_of(path)
    } else {
        path.to_path_buf()
    }
}

/// The code folders the map at `place` is connected to; for a map connected to none, the project it
/// was made in.
fn code_of(place: &Path) -> MapCode {
    // A folder that is not there has no connection file either.
    let read = (is_vault_granted(place) && place.is_dir())
        .then(|| ::project_source::read_project_source_bindings(place, |_| false));
    let is_read = read.as_ref().is_some_and(|read| {
        matches!(
            read.status,
            ProjectSourceReadStatus::Ok | ProjectSourceReadStatus::Missing
        )
    });
    let bound = read.map_or_else(Vec::new, |read| read.bindings);
    if !bound.is_empty() {
        let places = bound
            .iter()
            .map(|binding| at_its_place(Path::new(&binding.root_path)));
        return MapCode::Known(places.collect());
    }
    let project =
        project_around(place).filter(|_| !(is_vault_granted(place) && is_code_itself(place)));
    let likely = project.map(Path::to_path_buf).into_iter().collect();
    if is_read {
        MapCode::Known(likely)
    } else {
        MapCode::Unknown { likely }
    }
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
                unlisted: None,
                undo_left: super::undo_store::is_clearing_unfinished(),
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
        let after = after_each(&before, listed, removal, folders_of);
        let mut is_lost = |code: &Path| {
            !after.lets_read(code, &mut repositories) && before.lets_read(code, &mut repositories)
        };
        let (losing, others): (Vec<_>, Vec<_>) = staying
            .iter()
            .zip(&staying_folders)
            .partition(|(_, folder)| folder.code.likely().iter().any(|code| is_lost(code)));
        let maps = losing.into_iter().map(|(row, _)| (*row).clone()).collect();
        let unchecked = others
            .iter()
            .any(|(_, folder)| matches!(folder.code, MapCode::Unknown { .. }))
            && before.around_removed(&after, &off).any(&mut is_lost);
        let mut code_folders: Vec<String> = before
            .code_let_go(&after, &off)
            .filter(|code| is_lost(code))
            .map(|code| code.to_string_lossy().into_owned())
            .collect();
        code_folders.sort();
        code_folders.dedup();
        told.push(Taken {
            maps,
            code_folders,
            unchecked,
        });
    }
    let everything = folders_of(&listed.iter().collect::<Vec<_>>());
    let left = before.after(&TakenOff {
        removed: &everything,
        staying: &[],
    });
    Ok(RemovalsTold {
        removals: told,
        unlisted: left.count().map(|count| Count::of(count as u64)),
        undo_left: super::undo_store::is_clearing_unfinished(),
    })
}

/// The records once the rows of `removal` left the list one after another, as the page takes them
/// off: a row still listed keeps code from the row before it.
fn after_each(
    before: &Recorded,
    listed: &[String],
    removal: &[String],
    folders_of: impl Fn(&[&String]) -> Vec<ListedFolder>,
) -> Recorded {
    let mut after = before.clone();
    let mut staying: Vec<&String> = listed.iter().collect();
    for row in removal {
        staying.retain(|left| *left != row);
        after = after.after(&TakenOff {
            removed: &folders_of(&[row]),
            staying: &folders_of(&staying),
        });
    }
    after
}

#[cfg(test)]
#[path = "removal_tests.rs"]
mod tests;
