//! Which files are lit, by whom and since when: a join in memory of the files steps opened and the
//! uncommitted lists, and what of it changed since the page's last ask.

use std::collections::{HashMap, HashSet, hash_map::Entry};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use super::{FieldLight, FieldLightHand, FieldUncommitted};
use crate::work_status::activity::uncommitted::{Change, Uncommitted};
use crate::work_status::step_trail::{HandKey, OpenedFile};
use crate::work_status::tracked_files::{Act, TrackedFiles};

/// The most files lit at once, those with the newest act.
const LIT_MOST: usize = 2000;

/// Never used twice in an app run, so a serial from a field forgotten since asks for the whole.
static LAST_SERIAL: AtomicU64 = AtomicU64::new(0);

pub(super) struct LitFiles {
    /// Newest act first.
    pub(super) lights: Vec<FieldLight>,
    /// Lit files past `LIT_MOST`.
    pub(super) more: u32,
    pub(super) left_out: Vec<String>,
}

/// O(opened + uncommitted + lit log lit).
pub(super) fn lit_files<'a>(
    dots: &'a HashMap<Arc<str>, u32>,
    tracked: &TrackedFiles,
    opened: &'a [OpenedFile],
    uncommitted: impl Iterator<Item = (&'a str, &'a Uncommitted)>,
) -> LitFiles {
    let mut lit: HashMap<&str, FieldLight> = HashMap::new();
    let mut left_out = Vec::new();
    let light_of = |path: &str| {
        Some(FieldLight {
            dot: *dots.get(path)?,
            path: path.to_string(),
            hands: vec![],
            uncommitted: vec![],
            is_new: false,
            is_folder: path.ends_with('/'),
        })
    };
    let mut light = |path: &'a str, add: &mut dyn FnMut(&mut FieldLight)| match lit.entry(path) {
        Entry::Occupied(mut held) => add(held.get_mut()),
        Entry::Vacant(place) => {
            if let Some(light) = light_of(path) {
                add(place.insert(light));
            }
        }
    };
    let mut stands: HashMap<&str, Standing> = HashMap::new();
    for file in opened {
        light(&file.path, &mut |light| add_act(light, file));
    }
    for (worktree_id, list) in uncommitted {
        let Uncommitted::Files(files) = list else {
            left_out.push(worktree_id.to_string());
            continue;
        };
        for file in files.iter().filter(|file| file.change != Change::Removed) {
            light(&file.path, &mut |light| {
                let last = light.uncommitted.last();
                if last.is_some_and(|last| last.worktree_id == worktree_id) {
                    return;
                }
                light.uncommitted.push(FieldUncommitted {
                    worktree_id: worktree_id.to_string(),
                    changed_at_ms: file.changed_at_ms,
                });
                stands.entry(&file.path).or_default().add(file.change);
            });
        }
    }
    let mut lights: Vec<_> = lit.into_values().collect();
    for light in &mut lights {
        light.is_new = stands.get(light.path.as_str()).is_some_and(|standing| {
            standing.edited == 0 && tracked.worktrees_tracking(&light.path) <= standing.added
        });
        light
            .hands
            .sort_by_key(|hand| std::cmp::Reverse(newest_of(hand)));
        light
            .uncommitted
            .sort_by_key(|file| std::cmp::Reverse(file.changed_at_ms));
    }
    lights.sort_by(|a, b| {
        newest_act(b)
            .cmp(&newest_act(a))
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

fn add_act(light: &mut FieldLight, file: &OpenedFile) {
    let key = HandKey {
        pid: file.pid,
        subagent: file.subagent,
    };
    let index = light
        .hands
        .iter()
        .position(|hand| hand.hand == key)
        .unwrap_or_else(|| {
            light.hands.push(FieldLightHand {
                hand: key,
                read_at_ms: None,
                changed_at_ms: None,
            });
            light.hands.len() - 1
        });
    if let Some(hand) = light.hands.get_mut(index) {
        let at = match file.act {
            Act::Read => &mut hand.read_at_ms,
            Act::Change => &mut hand.changed_at_ms,
        };
        *at = (*at).max(Some(file.at_ms));
    }
}

fn newest_of(hand: &FieldLightHand) -> Option<i64> {
    hand.read_at_ms.max(hand.changed_at_ms)
}

fn newest_act(light: &FieldLight) -> Option<i64> {
    let by_hands = light.hands.first().and_then(newest_of);
    let uncommitted = light
        .uncommitted
        .first()
        .and_then(|file| file.changed_at_ms);
    by_hands.max(uncommitted)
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
    /// Takes the files lit `now`, newest act first, and answers those that changed after `since`.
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
