//! The field held between the page's asks, and its three answers. Every name in it leaves memory
//! 10 s after the last ask.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, TryLockError};
use std::time::Duration;

use atlas_contract::{Budget, Late};

use super::drawing::{Drawing, drawn};
use super::lights::{Lit, lit_files};
use super::plan::Plan;
use super::{FieldLightsRead, FieldRead, FieldStatus};
use crate::work_status::activity::uncommitted::{self, Change, Uncommitted, UncommittedLists};
use crate::work_status::lease::Lease;
use crate::work_status::step_trail::{OpenedFile, opened_files};
use crate::work_status::tracked_files::{self, Lists, TrackedFiles};

const HELD_AFTER_LAST_ASK: Duration = Duration::from_secs(10);
/// The share of an ask's deadline Git has to list names; the rest draws and answers.
const LISTS_SHARE: Duration = Duration::from_secs(12);

/// One ask at a time brings the names up to date. Lock order: `ASKING`, then `FIELD`.
pub(super) static ASKING: Mutex<()> = Mutex::new(());
static FIELD: Mutex<Option<Field>> = Mutex::new(None);
static LEASE: Lease = Lease::new(HELD_AFTER_LAST_ASK, forget_unless_asked);
/// Never used twice in an app run, so a page's old generation cannot name a newer field's dot.
static LAST_GENERATION: AtomicU64 = AtomicU64::new(0);

/// An ask under way keeps the names, however long Git runs, and renews the lease as it ends.
pub(super) fn forget_unless_asked() {
    if let Some(_free) = asking_unless_busy() {
        tracked_files::forget();
        *held_field() = None;
    }
}

fn asking_unless_busy() -> Option<MutexGuard<'static, ()>> {
    match ASKING.try_lock() {
        Ok(asking) => Some(asking),
        Err(TryLockError::Poisoned(poisoned)) => Some(poisoned.into_inner()),
        Err(TryLockError::WouldBlock) => None,
    }
}

fn held_field() -> MutexGuard<'static, Option<Field>> {
    FIELD.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The field of the listed worktrees among `worktree_ids` and the main checkout, laid out in
/// `width` by `height` px. `None` on Windows, which reads no names.
pub(in crate::work_status) fn read(
    root: &Path,
    worktree_ids: &[String],
    width: u32,
    height: u32,
    budget: &Budget,
) -> Result<Option<FieldRead>, Late> {
    if cfg!(windows) {
        return Ok(None);
    }
    let _asking = ASKING.lock().unwrap_or_else(PoisonError::into_inner);
    brought_up_to_date(
        root,
        Shape {
            worktree_ids: worktree_ids.to_vec(),
            width,
            height,
        },
        budget,
        |field| field.answer(),
    )
}

/// The files of one dot, 8 at most; `None` when `generation` is not the field's.
pub(in crate::work_status) fn names(root: &Path, generation: u64, dot: u32) -> Option<Vec<String>> {
    LEASE.renew();
    let field = held_field();
    let field = field.as_ref().filter(|field| field.root == root)?;
    (field.generation == generation).then(|| field.names_of(dot))
}

/// The lit files that changed since the answer of serial `since`. Brings the field up to date
/// first, so a commit or a new file shows here as a newer generation. `None` on Windows, and while
/// another ask runs, whose Git reads may take seconds.
pub(in crate::work_status) fn lights(
    root: &Path,
    generation: u64,
    since: Option<u64>,
    budget: &Budget,
) -> Result<Option<FieldLightsRead>, Late> {
    if cfg!(windows) {
        return Ok(None);
    }
    let Some(_asking) = asking_unless_busy() else {
        return Ok(None);
    };
    LEASE.renew();
    let shape = held_field()
        .as_ref()
        .filter(|field| field.root == root)
        .map(|field| field.shape.clone());
    let Some(shape) = shape else {
        return Ok(Some(of_another_generation(0)));
    };
    brought_up_to_date(root, shape, budget, |field| {
        field.lights(generation, since, &opened_files(root))
    })
}

fn of_another_generation(generation: u64) -> FieldLightsRead {
    FieldLightsRead {
        generation,
        serial: 0,
        whole: false,
        lights: vec![],
        gone: vec![],
        more: 0,
        left_out: vec![],
    }
}

/// Late only when no worktree's names are known in time, which leaves the field as it was. The lists
/// are kept as far as Git got.
fn brought_up_to_date<T>(
    root: &Path,
    shape: Shape,
    budget: &Budget,
    answer: impl FnOnce(&mut Field) -> T,
) -> Result<Option<T>, Late> {
    budget.left()?;
    LEASE.renew();
    let Some(lists) =
        tracked_files::held(root).refreshed(&shape.worktree_ids, &budget.share(LISTS_SHARE))
    else {
        return Ok(None);
    };
    let uncommitted = uncommitted::current(root);
    LEASE.renew();
    tracked_files::hold(lists.clone());
    if lists.is_late() {
        return Err(Late);
    }
    let mut held = held_field();
    let field = held
        .take()
        .filter(|field| field.root == root)
        .unwrap_or_else(|| Field {
            root: root.to_path_buf(),
            ..Field::default()
        });
    Ok(Some(answer(held.insert(field.followed(
        lists,
        uncommitted,
        shape,
    )))))
}

/// What the page asked for last.
#[derive(Clone, Default, PartialEq, Eq)]
pub(super) struct Shape {
    pub(super) worktree_ids: Vec<String>,
    pub(super) width: u32,
    pub(super) height: u32,
}

#[derive(Default)]
pub(super) struct Field {
    root: PathBuf,
    shape: Shape,
    lists: Lists,
    uncommitted: Arc<UncommittedLists>,
    plan: Plan,
    drawing: Drawing,
    generation: u64,
    dots: HashMap<Arc<str>, u32>,
    lit: Lit,
}

impl Field {
    /// The field of these lists in this shape. Works only on what differs from the last ask.
    pub(super) fn followed(
        mut self,
        lists: Lists,
        uncommitted: Arc<UncommittedLists>,
        shape: Shape,
    ) -> Self {
        let is_new = self.generation == 0;
        let has_other_files = is_new
            || !Arc::ptr_eq(self.lists.files(), lists.files())
            || !Arc::ptr_eq(&self.uncommitted, &uncommitted);
        self.lists = lists;
        self.uncommitted = uncommitted;
        let has_other_dots = has_other_files && self.plan.follow(&self.files());
        let has_other_size = (self.shape.width, self.shape.height) != (shape.width, shape.height);
        self.shape = shape;
        if !(is_new || has_other_dots || has_other_size) {
            return self;
        }
        let files_per_dot = self.drawing.files_per_dot;
        self.drawing = drawn(&self.plan, self.shape.width, self.shape.height);
        if is_new || has_other_dots || files_per_dot != self.drawing.files_per_dot {
            self.generation = LAST_GENERATION.fetch_add(1, Ordering::Relaxed) + 1;
            self.dots = self.dots_by_file();
            self.lit = Lit::default();
        }
        self
    }

    /// Every tracked file of the asked worktrees, and every untracked one. An added file is tracked
    /// too, but the activity read may name it before the next list does.
    fn files(&self) -> Vec<Arc<str>> {
        let tracked: &TrackedFiles = self.lists.files();
        let new: HashSet<&str> = self
            .lists
            .worktree_ids()
            .filter_map(|id| self.uncommitted.by_worktree.get(id))
            .filter_map(|list| match list.as_ref() {
                Uncommitted::Files(files) => Some(files),
                Uncommitted::TooMany => None,
            })
            .flatten()
            .filter(|file| matches!(file.change, Change::Untracked | Change::Added))
            .map(|file| file.path.as_str())
            .filter(|path| tracked.worktrees_tracking(path) == 0)
            .collect();
        tracked
            .names()
            .cloned()
            .chain(new.into_iter().map(Arc::from))
            .collect()
    }

    fn dots_by_file(&self) -> HashMap<Arc<str>, u32> {
        self.plan
            .files()
            .filter_map(|((grid, slot), file)| {
                let first_dot = self.drawing.leaves.get(grid)?.first_dot;
                let dot = first_dot + u32::try_from(slot).ok()? / self.drawing.files_per_dot;
                Some((Arc::clone(file), dot))
            })
            .collect()
    }

    /// 0 while Git listed no names, as in the field's own answer.
    fn shown_generation(&self) -> u64 {
        if self.lists.any_read() {
            self.generation
        } else {
            0
        }
    }

    pub(super) fn answer(&self) -> FieldRead {
        if !self.lists.any_read() {
            return FieldRead {
                status: FieldStatus::Failed,
                generation: 0,
                files: 0,
                files_per_dot: 1,
                folders: vec![],
                leaves: vec![],
                positions: String::new(),
                left_out: vec![],
            };
        }
        FieldRead {
            status: FieldStatus::Read,
            generation: self.generation,
            files: u32::try_from(self.dots.len()).unwrap_or(u32::MAX),
            files_per_dot: self.drawing.files_per_dot,
            folders: self.drawing.folders.clone(),
            leaves: self.drawing.leaves.clone(),
            positions: self.drawing.positions.clone(),
            left_out: self.lists.left_out(),
        }
    }

    /// O(log grids).
    pub(super) fn names_of(&self, dot: u32) -> Vec<String> {
        let grid = self
            .drawing
            .leaves
            .partition_point(|leaf| leaf.first_dot + leaf.dots <= dot);
        let slots = self.drawing.leaves.get(grid).and_then(|leaf| {
            self.plan
                .grids
                .get(grid)?
                .slots
                .chunks(self.drawing.files_per_dot as usize)
                .nth((dot - leaf.first_dot) as usize)
        });
        slots
            .into_iter()
            .flatten()
            .flatten()
            .map(ToString::to_string)
            .collect()
    }

    pub(super) fn lights(
        &mut self,
        generation: u64,
        since: Option<u64>,
        opened: &[OpenedFile],
    ) -> FieldLightsRead {
        let current = self.shown_generation();
        if generation != current {
            return of_another_generation(current);
        }
        let now = lit_files(
            &self.dots,
            self.lists.files(),
            opened,
            self.lists
                .worktree_ids()
                .filter_map(|id| Some((id, self.uncommitted.by_worktree.get(id)?.as_ref()))),
        );
        let changes = self.lit.changes_since(since, now.lights);
        FieldLightsRead {
            generation,
            serial: changes.serial,
            whole: changes.whole,
            lights: changes.lights,
            gone: changes.gone,
            more: now.more,
            left_out: now.left_out,
        }
    }
}
