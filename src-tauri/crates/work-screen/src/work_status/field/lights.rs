//! Which files are lit, in which worktrees and since when, from the uncommitted lists in memory, and
//! what of it changed since the page's last ask.

use std::collections::{HashMap, HashSet, hash_map::Entry};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use super::{FieldLight, FieldUncommitted};
use crate::work_status::activity::uncommitted::{Change, Uncommitted};
use crate::work_status::tracked_files::TrackedFiles;

/// The most files lit at once, those changed last.
const LIT_MOST: usize = 2000;

/// Never used twice in an app run, so a serial from a field forgotten since asks for the whole.
static LAST_SERIAL: AtomicU64 = AtomicU64::new(0);

pub(super) struct LitFiles {
    /// Newest change first.
    pub(super) lights: Vec<FieldLight>,
    /// Lit files past `LIT_MOST`.
    pub(super) more: u32,
    pub(super) left_out: Vec<String>,
}

/// O(uncommitted + lit log lit).
pub(super) fn lit_files<'a>(
    dots: &HashMap<Arc<str>, u32>,
    tracked: &TrackedFiles,
    uncommitted: impl Iterator<Item = (&'a str, &'a Uncommitted)>,
) -> LitFiles {
    let mut lit: HashMap<&str, FieldLight> = HashMap::new();
    let mut left_out = Vec::new();
    let mut stands: HashMap<&str, Standing> = HashMap::new();
    for (worktree_id, list) in uncommitted {
        let Uncommitted::Files(files) = list else {
            left_out.push(worktree_id.to_string());
            continue;
        };
        for file in files.iter().filter(|file| file.change != Change::Removed) {
            let light = match lit.entry(&file.path) {
                Entry::Occupied(held) => held.into_mut(),
                Entry::Vacant(place) => {
                    let Some(dot) = dots.get(file.path.as_str()) else {
                        continue;
                    };
                    place.insert(FieldLight {
                        dot: *dot,
                        path: file.path.clone(),
                        uncommitted: vec![],
                        is_new: false,
                        is_folder: file.path.ends_with('/'),
                    })
                }
            };
            let last = light.uncommitted.last();
            if last.is_some_and(|last| last.worktree_id == worktree_id) {
                continue;
            }
            light.uncommitted.push(FieldUncommitted {
                worktree_id: worktree_id.to_string(),
                changed_at_ms: file.changed_at_ms,
            });
            stands.entry(&file.path).or_default().add(file.change);
        }
    }
    let mut lights: Vec<_> = lit.into_values().collect();
    for light in &mut lights {
        light.is_new = stands.get(light.path.as_str()).is_some_and(|standing| {
            standing.edited == 0 && tracked.worktrees_tracking(&light.path) <= standing.added
        });
        light
            .uncommitted
            .sort_by_key(|file| std::cmp::Reverse(file.changed_at_ms));
    }
    lights.sort_by(|a, b| {
        changed_last(b)
            .cmp(&changed_last(a))
            .then_with(|| a.path.cmp(&b.path))
    });
    let more = u32::try_from(lights.len().saturating_sub(LIT_MOST)).unwrap_or(u32::MAX);
    lights.truncate(LIT_MOST);
    LitFiles {
        lights,
        more,
        left_out,
    }
}

/// In how many worktrees a file stands as added, and in how many as edited: one that some worktree
/// tracks and has not added is in a commit.
#[derive(Default)]
struct Standing {
    added: u32,
    edited: u32,
}

impl Standing {
    fn add(&mut self, change: Change) {
        match change {
            Change::Added => self.added += 1,
            Change::Edited => self.edited += 1,
            Change::Untracked | Change::Removed => {}
        }
    }
}

fn changed_last(light: &FieldLight) -> Option<i64> {
    light
        .uncommitted
        .first()
        .and_then(|file| file.changed_at_ms)
}

/// The lights of the last answers of one generation, each with the serial it changed at.
#[derive(Default)]
pub(super) struct Lit {
    /// The oldest serial an answer can still build on; 0 before the first.
    first_serial: u64,
    serial: u64,
    held: HashMap<String, (u64, FieldLight)>,
    gone: Vec<(u64, String)>,
}

pub(super) struct Changes {
    pub(super) serial: u64,
    pub(super) whole: bool,
    pub(super) lights: Vec<FieldLight>,
    pub(super) gone: Vec<String>,
}

impl Lit {
    /// Takes the files lit `now`, newest change first, and answers those that changed after `since`.
    pub(super) fn changes_since(&mut self, since: Option<u64>, now: Vec<FieldLight>) -> Changes {
        self.take(&now);
        let since = since.filter(|since| (self.first_serial..=self.serial).contains(since));
        let changed_after = |serial: u64| since.is_none_or(|since| serial > since);
        let lights = now
            .into_iter()
            .filter(|light| {
                self.held
                    .get(&light.path)
                    .is_some_and(|(serial, _)| changed_after(*serial))
            })
            .collect();
        let gone = self
            .gone
            .iter()
            .filter(|(serial, _)| since.is_some() && changed_after(*serial))
            .map(|(_, path)| path.clone())
            .collect();
        if self.gone.len() > LIT_MOST {
            self.gone.clear();
            self.first_serial = self.serial;
        }
        Changes {
            serial: self.serial,
            whole: since.is_none(),
            lights,
            gone,
        }
    }

    fn take(&mut self, now: &[FieldLight]) {
        let next = LAST_SERIAL.fetch_add(1, Ordering::Relaxed) + 1;
        if self.first_serial == 0 {
            self.first_serial = next;
            self.serial = next;
        }
        for light in now {
            if self
                .held
                .get(&light.path)
                .is_none_or(|(_, held)| held != light)
            {
                self.held.insert(light.path.clone(), (next, light.clone()));
                self.serial = next;
            }
        }
        let lit: HashSet<&str> = now.iter().map(|light| light.path.as_str()).collect();
        self.gone.retain(|(_, path)| !lit.contains(path.as_str()));
        for (path, _) in self.held.extract_if(|path, _| !lit.contains(path.as_str())) {
            self.gone.push((next, path));
            self.serial = next;
        }
    }
}
