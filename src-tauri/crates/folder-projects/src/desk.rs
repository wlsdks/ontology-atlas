//! The one folder being looked through, and the one whose projects are open. A look runs on a thread
//! of its own, which nothing waits for: a page asks for what is new, and a quit leaves it behind. To
//! look through another folder changes nothing of what is open.

use std::collections::HashSet;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};

use atlas_contract::wire;
use confined_files::{StoredError, prune_set_aside, remove_left_temporaries};

use crate::answer::Look;
use crate::kept::{Followed, KeptFolder, Sighting, change, forget, kept_folders, kept_of};
use crate::look::{Alone, Looked, Looking, Standing, look_alone, look_in, standing};
use crate::opened::{NotOpened, OpenState, OpenedSeen};

/// What the desk asks of the app.
#[derive(Clone, Copy)]
pub struct Needs {
    /// Where the person's own folder is.
    pub home: fn() -> Option<PathBuf>,
    /// Lets Atlas open the projects at these places, now and after a restart, and nothing around them.
    /// It answers those it let: not one that is gone, a link, or a folder no picker accepts.
    pub allow: fn(&[PathBuf]) -> Vec<PathBuf>,
}

#[derive(Clone)]
pub struct Desk {
    held: Arc<Mutex<Held>>,
    needs: Needs,
    file: Arc<OnceLock<PathBuf>>,
    turn: Arc<Mutex<()>>,
}

#[derive(Default)]
struct Held {
    folder: Option<PathBuf>,
    /// Grows with every answer and every new look, so an older one is never taken for a newer.
    number: u32,
    looked: Option<Looked>,
    is_over: bool,
    is_stopped: Arc<AtomicBool>,
    /// What the person added to this look, and what they had added before.
    by_hand: Vec<Alone>,
    /// The choice of before, whose ticks the look shows.
    kept: Option<KeptFolder>,

    open: Option<OpenState>,
    open_number: u32,
}

/// See [`Desk::opened_from`].
#[derive(Debug, PartialEq, Eq)]
pub struct OpenedFrom {
    pub projects: Vec<PathBuf>,
    /// Open in another picked folder.
    pub elsewhere: Vec<PathBuf>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Seen {
    /// What the next question names, to hear only what is newer.
    pub number: u32,
    /// `null` where nothing newer is known.
    pub look: Option<Look>,
    pub is_over: bool,
}

impl Desk {
    pub fn new(needs: Needs) -> Self {
        Self {
            held: Arc::default(),
            needs,
            file: Arc::default(),
            turn: Arc::default(),
        }
    }

    /// Keeps the choices in `folder` from here on. Without this call each lasts until Atlas quits.
    pub fn keep_in(&self, folder: &Path) {
        let now = SystemTime::now();
        prune_set_aside(folder, now);
        remove_left_temporaries(folder, now);
        let _ = self.file.set(folder.join("chosen-projects.json"));
    }

    /// Looks through `folder` in place of the one before.
    pub fn begin(&self, folder: &Path) {
        self.look(folder, self.kept(folder));
    }

    fn look(&self, folder: &Path, kept: Option<KeptFolder>) {
        let is_stopped = Arc::new(AtomicBool::new(false));
        let looking = Looking {
            folder: folder.to_path_buf(),
            home: (self.needs.home)(),
            now_ms: now_ms(),
            is_stopped: Arc::clone(&is_stopped),
            is_chosen_before: kept.is_some(),
        };
        let added: Vec<PathBuf> = (kept.iter())
            .flat_map(KeptFolder::added_by_hand)
            .map(Path::to_path_buf)
            .collect();
        {
            let mut held = self.held();
            held.is_stopped.store(true, Ordering::Relaxed);
            held.folder = Some(folder.to_path_buf());
            held.number += 1;
            held.looked = None;
            held.is_over = false;
            held.is_stopped = is_stopped;
            held.by_hand.clear();
            held.kept = kept;
        }
        let desk = self.clone();
        std::thread::spawn(move || {
            for place in added {
                if let Some(one) = look_alone(&place, &looking.folder, looking.now_ms) {
                    desk.of_look(&looking.is_stopped, |held| held.by_hand.push(one));
                }
            }
            let last = look_in(&looking, &mut |looked| {
                desk.of_look(&looking.is_stopped, |held| {
                    held.looked = Some(looked.clone());
                });
            });
            desk.follow(&looking.folder, &last);
            desk.of_look(&looking.is_stopped, |held| {
                held.looked = Some(last);
                held.is_over = true;
                // It is looked at no more, which a page that shows it waits for.
                if held.open_folder() == held.folder.as_deref() {
                    held.open_number += 1;
                }
            });
        });
    }

    /// Looks through the same folder again, as after the system was told to allow it; nothing where
    /// none was picked.
    pub fn begin_again(&self) {
        let folder = self.held().folder.clone();
        if let Some(folder) = &folder {
            self.begin(folder);
        }
    }

    /// Ends the look with what it has; its last answer is still told.
    pub fn stop(&self) {
        self.held().is_stopped.store(true, Ordering::Relaxed);
    }

    /// What is newer than the answer `after`.
    pub fn seen(&self, after: u32) -> Seen {
        let held = self.held();
        Seen {
            number: held.number,
            look: (held.number > after).then(|| held.told()).flatten(),
            is_over: held.is_over,
        }
    }

    /// Adds a project the look did not find, at the real place the person picked, and answers how the
    /// list names it. `None` where no folder is being looked through, or none stands there.
    pub fn add(&self, place: &Path) -> Option<String> {
        let (folder, is_stopped, is_listed) = {
            let held = self.held();
            let is_listed = held.sightings().any(|one| one.path == place);
            (
                held.folder.clone()?,
                Arc::clone(&held.is_stopped),
                is_listed,
            )
        };
        if !is_listed {
            let one = look_alone(place, &folder, now_ms())?;
            self.of_look(&is_stopped, |held| {
                if !held
                    .sightings()
                    .any(|other| other.path == one.sighting.path)
                {
                    held.by_hand.push(one);
                }
            });
        }
        Some(place.to_string_lossy().into_owned())
    }

    /// Opens exactly `chosen` of the projects that were shown. One that was not shown, as it is gone,
    /// stays in the choice.
    pub fn open(&self, chosen: &HashSet<PathBuf>) -> Result<(), NotOpened> {
        let _turn = self.turn();
        let (folder, seen, is_whole) = {
            let held = self.held();
            let folder = held.folder.clone().ok_or(NotOpened::NotListed)?;
            let seen: Vec<Sighting> = held.sightings().cloned().collect();
            let is_whole = held.is_over && held.looked.as_ref().is_some_and(|one| one.is_whole);
            (folder, seen, is_whole)
        };
        let listed: HashSet<&PathBuf> = seen.iter().map(|one| &one.path).collect();
        if chosen.is_empty() || !chosen.iter().all(|path| listed.contains(path)) {
            return Err(NotOpened::NotListed);
        }
        let gone = self.gone_of(chosen.iter().cloned(), &folder);
        if gone.len() == chosen.len() {
            return Err(NotOpened::AllGone);
        }
        self.put(&folder, |open| {
            open.kept.choose(chosen, &seen, is_whole);
            open.gone.clone_from(&gone);
            open.followed = Followed::default();
        });
        Ok(())
    }

    /// Opens what was open in `folder`, without a question, and looks behind the person for what moved
    /// and what is new.
    pub fn reopen(&self, folder: &Path) -> Result<(), NotOpened> {
        let _turn = self.turn();
        let kept = self
            .kept(folder)
            .filter(|kept| kept.open().next().is_some());
        let kept = kept.ok_or(NotOpened::NotChosenBefore)?;
        let gone = self.gone_of(kept.open().map(Path::to_path_buf), folder);
        let open = OpenState {
            kept: kept.clone(),
            gone,
            followed: Followed::default(),
            is_kept: true,
        };
        self.held().show(open);
        self.look(folder, Some(kept));
        Ok(())
    }

    /// As [`Self::reopen`], of a folder the page remembers by its name, on a thread of its own. What is
    /// open then has a new number, and is what it was where no choice is kept for `folder`.
    pub fn begin_reopening(&self, folder: PathBuf) {
        let desk = self.clone();
        std::thread::spawn(move || {
            if desk.reopen(&folder).is_err() {
                desk.held().open_number += 1;
            }
        });
    }

    /// Opens or closes one project of the open folder. A new one that is closed is told no more.
    pub fn set_open(&self, path: &str, is_open: bool) -> Result<(), NotOpened> {
        let path = Path::new(path);
        let _turn = self.turn();
        let mut open = self.open_state()?;
        let new = open.take_new(path);
        if new.is_none() && open.kept.find(path).is_none() {
            return Err(NotOpened::NotListed);
        }
        let folder = open.kept.folder.clone();
        if is_open && !self.gone_of([path.to_path_buf()], &folder).is_empty() {
            return Err(NotOpened::AllGone);
        }
        self.put(&folder, |open| {
            open.take_new(path);
            open.kept.learn(new.as_slice());
            if let Some(project) = open.kept.find(path) {
                project.set_open(is_open);
            }
            open.gone.remove(path);
        });
        Ok(())
    }

    /// The person showed where the project of `path` stands now, at the real place `to`.
    pub fn found_at(&self, path: &str, to: &Path) -> Result<(), NotOpened> {
        let path = Path::new(path);
        let _turn = self.turn();
        let mut open = self.open_state()?;
        if open.kept.find(path).is_none() {
            return Err(NotOpened::NotListed);
        }
        if open.kept.is_open(to) {
            return Err(NotOpened::ListedAlready);
        }
        let folder = open.kept.folder.clone();
        let one = look_alone(to, &folder, now_ms()).ok_or(NotOpened::AllGone)?;
        if !self.gone_of([to.to_path_buf()], &folder).is_empty() {
            return Err(NotOpened::AllGone);
        }
        self.put(&folder, |open| {
            open.take_new(to);
            // Known as a project of its own that is closed: it is this one.
            open.kept.projects.retain(|one| one.path != to);
            if let Some(project) = open.kept.find(path) {
                project.stands_at(&one.sighting);
            }
            open.gone.remove(path);
        });
        Ok(())
    }

    /// What was ever opened from `folder`; `None` where no choice is kept for it.
    pub fn opened_from(&self, folder: &Path) -> io::Result<Option<OpenedFrom>> {
        let mut folders = match self.file.get() {
            Some(file) => kept_folders(file)?,
            None => Vec::new(),
        };
        // One that could not be written is known here alone.
        let unsaved = self.open_state().ok().filter(|open| !open.is_kept);
        if let Some(open) = unsaved {
            folders.retain(|one| one.folder != open.kept.folder);
            folders.push(open.kept);
        }
        if folders.iter().all(|one| one.folder != folder) {
            return Ok(None);
        }
        let (this, others): (Vec<_>, Vec<_>) =
            (folders.into_iter()).partition(|one| one.folder == folder);
        let projects = this.iter().flat_map(KeptFolder::ever_opened);
        let elsewhere = others.iter().flat_map(KeptFolder::open);
        Ok(Some(OpenedFrom {
            projects: projects.map(Path::to_path_buf).collect(),
            elsewhere: elsewhere.map(Path::to_path_buf).collect(),
        }))
    }

    /// Drops the choice in `folder`, or every choice, on the disk and here.
    pub fn forget(&self, folder: Option<&Path>) -> Result<(), StoredError> {
        let _turn = self.turn();
        if let Some(file) = self.file.get() {
            forget(file, folder)?;
        }
        let mut held = self.held();
        let is_dropped = |one: &KeptFolder| folder.is_none_or(|folder| one.folder == folder);
        held.kept.take_if(|kept| is_dropped(kept));
        if held.open.take_if(|open| is_dropped(&open.kept)).is_some() {
            held.open_number += 1;
        }
        Ok(())
    }

    pub fn looked_through(&self) -> Result<PathBuf, NotOpened> {
        self.held().folder.clone().ok_or(NotOpened::NotListed)
    }

    pub fn open_folder(&self) -> Result<PathBuf, NotOpened> {
        self.open_state().map(|open| open.kept.folder)
    }

    /// What is newer than the answer `after` of the folder that is open.
    pub fn opened(&self, after: u32) -> OpenedSeen {
        let held = self.held();
        let newer = held.open.as_ref().filter(|_| held.open_number > after);
        OpenedSeen {
            number: held.open_number,
            opened: newer.map(|open| {
                let is_looked_at = held.folder.as_ref() == Some(&open.kept.folder);
                open.told(is_looked_at && !held.is_over)
            }),
        }
    }

    /// Follows what moved in the open folder, once a look through it has ended.
    fn follow(&self, folder: &Path, looked: &Looked) {
        let is_open_folder = |open: &OpenState| open.kept.folder == folder;
        let Ok(open) = self.open_state() else { return };
        if !is_open_folder(&open) {
            return;
        }
        let places = open.kept.projects.iter().map(|one| one.path.clone());
        // Before the turn, as a disk may take its time. One that gives no answer keeps its projects:
        // they are shown as gone, and another place is not taken for theirs.
        let standing = standing(places.collect(), folder);
        let _turn = self.turn();
        if !self.open_state().is_ok_and(|open| is_open_folder(&open)) {
            return;
        }
        self.put(folder, |open| {
            let is_there = |path: &Path| standing.get(path) != Some(&Standing::Gone);
            let kept = &mut open.kept;
            open.followed = kept.follow(&looked.sightings, looked.is_whole, is_there);
        });
        let Ok(mut open) = self.open_state() else {
            return;
        };
        open.gone = self.gone_of(open.kept.open().map(Path::to_path_buf), folder);
        self.held().show(open);
    }

    /// Changes the choice in `folder`, on the disk and here. One that cannot be written lasts until
    /// Atlas quits, and the page says so.
    fn put(&self, folder: &Path, to: impl Fn(&mut OpenState)) {
        let before = self.open_state().ok();
        let before = before.filter(|open| open.kept.folder == folder);
        let changed = |kept: KeptFolder| {
            let mut open = before.clone().unwrap_or_else(|| OpenState::of(folder));
            open.kept = kept;
            to(&mut open);
            open
        };
        let mut open = None;
        let saved = self.file.get().map(|file| {
            change(file, folder, |kept| {
                let after = changed(kept.clone());
                *kept = after.kept.clone();
                open = Some(after);
            })
        });
        let is_kept = match saved {
            Some(Ok(())) => true,
            Some(Err(why)) => {
                log::error!("the choice of projects is not kept: {why}");
                false
            }
            None => false,
        };
        let mut open = match open {
            Some(open) if is_kept => open,
            _ => {
                let kept = before.as_ref().map(|open| open.kept.clone());
                changed(kept.unwrap_or_else(|| KeptFolder::of(folder)))
            }
        };
        open.is_kept = is_kept;
        self.held().show(open);
    }

    /// Those of `paths`, of the choice in `folder`, that are gone or that Atlas may not open. A disk that
    /// hangs is asked by [`standing`], which waits for no answer.
    fn gone_of(&self, paths: impl IntoIterator<Item = PathBuf>, folder: &Path) -> HashSet<PathBuf> {
        let (mut there, mut gone) = (Vec::new(), HashSet::new());
        for (path, stands) in standing(paths.into_iter().collect(), folder) {
            if stands == Standing::There {
                there.push(path);
            } else {
                gone.insert(path);
            }
        }
        let allowed: HashSet<PathBuf> = (self.needs.allow)(&there).into_iter().collect();
        gone.extend(there.into_iter().filter(|path| !allowed.contains(path)));
        gone
    }

    fn open_state(&self) -> Result<OpenState, NotOpened> {
        self.held().open.clone().ok_or(NotOpened::NotChosenBefore)
    }

    fn kept(&self, folder: &Path) -> Option<KeptFolder> {
        kept_of(self.file.get()?, folder)
    }

    /// Lets one change of the open choice end before the next begins.
    fn turn(&self) -> MutexGuard<'_, ()> {
        self.turn.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Nothing from a look that another took the place of.
    fn of_look(&self, is_stopped: &Arc<AtomicBool>, change: impl FnOnce(&mut Held)) {
        let mut held = self.held();
        if Arc::ptr_eq(&held.is_stopped, is_stopped) {
            held.number += 1;
            change(&mut held);
        }
    }

    fn held(&self) -> MutexGuard<'_, Held> {
        self.held.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Held {
    fn show(&mut self, open: OpenState) {
        self.open_number += 1;
        self.open = Some(open);
    }

    fn open_folder(&self) -> Option<&Path> {
        self.open.as_ref().map(|open| &*open.kept.folder)
    }

    /// What the look found, then what was added by hand.
    fn sightings(&self) -> impl Iterator<Item = &Sighting> {
        let looked = self.looked.iter().flat_map(|looked| &looked.sightings);
        looked.chain(self.by_hand.iter().map(|one| &one.sighting))
    }

    /// The look with what was added by hand, ticked as the choice of before.
    fn told(&self) -> Option<Look> {
        let looked = self.looked.as_ref()?;
        let (Look::Several { found } | Look::Nothing { found }) = &looked.look else {
            return Some(looked.look.clone());
        };
        let mut found = found.clone();
        let listed: HashSet<&Path> = looked.sightings.iter().map(|one| &*one.path).collect();
        let added = self
            .by_hand
            .iter()
            .filter(|one| !listed.contains(&*one.sighting.path));
        found.projects.extend(added.map(|one| one.project.clone()));
        if let Some(kept) = &self.kept {
            let open: HashSet<&Path> = kept.open().collect();
            for project in &mut found.projects {
                project.is_ticked = open.contains(Path::new(&project.path));
            }
        }
        Some(Look::of(found))
    }
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|since| i64::try_from(since.as_millis()).ok())
        .unwrap_or_default()
}
