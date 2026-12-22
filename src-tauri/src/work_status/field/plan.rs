//! Which folder holds which files, and the slot each file keeps. A plan stands until a folder drawn
//! on the field appears, goes or drifts; until then a deleted file leaves a hole and a new one
//! takes a hole or a spare slot, so no other dot moves.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::ops::Range;
use std::sync::Arc;

use super::FolderKind;

/// A folder this deep is one grid, whatever it holds.
const DEEPEST_FOLDER: usize = 4;
/// A repository with fewer files has room to draw every folder.
const FEW_FILES: usize = 1200;
/// The share of all files under which a root folder joins Other, and one inside joins the loose
/// files beside it.
const ROOT_FOLDER_SHARE: f64 = 0.011;
const INNER_FOLDER_SHARE: f64 = 0.0035;
/// The share of all files under which a folder is one grid.
const GRID_SHARE: f64 = 0.017;
const GRID_SHARE_OF_FEW: f64 = 0.05;
const GRID_FILES_OF_FEW: f64 = 14.0;
const SPARE_SLOTS_PERCENT: usize = 6;
/// A plate is laid out anew once its files are this far from those it was drawn for: a tenth, and
/// enough files that a small folder's next file moves nothing.
const DRIFT_PERCENT: usize = 10;
const DRIFT_LEAST_FILES: usize = 8;

/// A file's place, or a hole.
type Slot = Option<Arc<str>>;

#[derive(Default)]
pub(super) struct Plan {
    /// Largest first; their grids are `grids` in the same order, depth first.
    pub(super) cells: Vec<Cell>,
    pub(super) grids: Vec<Grid>,
    pub(super) of_few_files: bool,
}

pub(super) struct Cell {
    pub(super) kind: FolderKind,
    /// From the repository's top; empty for a pool of files.
    pub(super) path: String,
    /// The files it held when it was planned, which size it.
    pub(super) weight: usize,
    pub(super) inside: Inside,
    /// Its grids among the plan's.
    pub(super) grids: Range<usize>,
}

pub(super) enum Inside {
    Grid,
    Cells(Vec<Cell>),
}

pub(super) struct Grid {
    pub(super) slots: Vec<Slot>,
}

/// The files of one folder: those of its folders apart, down to `DEEPEST_FOLDER`.
#[derive(Default)]
struct Folder<'a> {
    count: usize,
    files: Vec<&'a Arc<str>>,
    folders: BTreeMap<&'a str, Self>,
}

impl<'a> Folder<'a> {
    fn of(files: &'a [Arc<str>]) -> Self {
        let mut root = Self::default();
        for file in files {
            let mut folder = &mut root;
            folder.count += 1;
            for name in folder_of(file).split('/').take(DEEPEST_FOLDER) {
                if name.is_empty() {
                    break;
                }
                folder = folder.folders.entry(name).or_default();
                folder.count += 1;
            }
            folder.files.push(file);
        }
        root
    }

    fn all_files(self) -> Vec<&'a Arc<str>> {
        let mut files = self.files;
        files.extend(self.folders.into_values().flat_map(Self::all_files));
        files
    }
}

/// The folder a file or an untracked folder (`notes/`) lies in; empty at the repository's top.
fn folder_of(path: &str) -> &str {
    path.trim_end_matches('/')
        .rsplit_once('/')
        .map_or("", |(folder, _)| folder)
}

fn name_of(path: &str) -> &str {
    let path = path.trim_end_matches('/');
    path.rsplit_once('/').map_or(path, |(_, name)| name)
}

/// The file counts under which a folder is pooled or drawn as one grid.
struct Limits {
    root_folder: f64,
    inner_folder: f64,
    grid: f64,
}

impl Limits {
    fn of(files: usize) -> Self {
        let all = files as f64;
        let few = files < FEW_FILES;
        Self {
            root_folder: all * ROOT_FOLDER_SHARE,
            inner_folder: if few { 0.0 } else { all * INNER_FOLDER_SHARE },
            grid: if few {
                (all * GRID_SHARE_OF_FEW).max(GRID_FILES_OF_FEW)
            } else {
                all * GRID_SHARE
            },
        }
    }
}

impl Plan {
    /// O(files log files).
    pub(super) fn of(files: &[Arc<str>]) -> Self {
        let mut grids = Vec::new();
        let cells = cells_of(
            Folder::of(files),
            "",
            0,
            &Limits::of(files.len()),
            &mut grids,
        );
        Self {
            cells,
            grids,
            of_few_files: files.len() < FEW_FILES,
        }
    }

    /// Holds exactly `files` from now on, each file it held already in its slot unless the plates
    /// had to change. Whether any slot means another file than before. O(files log files).
    pub(super) fn follow(&mut self, files: &[Arc<str>]) -> bool {
        let fresh = Self::of(files);
        if !same_plates(&self.cells, &fresh.cells, 1) {
            *self = fresh;
            return true;
        }
        let present: HashSet<&str> = files.iter().map(AsRef::as_ref).collect();
        let mut new = vec![Vec::new(); self.grids.len()];
        {
            let placed: HashSet<&str> = self.files().map(|(_, file)| file.as_ref()).collect();
            for file in files.iter().filter(|file| !placed.contains(file.as_ref())) {
                if let Some(new) = grid_for(&self.cells, file).and_then(|grid| new.get_mut(grid)) {
                    new.push(Arc::clone(file));
                }
            }
        }
        let mut changed = false;
        for (grid, new) in self.grids.iter_mut().zip(new) {
            changed |= grid.follow(&present, new);
        }
        changed
    }

    /// Every file with its grid's number and its slot there.
    pub(super) fn files(&self) -> impl Iterator<Item = ((usize, usize), &Arc<str>)> {
        self.grids.iter().enumerate().flat_map(|(number, grid)| {
            grid.slots
                .iter()
                .enumerate()
                .filter_map(move |(slot, file)| Some(((number, slot), file.as_ref()?)))
        })
    }
}

/// The parts of a folder `depth` folders from the top, largest first: each folder large enough,
/// then one pool of the files directly in it and in its small folders.
fn cells_of(
    folder: Folder<'_>,
    path: &str,
    depth: usize,
    limits: &Limits,
    grids: &mut Vec<Grid>,
) -> Vec<Cell> {
    let pooled_under = if depth == 0 {
        limits.root_folder
    } else {
        limits.inner_folder
    };
    let mut pool = folder.files;
    let mut parts = Vec::new();
    for (name, inner) in folder.folders {
        if (inner.count as f64) < pooled_under {
            pool.extend(inner.all_files());
        } else {
            parts.push((Some(name), inner));
        }
    }
    if !pool.is_empty() {
        parts.push((
            None,
            Folder {
                count: pool.len(),
                files: pool,
                folders: BTreeMap::new(),
            },
        ));
    }
    parts.sort_by_key(|(_, part)| std::cmp::Reverse(part.count));
    parts
        .into_iter()
        .map(|(name, part)| {
            let (kind, path) = match name {
                Some(name) if path.is_empty() => (FolderKind::Folder, name.to_string()),
                Some(name) => (FolderKind::Folder, format!("{path}/{name}")),
                None if depth == 0 => (FolderKind::Other, String::new()),
                None => (FolderKind::Loose, String::new()),
            };
            let weight = part.count;
            let first = grids.len();
            let is_grid = depth + 1 >= DEEPEST_FOLDER
                || part.folders.is_empty()
                || (weight as f64) < limits.grid;
            let inside = if is_grid {
                grids.push(Grid::of(part.all_files().into_iter().cloned().collect()));
                Inside::Grid
            } else {
                Inside::Cells(cells_of(part, &path, depth + 1, limits, grids))
            };
            Cell {
                kind,
                path,
                weight,
                inside,
                grids: first..grids.len(),
            }
        })
        .collect()
}

/// Whether the root and second plates are the same folders and none drifted.
fn same_plates(planned: &[Cell], now: &[Cell], level: u8) -> bool {
    if planned.len() != now.len() {
        return false;
    }
    let now: HashMap<(FolderKind, &str), &Cell> = now
        .iter()
        .map(|cell| ((cell.kind, cell.path.as_str()), cell))
        .collect();
    planned.iter().all(|cell| {
        now.get(&(cell.kind, cell.path.as_str()))
            .is_some_and(|now| {
                !has_drifted(cell.weight, now.weight)
                    && (level == 2 || same_plates(cell.inside.cells(), now.inside.cells(), 2))
            })
    })
}

fn has_drifted(planned: usize, now: usize) -> bool {
    let drift = planned.abs_diff(now);
    drift >= DRIFT_LEAST_FILES && drift * 100 > planned * DRIFT_PERCENT
}

impl Inside {
    pub(super) fn cells(&self) -> &[Cell] {
        match self {
            Self::Grid => &[],
            Self::Cells(cells) => cells,
        }
    }
}

/// The grid a file belongs to: its deepest planned folder's, else the pool beside it, else, only
/// under a second plate, the last folder's, since no name is drawn there.
fn grid_for(cells: &[Cell], file: &str) -> Option<usize> {
    let folder = folder_of(file);
    let holds = |cell: &&Cell| {
        cell.kind == FolderKind::Folder
            && folder
                .strip_prefix(cell.path.as_str())
                .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
    };
    let cell = cells
        .iter()
        .find(holds)
        .or_else(|| cells.iter().find(|cell| cell.kind != FolderKind::Folder))
        .or_else(|| cells.last())?;
    match &cell.inside {
        Inside::Grid => Some(cell.grids.start),
        Inside::Cells(inner) => grid_for(inner, file),
    }
}

impl Grid {
    pub(super) fn files(&self) -> usize {
        self.slots.iter().flatten().count()
    }

    fn of(mut files: Vec<Arc<str>>) -> Self {
        files.sort_unstable();
        let spare = (files.len() * SPARE_SLOTS_PERCENT).div_ceil(100);
        let slots = files
            .into_iter()
            .map(Some)
            .chain(std::iter::repeat_n(None, spare))
            .collect();
        Self { slots }
    }

    /// Drops the files not `present` and takes the `new` ones: a renamed file its old slot, any
    /// other the first hole; with none left the grid is packed anew. Whether a slot changed.
    fn follow(&mut self, present: &HashSet<&str>, mut new: Vec<Arc<str>>) -> bool {
        let mut left = Vec::new();
        for (slot, held) in self.slots.iter_mut().enumerate() {
            if let Some(file) = held.take_if(|file| !present.contains(file.as_ref())) {
                left.push((slot, file));
            }
        }
        if left.is_empty() && new.is_empty() {
            return false;
        }
        self.take_slots_left(&mut left, &mut new, name_of);
        self.take_slots_left(&mut left, &mut new, folder_of);
        let mut new = new.into_iter();
        for hole in self.slots.iter_mut().filter(|slot| slot.is_none()) {
            let Some(file) = new.next() else {
                return true;
            };
            *hole = Some(file);
        }
        let without_slot: Vec<_> = new.collect();
        if !without_slot.is_empty() {
            let held = std::mem::take(&mut self.slots).into_iter().flatten();
            *self = Self::of(held.chain(without_slot).collect());
        }
        true
    }

    /// Gives each new file the slot of a file that left in the same read and shares its `key`: Git
    /// lists names, so a rename shows as one name gone and one new.
    fn take_slots_left(
        &mut self,
        left: &mut Vec<(usize, Arc<str>)>,
        new: &mut Vec<Arc<str>>,
        key: fn(&str) -> &str,
    ) {
        let mut slots: HashMap<&str, Vec<usize>> = HashMap::new();
        for (slot, file) in left.iter().rev() {
            slots.entry(key(file)).or_default().push(*slot);
        }
        new.retain(|file| {
            let Some(slot) = slots.get_mut(key(file)).and_then(Vec::pop) else {
                return true;
            };
            if let Some(held) = self.slots.get_mut(slot) {
                *held = Some(Arc::clone(file));
            }
            false
        });
        left.retain(|(slot, _)| self.slots.get(*slot).is_some_and(Option::is_none));
    }
}
