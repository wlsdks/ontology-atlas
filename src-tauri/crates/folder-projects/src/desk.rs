//! The one folder being looked through, and the one whose projects are open. A look runs on a thread
//! of its own, which nothing waits for: a page asks for what is new, and a quit leaves it behind. To
//! look through another folder changes nothing of what is open.

use std::cell::RefCell;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use atlas_contract::wire;
use confined_files::{VaultRoot, is_within, prune_set_aside, real_path, remove_left_temporaries};

use crate::answer::{Ended, Look, Stage};
use crate::asking::Asker;
use crate::choices::{Choices, Start};
use crate::kept::{Followed, KeptFolder, Sighting};
use crate::look::{Alone, Looked, Looking, Unopened, look_alone, look_in};
use crate::opened::{NotOpened, OpenState, OpenedSeen};
use crate::standing::{Standing, ask, standing};

/// How long a launch waits for the disks its projects are on: past one that hangs. A project whose
/// answer comes later is let open then.
const LAUNCH_WAITS: Duration = Duration::from_secs(3);

/// What the desk asks of the app.
#[derive(Clone, Copy)]
pub struct Needs {
    /// Where the person's own folder is.
    pub home: fn() -> Option<PathBuf>,
    /// Whether a project at this place may be opened: a folder itself, no link, and one that a picker
    /// accepts. It asks the disk, so it is asked on a thread that can be left behind.
    pub may_open: fn(&Path) -> bool,
    /// Lets Atlas open the projects at these places until it quits, and nothing around them. It asks no
    /// disk that a project is on.
    pub allow: fn(&[PathBuf]),
    /// Lets Atlas open the folder at this place as one until it quits, as after the system's panel.
    pub allow_as_one: fn(&Path),
    /// Opens a folder that Atlas may read, to read in it alone.
    pub open: fn(&Path) -> Option<VaultRoot>,
}

#[derive(Clone)]
pub struct Desk {
    held: Arc<Mutex<Held>>,
    needs: Needs,
    choices: Arc<Choices>,
    /// Held while a choice changes. No disk that a project is on is asked under it, as one that hangs
    /// would hold up every other change.
    turn: Arc<Mutex<()>>,
}

#[derive(Default)]
struct Held {
    folder: Option<PathBuf>,
    /// The person named it in the system's panel, and not the page by a name it remembers.
    is_picked: bool,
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
    /// Grows with every folder in front that is asked about: of two, the later one is answered.
    reopening: u32,
    /// Where the person showed that a lost project stands, by the place it was lost from.
    shown: Option<(PathBuf, Sighting)>,
}

/// What stood when the page asked for the choice of the folder in front.
struct Asked {
    reopening: u32,
    open_number: u32,
    look: Arc<AtomicBool>,
}

impl Asked {
    fn of(held: &Held) -> Self {
        Self {
            reopening: held.reopening,
            open_number: held.open_number,
            look: Arc::clone(&held.is_stopped),
        }
    }

    fn still_stands(&self, held: &Held) -> bool {
        self.reopening == held.reopening
            && self.open_number == held.open_number
            && Arc::ptr_eq(&self.look, &held.is_stopped)
    }
}

/// What a folder that leaves the list takes with it.
#[derive(Debug, PartialEq, Eq)]
pub struct Leaving {
    /// Ever opened from it; `None` where no choice is kept for it.
    pub projects: Option<Vec<PathBuf>>,
    /// Where they stood before they moved.
    pub former: Vec<PathBuf>,
    /// Ever opened from another picked folder, which Atlas may open still.
    pub elsewhere: Vec<PathBuf>,
    /// The other picked folders, which are not granted themselves; `None` where the record cannot tell.
    pub other_folders: Option<Vec<PathBuf>>,
}

/// One picked folder of several projects, as its choice grants them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Chosen {
    pub folder: PathBuf,
    /// Those that open with it.
    pub open: Vec<PathBuf>,
    /// Ever opened from it.
    pub projects: Vec<PathBuf>,
    /// Where they stood before they moved.
    pub former: Vec<PathBuf>,
    /// Of those that open with it, from where to where each moved.
    pub moved: Vec<(PathBuf, PathBuf)>,
}

/// Why a choice was not dropped.
#[derive(Debug)]
pub enum NotForgotten {
    /// A newer Atlas wrote the record, and the choice is in it.
    HeldByNewer,
    NotStored(String),
    /// What the app was to take with it could not be taken, as it says.
    NotTaken(String),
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
            choices: Arc::default(),
            turn: Arc::default(),
        }
    }

    /// Keeps the choices in `folder` from here on, and lets Atlas open what was opened before. Without
    /// this call each choice lasts until Atlas quits.
    pub fn keep_in(&self, folder: &Path) {
        let now = SystemTime::now();
        prune_set_aside(folder, now);
        remove_left_temporaries(folder, now);
        self.choices.keep_in(folder.join("chosen-projects.json"));
        let folders = self.choices.all().unwrap_or_else(|why| {
            log::error!("the choices of projects could not be read: {why}");
            Vec::new()
        });
        let opened = |one: KeptFolder| {
            let opened = one.ever_opened().map(Path::to_path_buf).collect();
            (one.folder, opened)
        };
        let answers = ask(folders.into_iter().map(opened), self.needs.may_open);
        let ends = Instant::now() + LAUNCH_WAITS;
        let mut there = Vec::new();
        let is_all_told = loop {
            match answers.recv_timeout(ends.saturating_duration_since(Instant::now())) {
                Ok((place, Standing::There)) => there.push(place),
                Ok(_) => {}
                Err(why) => break why == RecvTimeoutError::Disconnected,
            }
        };
        (self.needs.allow)(&there);
        if !is_all_told {
            let desk = self.clone();
            std::thread::spawn(move || desk.allow_late(&answers));
        }
    }

    fn allow_late(&self, answers: &Receiver<(PathBuf, Standing)>) {
        let there = answers.iter().filter(|(_, is)| *is == Standing::There);
        for (place, _) in there {
            let _turn = self.turn();
            // Its folder may have left the list since.
            let folders = self.choices.all().unwrap_or_default();
            let mut folders = folders
                .iter()
                .filter_map(|one| self.choices.of(&one.folder));
            if folders.any(|one| one.ever_opened().any(|opened| opened == place)) {
                (self.needs.allow)(&[place]);
            }
        }
    }

    /// Looks through `folder` in place of the one before.
    pub fn begin(&self, folder: &Path) {
        self.look(folder, self.choices.of(folder), true);
    }

    fn look(&self, folder: &Path, kept: Option<KeptFolder>, is_picked: bool) {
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
            let was_looked_at = held.is_open_looked_at();
            held.end_look();
            held.folder = Some(folder.to_path_buf());
            held.is_picked = is_picked;
            held.is_over = false;
            held.is_stopped = is_stopped;
            held.kept = kept;
            held.open_number += u32::from(held.is_open_looked_at() != was_looked_at);
        }
        let desk = self.clone();
        std::thread::spawn(move || {
            let mut asker = Asker::new(Arc::new(Unopened), Arc::clone(&looking.is_stopped));
            for place in added {
                if let Some(one) = look_alone(&mut asker, &place, &looking.folder, looking.now_ms) {
                    desk.of_look(&looking.is_stopped, |held| held.by_hand.push(one));
                }
            }
            let last = look_in(&looking, &mut |looked| {
                desk.of_look(&looking.is_stopped, |held| {
                    held.looked = Some(looked.clone());
                });
            });
            desk.follow(&looking, &last);
            desk.of_look(&looking.is_stopped, |held| {
                held.looked = Some(last);
                held.open_number += u32::from(held.is_open_looked_at());
                held.is_over = true;
            });
        });
    }

    /// Looks through the same folder again, as after the system was told to allow it; nothing where
    /// none was picked.
    pub fn begin_again(&self) {
        let (folder, is_picked) = {
            let held = self.held();
            (held.folder.clone(), held.is_picked)
        };
        if let Some(folder) = &folder {
            self.look(folder, self.choices.of(folder), is_picked);
        }
    }

    /// Looks through the folder that is open, whichever was picked last, so that the person chooses from
    /// it anew; nothing where none is.
    pub fn begin_choosing(&self) {
        let Ok(open) = self.open_state() else { return };
        let folder = open.kept.folder.clone();
        let is_looked_through = {
            let held = self.held();
            let is_looking = !held.is_over && !held.is_stopped.load(Ordering::Relaxed);
            is_looking && !held.is_picked && held.folder.as_ref() == Some(&folder)
        };
        // A second press waits for the look of the first.
        if !is_looked_through {
            self.look(&folder, Some(open.kept), false);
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
    /// list names it.
    pub fn add(&self, place: &Path) -> Result<String, NotOpened> {
        let (folder, is_stopped, is_listed) = {
            let held = self.held();
            let is_listed = held.sightings().any(|one| one.path == place);
            let folder = held.folder.clone().ok_or(NotOpened::NotListed)?;
            (folder, Arc::clone(&held.is_stopped), is_listed)
        };
        if !is_listed {
            let one = alone(place, &folder)?;
            self.of_look(&is_stopped, |held| {
                if !held
                    .sightings()
                    .any(|other| other.path == one.sighting.path)
                {
                    held.by_hand.push(one);
                }
            });
        }
        Ok(place.to_string_lossy().into_owned())
    }

    /// Lets Atlas open what the look told as one: the picked folder, or the one project in or around it.
    /// A folder of several is opened by its projects alone.
    pub fn allow_as_one(&self) -> Result<PathBuf, NotOpened> {
        let place = self.held().as_one().ok_or(NotOpened::NotListed)?;
        if !(self.needs.may_open)(&place) {
            return Err(NotOpened::AllGone);
        }
        (self.needs.allow_as_one)(&place);
        Ok(place)
    }

    /// Opens exactly `chosen` of the projects that were shown. One that was not shown, as it is gone,
    /// stays in the choice.
    pub fn open(&self, chosen: &HashSet<PathBuf>) -> Result<(), NotOpened> {
        let (folder, seen, sight) = {
            let held = self.held();
            let folder = held.folder.clone().ok_or(NotOpened::NotListed)?;
            let seen: Vec<Sighting> = held.sightings().cloned().collect();
            let looked = held.looked.as_ref().filter(|_| held.is_over);
            (folder, seen, looked.map_or_default(|one| one.sight))
        };
        let listed: HashSet<&PathBuf> = seen.iter().map(|one| &one.path).collect();
        if chosen.is_empty() || !chosen.iter().all(|path| listed.contains(path)) {
            return Err(NotOpened::NotListed);
        }
        let mut places = chosen.clone();
        let kept = self.choices.of(&folder);
        let not_shown = kept.iter().flat_map(KeptFolder::open);
        places.extend(not_shown.map(Path::to_path_buf));
        let there = self.there_of(places, &folder);
        if chosen.is_disjoint(&there) {
            return Err(NotOpened::AllGone);
        }
        let _turn = self.turn();
        if self.looked_through()? != folder {
            return Err(NotOpened::NotListed);
        }
        self.put(&folder, Start::Anew, &there, |kept| {
            kept.choose(chosen, &seen, sight);
            Ok(())
        })?;
        Ok(())
    }

    /// Opens what was open in `folder`, which the person picked again, without a question, and looks
    /// behind them for what moved and what is new.
    pub fn reopen(&self, folder: &Path) -> Result<(), NotOpened> {
        self.reopen_as(folder, None)
    }

    /// `asked` is what stood when the page asked, or `None` where the person did.
    fn reopen_as(&self, folder: &Path, asked: Option<&Asked>) -> Result<(), NotOpened> {
        let before = self.chosen_in(folder)?;
        let there = self.there_of(before.open().map(Path::to_path_buf), folder);
        let _turn = self.turn();
        // The disk took its time, and what the person picked or opened meanwhile stands.
        if asked.is_some_and(|asked| !asked.still_stands(&self.held())) {
            return Err(NotOpened::NotChosenBefore);
        }
        let kept = self.chosen_in(folder)?;
        let is_kept = self.choices.is_saved(folder);
        self.show(kept.clone(), &there, Followed::default(), is_kept);
        self.look(folder, Some(kept), asked.is_none());
        Ok(())
    }

    fn chosen_in(&self, folder: &Path) -> Result<KeptFolder, NotOpened> {
        let kept = self.choices.of(folder);
        let kept = kept.filter(|kept| kept.open().next().is_some());
        kept.ok_or(NotOpened::NotChosenBefore)
    }

    /// As [`Self::reopen`], of the folder whose choice has the project at `in_front`, or one around it,
    /// on a thread of its own. What is open then has a new number, and is what it was where no choice
    /// has it.
    pub fn begin_reopening(&self, in_front: PathBuf) {
        let desk = self.clone();
        let asked = {
            let mut held = self.held();
            held.reopening += 1;
            Asked::of(&held)
        };
        std::thread::spawn(move || {
            let folder = desk.choices.around(&in_front);
            let reopened = folder.map(|folder| desk.reopen_as(&folder, Some(&asked)));
            let mut held = desk.held();
            // A later question says itself when it is answered.
            if !matches!(reopened, Some(Ok(()))) && held.reopening == asked.reopening {
                held.open_number += 1;
            }
        });
    }

    /// Opens or closes one project of the open folder. A new one that is closed is told no more.
    pub fn set_open(&self, path: &str, is_open: bool) -> Result<(), NotOpened> {
        let path = Path::new(path);
        let open = self.open_state()?;
        let folder = open.kept.folder.clone();
        let mut there = self.there_elsewhere(&open);
        let is_there = is_open && !(self.there_of([path.to_path_buf()], &folder)).is_empty();
        let _turn = self.turn();
        let mut open = self.open_state()?;
        let new = open.take_new(path);
        if open.kept.folder != folder || new.is_none() && open.kept.find(path).is_none() {
            return Err(NotOpened::NotListed);
        }
        if is_open && !is_there {
            return Err(NotOpened::AllGone);
        }
        there.extend(open.there());
        there.extend(is_there.then(|| path.to_path_buf()));
        self.put(&folder, Start::Never, &there, |kept| {
            kept.learn(new.as_slice());
            let project = kept.find(path).ok_or(NotOpened::NotListed)?;
            project.set_open(is_open);
            Ok(())
        })
    }

    /// The person showed that the lost project of `path` stands at the real place `to`, which
    /// [`Self::follow_shown`] then takes.
    pub fn show_place(&self, path: &str, to: &Path) -> Result<(), NotOpened> {
        let path = Path::new(path);
        let open = self.open_state()?;
        open.is_lost(path)?;
        if open.kept.is_open(to) {
            return Err(NotOpened::ListedAlready);
        }
        let one = alone(to, &open.kept.folder)?;
        self.held().shown = Some((path.to_path_buf(), one.sighting));
        Ok(())
    }

    /// Takes the place the person showed last for the lost project of `path`.
    pub fn follow_shown(&self, path: &str) -> Result<(), NotOpened> {
        let path = Path::new(path);
        let shown = self.held().shown.clone();
        let (_, one) = shown
            .filter(|(lost, _)| lost == path)
            .ok_or(NotOpened::NotListed)?;
        let open = self.open_state()?;
        let folder = open.kept.folder.clone();
        let to = &one.path;
        let mut there = self.there_of([to.clone()], &folder);
        let is_there = !there.is_empty();
        there.extend(self.there_elsewhere(&open));
        let _turn = self.turn();
        let open = self.open_state()?;
        open.is_lost(path)?;
        if !is_there || open.kept.folder != folder {
            return Err(NotOpened::AllGone);
        }
        there.extend(open.there());
        self.put(&folder, Start::Never, &there, |kept| {
            if kept.is_open(to) {
                return Err(NotOpened::ListedAlready);
            }
            // Known as a project of its own that is closed: it is this one.
            kept.projects.retain(|other| other.path != *to);
            kept.find(path).ok_or(NotOpened::NotListed)?.stands_at(&one);
            Ok(())
        })?;
        self.held().shown = None;
        Ok(())
    }

    /// Every choice there is but one that leaves now, or `None` where the record cannot tell them all.
    pub fn chosen(&self) -> Option<Vec<Chosen>> {
        let is_all = self.choices.are_all_known().ok()?;
        let folders = is_all.then(|| self.choices.all().ok()).flatten()?;
        let stay = folders.into_iter();
        let stay = stay.filter(|one| !self.choices.is_leaving(&one.folder));
        let told = stay.map(|one| Chosen {
            open: one.open().map(Path::to_path_buf).collect(),
            projects: one.ever_opened().map(Path::to_path_buf).collect(),
            former: (one.projects.iter())
                .flat_map(|project| project.former.clone())
                .collect(),
            moved: (one.projects.iter().filter(|project| project.is_open))
                .flat_map(|project| {
                    project
                        .former
                        .iter()
                        .map(|from| (from.clone(), project.path.clone()))
                })
                .collect(),
            folder: one.folder,
        });
        Some(told.collect())
    }

    /// Drops the choice in `folder` once `take` took what leaves with it, which may wait for a disk.
    /// Nothing of the folder is opened or changed meanwhile, and every other choice may.
    pub fn forget(
        &self,
        folder: &Path,
        take: impl FnOnce(&Leaving) -> Result<(), String>,
    ) -> Result<(), NotForgotten> {
        self.refuse_newer(Some(folder))?;
        let _leaves = {
            // A change that had begun ends first.
            let _turn = self.turn();
            self.choices.leaves(Some(folder))
        };
        let (this, others): (Vec<_>, Vec<_>) = (self.choices.all().map_err(not_stored)?)
            .into_iter()
            .partition(|one| one.folder == folder);
        let opened = |folders: &[KeptFolder]| -> Vec<PathBuf> {
            let opened = folders.iter().flat_map(KeptFolder::ever_opened);
            opened.map(Path::to_path_buf).collect()
        };
        let are_all_known = self.choices.are_all_known().map_err(not_stored)?;
        let former = this.iter().flat_map(|one| &one.projects);
        let leaving = Leaving {
            projects: (!this.is_empty()).then(|| opened(&this)),
            former: former.flat_map(|one| one.former.clone()).collect(),
            elsewhere: opened(&others),
            other_folders: are_all_known
                .then(|| others.into_iter().map(|one| one.folder).collect()),
        };
        let taken = take(&leaving).map_err(NotForgotten::NotTaken);
        // Where no choice is there to try again by, what is left of a look goes in any case.
        if taken.is_ok() || leaving.projects.is_none() {
            self.drop_choice(Some(folder))?;
        }
        taken
    }

    /// Drops every choice, then lets `take` take the rest. The record is written first: where it cannot be,
    /// nothing was taken, and where `take` fails the choices come back.
    pub fn forget_every(
        &self,
        take: impl FnOnce() -> Result<(), String>,
    ) -> Result<(), NotForgotten> {
        self.refuse_newer(None)?;
        let _leaves = {
            let _turn = self.turn();
            self.choices.leaves(None)
        };
        let dropped = self.choices.all().map_err(not_stored)?;
        self.choices.forget(None).map_err(not_stored)?;
        if let Err(why) = take() {
            self.choices.put_back(dropped);
            return Err(NotForgotten::NotTaken(why));
        }
        let _turn = self.turn();
        self.closes(None);
        Ok(())
    }

    fn refuse_newer(&self, folder: Option<&Path>) -> Result<(), NotForgotten> {
        if self.choices.is_held_by_newer(folder).map_err(not_stored)? {
            return Err(NotForgotten::HeldByNewer);
        }
        Ok(())
    }

    fn drop_choice(&self, folder: Option<&Path>) -> Result<(), NotForgotten> {
        let _turn = self.turn();
        self.choices.forget(folder).map_err(not_stored)?;
        self.closes(folder);
        Ok(())
    }

    /// Nothing of a choice that is dropped stays open.
    fn closes(&self, folder: Option<&Path>) {
        let is_dropped = |one: &Path| folder.is_none_or(|folder| one == folder);
        let mut held = self.held();
        if held.folder.as_deref().is_some_and(is_dropped) {
            held.end_look();
            held.folder = None;
            held.is_over = true;
        }
        if (held.open.take_if(|open| is_dropped(&open.kept.folder))).is_some() {
            held.shown = None;
            held.open_number += 1;
        }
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
            opened: newer.map(|open| open.told(held.is_open_looked_at())),
        }
    }

    /// Whether the project at `path` is open, in place or not.
    pub fn has_open(&self, path: &Path) -> Result<(), NotOpened> {
        let held = self.held();
        let is_open = (held.open.as_ref()).is_some_and(|open| open.kept.is_open(path));
        is_open.then_some(()).ok_or(NotOpened::NotListed)
    }

    /// The project at `path`, to be read, where it is open and still itself: a link that took its place may
    /// lead to another folder that Atlas may read.
    pub fn read_project(&self, path: &Path) -> Result<VaultRoot, NotOpened> {
        self.has_open(path)?;
        let is_itself = (self.needs.may_open)(path);
        let opened = is_itself.then(|| self.open_itself(path)).flatten();
        opened.ok_or(NotOpened::AllGone)
    }

    /// The folder `inside` the project at `path`, as [`Self::read_project`], and no other one that a link
    /// leads to.
    pub fn read_in_project(&self, path: &Path, inside: &str) -> Result<VaultRoot, NotOpened> {
        let project = self.read_project(path)?;
        if inside.is_empty() {
            return Ok(project);
        }
        let place = path.join(inside);
        let is_in_it = real_path(&place).is_ok_and(|real| is_within(path, &real));
        let opened = is_in_it.then(|| (self.needs.open)(&place)).flatten();
        let opened = opened.filter(|root| is_within(path, root.path()));
        opened.ok_or(NotOpened::AllGone)
    }

    /// A link may have taken its place since it was looked at.
    fn open_itself(&self, path: &Path) -> Option<VaultRoot> {
        let opened = (self.needs.open)(path)?;
        let is_itself = is_within(path, opened.path()) && is_within(opened.path(), path);
        is_itself.then_some(opened)
    }

    /// Follows what moved in the open folder, once a look through it has ended.
    fn follow(&self, looking: &Looking, looked: &Looked) {
        let folder = &*looking.folder;
        let is_still_due = || {
            let held = self.held();
            Arc::ptr_eq(&held.is_stopped, &looking.is_stopped) && held.open_folder() == Some(folder)
        };
        if !is_still_due() {
            return;
        }
        let Ok(open) = self.open_state() else { return };
        // A project that moves is one that was seen, so its new place is asked about too.
        let listed = open.kept.projects.iter().map(|one| one.path.clone());
        let seen = looked.sightings.iter().map(|one| one.path.clone());
        let places: HashSet<PathBuf> = listed.chain(seen).collect();
        let stands = standing(places, folder, self.needs.may_open);
        let there: HashSet<PathBuf> = (stands.iter())
            .filter(|(_, stands)| **stands == Standing::There)
            .map(|(path, _)| path.clone())
            .collect();
        let _turn = self.turn();
        if !is_still_due() {
            return;
        }
        // A disk that gives no answer keeps its projects: another place is not taken for theirs.
        let is_gone = |path: &Path| stands.get(path) == Some(&Standing::Gone);
        let followed = RefCell::new(Followed::default());
        let changed = self.change(folder, Start::Never, |kept| {
            *followed.borrow_mut() = kept.follow(&looked.sightings, looked.sight, is_gone);
            Ok(())
        });
        if let Ok(kept) = changed {
            let is_kept = self.choices.is_saved(folder);
            self.show(kept, &there, followed.into_inner(), is_kept);
        }
    }

    /// Changes the choice in `folder`, which is then the open one. One that cannot be written lasts
    /// until Atlas quits, and the page says so.
    fn put(
        &self,
        folder: &Path,
        start: Start,
        there: &HashSet<PathBuf>,
        to: impl Fn(&mut KeptFolder) -> Result<(), NotOpened>,
    ) -> Result<(), NotOpened> {
        let kept = self.change(folder, start, to)?;
        // What was told stays told until it is answered.
        let before = self.open_state().ok();
        let before = before.filter(|open| open.kept.folder == folder && start == Start::Never);
        let mut followed = before.map_or_default(|open| open.followed);
        followed.new.retain(|one| !kept.lists(&one.path));
        let is_kept = self.choices.is_saved(folder);
        self.show(kept, there, followed, is_kept);
        Ok(())
    }

    fn change(
        &self,
        folder: &Path,
        start: Start,
        to: impl Fn(&mut KeptFolder) -> Result<(), NotOpened>,
    ) -> Result<KeptFolder, NotOpened> {
        let open = self.open_state().ok().map(|open| open.kept);
        let open = open.filter(|open| open.folder == folder);
        self.choices.change(folder, start, open.as_ref(), to)
    }

    /// Shows `kept` as the open choice, and lets Atlas open what of it is `there`.
    fn show(&self, kept: KeptFolder, there: &HashSet<PathBuf>, followed: Followed, is_kept: bool) {
        let (stand, gone): (Vec<_>, Vec<_>) =
            (kept.open().map(Path::to_path_buf)).partition(|path| there.contains(path));
        (self.needs.allow)(&stand);
        let mut held = self.held();
        held.open_number += 1;
        held.open = Some(OpenState {
            kept,
            gone: gone.into_iter().collect(),
            followed,
            is_kept,
        });
    }

    /// The projects that another Atlas opened in the same folder meanwhile, of those that stand there.
    fn there_elsewhere(&self, open: &OpenState) -> HashSet<PathBuf> {
        let folder = &open.kept.folder;
        let kept = self.choices.of(folder);
        let others = (kept.iter().flat_map(KeptFolder::open))
            .filter(|path| !open.kept.is_open(path))
            .map(Path::to_path_buf);
        self.there_of(others, folder)
    }

    /// Those of `places`, of the choice in `folder`, that stand there and may be opened.
    fn there_of(
        &self,
        places: impl IntoIterator<Item = PathBuf>,
        folder: &Path,
    ) -> HashSet<PathBuf> {
        standing(places, folder, self.needs.may_open)
            .into_iter()
            .filter(|(_, stands)| *stands == Standing::There)
            .map(|(path, _)| path)
            .collect()
    }

    fn open_state(&self) -> Result<OpenState, NotOpened> {
        self.held().open.clone().ok_or(NotOpened::NotChosenBefore)
    }

    /// Lets one change of the choices end before the next begins.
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

/// What stands at a `place` the person picked for the list of `folder`.
fn alone(place: &Path, folder: &Path) -> Result<Alone, NotOpened> {
    // It would let every project of the folder be opened, also those left out.
    if folder.starts_with(place) {
        return Err(NotOpened::HoldsTheFolder);
    }
    let mut asker = Asker::new(Arc::new(Unopened), Arc::default());
    look_alone(&mut asker, place, folder, now_ms()).ok_or(NotOpened::AllGone)
}

fn not_stored(why: impl std::fmt::Display) -> NotForgotten {
    NotForgotten::NotStored(why.to_string())
}

impl Held {
    /// Has the look end, and nothing of it be told any more.
    fn end_look(&mut self) {
        self.is_stopped.store(true, Ordering::Relaxed);
        self.is_stopped = Arc::default();
        self.number += 1;
        self.looked = None;
        self.by_hand.clear();
        self.kept = None;
    }

    /// Which a page that shows the open folder waits for the end of.
    fn is_open_looked_at(&self) -> bool {
        !self.is_over
            && self.open_folder().is_some()
            && self.open_folder() == self.folder.as_deref()
    }

    fn open_folder(&self) -> Option<&Path> {
        self.open.as_ref().map(|open| &*open.kept.folder)
    }

    /// None in a folder that only its name brought back: of it, no more is open than what was chosen.
    fn as_one(&self) -> Option<PathBuf> {
        if !self.is_picked {
            return None;
        }
        match self.told()? {
            Look::Whole => self.folder.clone(),
            // A look that was stopped may have ended before the first project, which none chose yet.
            Look::Nothing { found } => {
                let ended = Stage::Done {
                    ended: Ended::Stopped,
                };
                let is_told = self.is_over && found.stage != ended;
                self.folder.clone().filter(|_| is_told)
            }
            Look::One { path } | Look::Inside { path, .. } => Some(path.into()),
            Look::Several { .. } | Look::Refused | Look::Gone => None,
        }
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
