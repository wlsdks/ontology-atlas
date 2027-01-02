//! What taking folders off the app's list takes with it, told before the press by the code that takes
//! it (`grants::TakenOff`).

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use ::project_source::ProjectSourceReadStatus;
use atlas_contract::{Budget, Count, Late, wire};
use folder_answers::picked_folder::MAP_PLACES;
use folder_projects::Chosen;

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
    /// The rows that stay and whose chats end, though Atlas can still read the code of their map: it
    /// lies in the app's own folder, in a folder taken off.
    paused_maps: Vec<String>,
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
    /// Recorded permissions and choices that would be left with every row gone. Absent when this build cannot tell:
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

/// Whether a link stands at `folder`, which was a real place, or on the way to it, also where nothing
/// is behind it.
pub(super) fn leads_elsewhere(folder: &Path) -> bool {
    folder.ancestors().any(Path::is_symlink)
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

/// The code folders that the map at `vault` reads, as a removal finds them.
pub fn code_read_by(vault: &Path) -> Vec<PathBuf> {
    let code = code_of(&place_of(vault));
    let may_be_looked_at = code.likely().iter().filter(|code| may_look_at(code));
    may_be_looked_at.cloned().collect()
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

/// What lets a launch open folders: the records, and each choice in a picked folder.
#[derive(Clone)]
struct Grants {
    recorded: Recorded,
    /// `None` where a choice may be there that this build cannot tell.
    choices: Option<Vec<Chosen>>,
}

impl Grants {
    fn lets_read(&self, code: &Path, repositories: &mut Repositories) -> bool {
        self.is_chosen(code) || self.recorded.lets_read(code, repositories)
    }

    fn is_chosen(&self, code: &Path) -> bool {
        let mut chosen = self.choices.iter().flatten().flat_map(|one| &one.projects);
        chosen.any(|project| confined_files::is_within(project, code))
    }

    /// Whether only the app's own folder still lets Atlas read `code`.
    fn is_read_in_own_alone(&self, code: &Path, repositories: &mut Repositories) -> bool {
        self.lets_read(code, repositories)
            && !self.is_chosen(code)
            && !self.recorded.grants_read(code, repositories)
    }
}

/// Whether the list and the `choices` in picked folders let the next launch read `code`. A folder taken off
/// them stays granted until Atlas quits. True where nobody can tell.
pub fn is_listed(code: &Path, choices: Option<Vec<Chosen>>) -> bool {
    let (Ok(recorded), Some(_)) = (recorded(), &choices) else {
        return true;
    };
    Grants { recorded, choices }.lets_read(code, &mut Repositories::default())
}

/// Each folder that is asked about, read once.
struct Folders {
    rows: HashMap<String, ListedFolder>,
    chosen: HashMap<PathBuf, ListedFolder>,
}

impl Folders {
    fn read<'a>(
        rows: impl Iterator<Item = &'a String>,
        choices: &[Chosen],
        budget: &Budget,
    ) -> Result<Self, Late> {
        let mut read = Self {
            rows: HashMap::new(),
            chosen: HashMap::new(),
        };
        for path in rows {
            budget.left()?;
            (read.rows.entry(path.clone())).or_insert_with(|| listed_folder(Path::new(path)));
        }
        for project in choices.iter().flat_map(places_of) {
            budget.left()?;
            let folder = chosen_folder(&project, ListedBy::Choice);
            read.chosen.insert(project, folder);
        }
        Ok(read)
    }

    /// `row` as the list holds it beside `choices`.
    fn row(&self, row: &str, choices: Option<&[Chosen]>) -> Option<ListedFolder> {
        let mut folder = self.rows.get(row).cloned()?;
        if choices.is_none_or(|all| all.iter().any(|one| one.folder == folder.place)) {
            folder.by = ListedBy::RowOfChoices;
        }
        Some(folder)
    }

    fn chosen(&self, places: impl IntoIterator<Item = PathBuf>) -> Vec<ListedFolder> {
        let places = places.into_iter();
        places
            .filter_map(|place| self.chosen.get(&place).cloned())
            .collect()
    }

    /// Takes `row` off beside the rows that stay, as `chosen_projects::forget` does: with a picked
    /// folder goes what was chosen in it. Answers what left and what stays.
    fn take(
        &self,
        row: &str,
        staying: &[&String],
        grants: &mut Grants,
    ) -> (Vec<ListedFolder>, Vec<ListedFolder>) {
        let Some(place) = self.rows.get(row).map(|folder| folder.place.clone()) else {
            return (Vec::new(), Vec::new());
        };
        let removed_row = self.row(row, Some(grants.choices.as_deref().unwrap_or_default()));
        let this = (grants.choices.as_mut())
            .and_then(|all| all.extract_if(.., |one| one.folder == place).next());
        let choices = grants.choices.as_deref();
        let mut stays: Vec<ListedFolder> = (staying.iter())
            .filter_map(|row| self.row(row, choices))
            .collect();
        for project in this.iter().flat_map(|one| &one.projects) {
            let rows = stays.iter().filter(|row| row.by == ListedBy::Row);
            let inside = rows.filter(|row| confined_files::is_within(project, &row.place));
            grants
                .recorded
                .keep(inside.map(|row| row.place.clone()).collect::<Vec<_>>());
        }
        let others = choices.unwrap_or_default();
        stays.extend(self.chosen(others.iter().flat_map(|one| one.projects.clone())));
        let mut removed = self.chosen(this.iter().flat_map(places_of));
        removed.extend(removed_row);
        grants.recorded = grants.recorded.after(&TakenOff {
            removed: &removed,
            staying: &stays,
        });
        (removed, stays)
    }
}

/// Everywhere Atlas may keep something of the projects of a choice.
fn places_of(choice: &Chosen) -> Vec<PathBuf> {
    let projects = choice.projects.iter().chain(&choice.former);
    let places = projects.flat_map(|place| {
        let maps = MAP_PLACES.map(|map| place.join(map));
        maps.into_iter().chain([place.clone()])
    });
    places.collect()
}

/// Tells what each of `removals` would take off `listed`, the whole list as the page holds it, beside
/// the `choices` of its picked folders.
pub(super) fn tell(
    listed: &[String],
    removals: &[&[String]],
    choices: Option<Vec<Chosen>>,
    budget: &Budget,
) -> Result<RemovalsTold, NotTold> {
    let recorded = match recorded() {
        Ok(recorded) => recorded,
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
    let asked = listed.iter().chain(removals.iter().copied().flatten());
    let folders = Folders::read(asked, choices.as_deref().unwrap_or_default(), budget)?;
    let before = Grants { recorded, choices };
    let mut repositories = Repositories::default();
    let mut paused_repositories = Repositories::default();
    let mut told = Vec::with_capacity(removals.len());
    for removal in removals {
        budget.left()?;
        // The rows leave one after another, as the page takes them off: a row still listed keeps code
        // from the row before it.
        let mut after = before.clone();
        let mut staying: Vec<&String> = listed.iter().collect();
        let (mut removed, mut stays) = (Vec::new(), Vec::new());
        for row in *removal {
            staying.retain(|left| *left != row);
            let (left, beside) = folders.take(row, &staying, &mut after);
            removed.extend(left);
            stays = beside;
        }
        let off = TakenOff {
            removed: &removed,
            staying: &stays,
        };
        let mut is_lost = |code: &Path| {
            !after.lets_read(code, &mut repositories) && before.lets_read(code, &mut repositories)
        };
        let staying = (staying.iter()).filter_map(|row| Some((*row, folders.rows.get(*row)?)));
        let (losing, others): (Vec<_>, Vec<_>) =
            staying.partition(|(_, folder)| folder.code.likely().iter().any(|code| is_lost(code)));
        let maps = losing.into_iter().map(|(row, _)| row.clone()).collect();
        let lay_in_removed =
            |code: &Path| (removed.iter()).any(|gone| confined_files::is_within(&gone.place, code));
        let mut is_paused = |code: &PathBuf| {
            lay_in_removed(code) && after.is_read_in_own_alone(code, &mut paused_repositories)
        };
        let paused_maps = (others.iter())
            .filter(|(_, folder)| folder.code.likely().iter().any(&mut is_paused))
            .map(|(row, _)| (*row).clone())
            .collect();
        let unchecked = others
            .iter()
            .any(|(_, folder)| matches!(folder.code, MapCode::Unknown { .. }))
            && (before.recorded)
                .around_removed(&after.recorded, &off)
                .any(&mut is_lost);
        let mut code_folders: Vec<String> = (before.recorded)
            .code_let_go(&after.recorded, &off)
            .filter(|code| is_lost(code))
            .map(|code| code.to_string_lossy().into_owned())
            .collect();
        code_folders.sort();
        code_folders.dedup();
        told.push(Taken {
            maps,
            paused_maps,
            code_folders,
            unchecked,
        });
    }
    // The page has one row for a choice, at a project that is open with it.
    let has_row = |one: &Chosen| {
        let at = |place: &Path| {
            one.open
                .iter()
                .any(|open| confined_files::is_within(open, place))
        };
        (listed.iter()).any(|row| folders.rows.get(row).is_some_and(|row| at(&row.place)))
    };
    let mut left = before;
    let mut staying: Vec<&String> = listed.iter().collect();
    for row in listed {
        staying.retain(|left| *left != row);
        folders.take(row, &staying, &mut left);
    }
    let choices = (left.choices.as_ref()).map(|all| all.iter().filter(|one| !has_row(one)).count());
    let unlisted = (left.recorded.count().zip(choices)).map(|(recorded, chosen)| recorded + chosen);
    Ok(RemovalsTold {
        removals: told,
        unlisted: unlisted.map(|count| Count::of(count as u64)),
        undo_left: super::undo_store::is_clearing_unfinished(),
    })
}

#[cfg(test)]
#[path = "removal_tests.rs"]
mod tests;
