//! Files taken out of the folder in two steps: all of them are renamed into a folder of Atlas's own and
//! compared with the bytes a stash was proved to hold, and only then is one deleted. A program that
//! writes a file by its name meanwhile writes one of its own, which nobody here touches.
//!
//! Three rules hold for a press and for whoever finds what one left ([`super::recovering`]):
//!
//! - Only the holder of the repository's one lock ([`Alone`]) touches any of it.
//! - A file is moved or deleted only where it is proved to be the one the list names: that very text,
//!   and for a file Atlas laid down that very file. Any other is somebody's and keeps a place, one that
//!   cannot be read above all: it is never taken for one that is gone.
//! - The list is on the disk before the first file moves, and is renamed once the folder is cleared: from
//!   then on no file of the folder moves, as long as Git's list has the stash. It goes last of what lies
//!   in the press's folder, so that a press that ends before that is still told.
//!
//! The folder lies at the top of the worktree, so a rename never crosses to another disk, and also where
//! Git's own folder does. Git ignores it by a rule of its own, and the map passes over it by its name.
//! Each press has one of its own in it, so what is left of another stands in nobody's way.

use std::fs::{self, File, TryLockError};
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use confined_files::fault_points::{Operation, flush, perform, write_whole};
use confined_files::rename_to_free_name;
use git_calls::runner::run_git;
use shown_changes::held_files::{HeldFiles, bytes_of};

use super::file_bytes::{FileBytes, Stamp, Stands, is_nothing};
use crate::act_failure::BranchActFailure;
use crate::here::Here;

/// At the top of the worktree.
pub(super) const FOLDER: &str = ".atlas-set-aside";
const LIST: &str = "list";
/// The name of the list once every file is set aside and compared, and the index is cleared.
const CLEARED: &str = "cleared";
const UNNAMED: &str = "list.new";
const RULE: &str = ".gitignore";
/// Files of the person's, each by its place in the list.
const HELD: &str = "held";
/// Files of the last commit that take their places.
const NEXT: &str = "next";
/// [`NEXT`] once the press has ended and only its folder is left to take away. A file that is missing
/// there says nothing any more of what Atlas laid down.
const OVER: &str = "over";
/// Files of the person's that have no place in the folder, under their own names.
const KEPT: &str = "kept";
/// The first word of a list.
const FORMAT: &str = "2";
/// Behind the name of a file that came back to a place another program had written to.
const BESIDE: &str = ".atlas-kept";
/// The lock, in Git's own folder. All worktrees of a repository share it, as they share the list of
/// stashes. It is never taken away: two programs could each lock one then.
const LOCK: &str = "atlas-set-aside.lock";
/// How long a press or a look waits for another one.
const LONGEST_WAIT: Duration = Duration::from_secs(if cfg!(test) { 2 } else { 10 });

/// That no other press touches the files of this repository and no look what is set aside. A crash
/// ends it too.
pub(crate) struct Alone {
    top: PathBuf,
    _lock: File,
}

impl Alone {
    /// Waits for whoever holds it.
    pub(crate) fn enter(top: &Path) -> Result<Self, BranchActFailure> {
        let unlocked = |error: io::Error| {
            log::warn!("no lock for set-aside files: {}", error.kind());
            BranchActFailure::LockUnusable
        };
        let folder = run_git(top, &["rev-parse", "--git-common-dir"]);
        let folder = folder.map_err(|error| BranchActFailure::of(&error))?;
        if !folder.success {
            return Err(BranchActFailure::GitStopped);
        }
        let folder = top.join(folder.stdout.trim_end_matches(['\r', '\n']));
        let path = folder.join(LOCK);
        // Whoever sent the repository may have put a link there.
        match fs::symlink_metadata(&path) {
            Ok(found) if !found.is_file() => {
                return Err(unlocked(ErrorKind::AlreadyExists.into()));
            }
            _ => {}
        }
        // Windows locks no file that is open for appending alone.
        let lock = File::options()
            .read(true)
            .append(true)
            .create(true)
            .open(&path);
        let lock = lock.map_err(unlocked)?;
        let begun = Instant::now();
        loop {
            match lock.try_lock() {
                Ok(()) => {
                    return Ok(Self {
                        top: top.to_path_buf(),
                        _lock: lock,
                    });
                }
                Err(TryLockError::WouldBlock) if begun.elapsed() < LONGEST_WAIT => {
                    std::thread::sleep(Duration::from_millis(25));
                }
                Err(TryLockError::WouldBlock) => return Err(BranchActFailure::Busy),
                Err(TryLockError::Error(error)) => return Err(unlocked(error)),
            }
        }
    }

    pub(super) fn top(&self) -> &Path {
        &self.top
    }

    /// For a press that was looked at: nothing may have been left here since.
    pub(crate) fn for_press(top: &Path) -> Result<Self, BranchActFailure> {
        let alone = Self::enter(top)?;
        let is_left = alone.presses().iter().any(Press::has_something_left);
        if is_left {
            return Err(BranchActFailure::Changed);
        }
        Ok(alone)
    }

    /// The presses that ended before they were done.
    pub(super) fn presses(&self) -> Vec<Press> {
        let folders = folders(&self.top);
        let read = folders
            .iter()
            .filter_map(|made| Press::read(&self.top, made));
        read.collect()
    }

    /// The files that lie in Atlas's folder, for a person to find: under their own names, and those of a
    /// press whose list cannot be read under their numbers.
    pub(super) fn kept(&self) -> Vec<Vec<u8>> {
        let mut kept = Vec::new();
        for made in folders(&self.top) {
            list_below(&self.top, &made.join(KEPT), &mut kept);
            match Press::read(&self.top, &made) {
                Some(press) => kept.extend(press.still_held()),
                None => list_below(&self.top, &made.join(HELD), &mut kept),
            }
        }
        kept
    }
}

/// Whether some press has a folder here. One that is at work has.
pub(crate) fn is_any(top: &Path) -> bool {
    stands(&top.join(FOLDER))
}

/// One place in the folder that a stash clears.
#[derive(Debug)]
pub(super) struct Place {
    /// From the top, as the disk spells it.
    pub(super) name: Vec<u8>,
    /// What the stash holds of it; `None` for a file that is gone from the folder already.
    pub(super) mine: Option<FileBytes>,
    /// What the last commit has there, ready in a file outside the folder.
    pub(super) committed: Option<(PathBuf, FileBytes)>,
}

/// Why a file was not set aside.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Trouble {
    /// Another program wrote it since the stash was proved.
    Written(Vec<u8>),
    /// The disk refused.
    Unmovable(Vec<u8>),
}

/// The files of one press, and what its list says of them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Press {
    top: PathBuf,
    /// Its own folder, below [`FOLDER`].
    made: PathBuf,
    pub(super) is_cleared: bool,
    /// What was checked out.
    pub(super) here: Here,
    pub(super) stash: String,
    listed: Vec<Listed>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Listed {
    name: Vec<u8>,
    /// The person's file, by its [`mark`].
    mine: Option<String>,
    /// The committed file that takes its place, by its mark and by which file it is.
    next: Option<String>,
}

/// A text or a link's target, and which of the kinds it is.
fn mark(bytes: &FileBytes) -> String {
    let kind = match (bytes.is_link, bytes.is_program) {
        (true, _) => 'l',
        (false, true) => 'x',
        (false, false) => 'f',
    };
    format!("{kind}{}", bytes.digest)
}

/// What a look at one place says. A file that could not be read is no file that is gone: nothing is
/// moved over it or deleted for it, and it stands for no other.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Found {
    /// Nothing is there, as the disk says itself.
    Nothing,
    /// This [`mark`].
    File(String),
    /// A folder, or what is no file at all.
    Other,
    CannotTell,
}

impl Found {
    fn at(path: &Path) -> Self {
        match Stands::at(path) {
            Ok(Stands::Nothing) => Self::Nothing,
            Ok(Stands::File(bytes)) => Self::File(mark(&bytes)),
            Ok(Stands::Other) => Self::Other,
            Err(error) => {
                log::warn!("a set-aside file cannot be read: {}", error.kind());
                Self::CannotTell
            }
        }
    }

    /// [`Self::at`], with the mark of this one file and no equal one, where the system tells them apart.
    fn own_at(path: &Path) -> Self {
        let Self::File(mark) = Self::at(path) else {
            return Self::at(path);
        };
        #[cfg(unix)]
        let which = {
            use std::os::unix::fs::MetadataExt;
            match fs::symlink_metadata(path) {
                Ok(found) => found.ino(),
                Err(_) => return Self::CannotTell,
            }
        };
        #[cfg(not(unix))]
        let which = 0;
        Self::File(format!("{mark}.{which}"))
    }

    fn is_file(&self, mark: Option<&String>) -> bool {
        matches!((self, mark), (Self::File(found), Some(mark)) if found == mark)
    }
}

/// Whose file lies where one of Atlas's own was made ready.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum InNext {
    Nothing,
    Ours,
    /// It was moved there as another program wrote it.
    Theirs,
    CannotTell,
}

/// Whether something may stand there: only the disk's own word that nothing does counts as none.
fn stands(path: &Path) -> bool {
    !matches!(fs::symlink_metadata(path), Err(error) if is_nothing(&error))
}

fn is_folder(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|found| found.is_dir())
}

#[derive(Debug)]
pub(super) struct SetAside {
    press: Press,
    places: Vec<Place>,
    /// As each held file was when its text was compared.
    stamps: Vec<Option<Stamp>>,
}

impl SetAside {
    /// Makes a folder ready and writes the list down. No file of the person's has moved yet.
    pub(super) fn begin(
        alone: &Alone,
        here: &Here,
        stash: &str,
        places: Vec<Place>,
    ) -> io::Result<Self> {
        let top = &alone.top;
        for made in folders(top) {
            clear_unlisted(top, &made);
        }
        let all = top.join(FOLDER);
        if !is_folder(&all) {
            perform(Operation::MakeFolder, &all, || private_folder(&all))?;
        }
        let rule = all.join(RULE);
        if !stands(&rule) {
            perform(Operation::Write, &rule, || fs::write(&rule, "*\n"))?;
        }
        let made = free_folder(&all)?;
        let mut press = Press {
            top: top.clone(),
            made: made.clone(),
            is_cleared: false,
            here: here.clone(),
            stash: stash.to_string(),
            listed: Vec::new(),
        };
        if let Err(error) = press.write(&places) {
            clear_unlisted(top, &made);
            return Err(error);
        }
        Ok(Self {
            press,
            stamps: places.iter().map(|_| None).collect(),
            places,
        })
    }

    /// Sets every file aside and compares it, and puts the committed ones in place. Nothing is deleted;
    /// at the first trouble it stops, for [`Self::put_back`].
    pub(super) fn take_all(&mut self) -> Result<(), Trouble> {
        // The new ones first: a committed file may need the place of their folder.
        for is_committed in [false, true] {
            for at in 0..self.places.len() {
                if self
                    .places
                    .get(at)
                    .is_some_and(|it| it.committed.is_some() == is_committed)
                {
                    self.take(at)?;
                }
            }
        }
        self.places
            .iter()
            .find(|place| !self.is_cleared(place))
            .map_or(Ok(()), |place| Err(Trouble::Written(place.name.clone())))
    }

    /// Whether nothing was written to the place since it was cleared.
    fn is_cleared(&self, place: &Place) -> bool {
        let stands = Stands::at(&self.press.path(&place.name));
        match (&place.committed, stands) {
            // A folder of the last commit may stand where a file of the person's was.
            (None, Ok(Stands::Nothing | Stands::Other)) => true,
            (Some((_, bytes)), Ok(Stands::File(found))) => found.digest == bytes.digest,
            _ => false,
        }
    }

    fn take(&mut self, at: usize) -> Result<(), Trouble> {
        let Some(place) = self.places.get(at) else {
            return Ok(());
        };
        let path = self.press.path(&place.name);
        let written = || Trouble::Written(place.name.clone());
        let unmovable = |_| Trouble::Unmovable(place.name.clone());
        if !is_below_folders(&self.press.top, &path) {
            return Err(written());
        }
        if let Some(mine) = &place.mine {
            let held = self.press.held(at);
            match perform(Operation::Rename, &path, || fs::rename(&path, &held)) {
                Err(error) if is_nothing(&error) => return Err(written()),
                moved => moved.map_err(unmovable)?,
            }
            let stamp = Stamp::of(&held).map_err(unmovable)?;
            if Stands::at(&held).map_err(unmovable)? != Stands::File(mine.clone()) {
                return Err(written());
            }
            if let Some(kept) = self.stamps.get_mut(at) {
                *kept = Some(stamp);
            }
        }
        if place.committed.is_some() {
            let next = self.press.next(at);
            remove_empty_folders(&path);
            if let Some(above) = path.parent() {
                fs::create_dir_all(above).map_err(unmovable)?;
            }
            match perform(Operation::Rename, &path, || {
                rename_to_free_name(&next, &path)
            }) {
                Err(error) if error.kind() == ErrorKind::AlreadyExists => return Err(written()),
                moved => moved.map_err(unmovable)?,
            }
        }
        Ok(())
    }

    /// Puts all of it back as it was. Names what is not proved to be so: a file beside its place, which
    /// was written to meanwhile, one that lies in Atlas's folder still, and one that cannot be read. Only
    /// where it names none is the stash of no more use.
    pub(super) fn put_back(self) -> Vec<Vec<u8>> {
        let mut unproved = self.press.give_back();
        unproved.extend(self.press.not_as_before());
        unproved
    }

    /// Deletes what was set aside, once all of it is the same as in the stash. A file that a program
    /// still had open and wrote to after it was compared is put back instead. Where the disk does not
    /// take the mark that the folder is cleared, nothing is deleted, and it is given back. Names the
    /// files that are neither deleted nor in their places.
    pub(super) fn delete(mut self) -> Result<Vec<Vec<u8>>, Box<Self>> {
        let (list, cleared) = (self.press.made.join(LIST), self.press.made.join(CLEARED));
        let marked = perform(Operation::Rename, &cleared, || fs::rename(&list, &cleared));
        if marked.is_err() {
            return Err(Box::new(self));
        }
        self.press.is_cleared = true;
        for (at, (place, stamp)) in self.places.iter().zip(&self.stamps).enumerate() {
            let held = self.press.held(at);
            let is_untouched = Stamp::of(&held).is_ok_and(|now| Some(&now) == stamp.as_ref());
            if place.mine.is_some() && (is_untouched || self.press.is_mine(at)) {
                let _ = perform(Operation::Remove, &held, || fs::remove_file(&held));
            }
        }
        // What is left was written to.
        let elsewhere = self.press.give_back();
        for place in self.places.iter().filter(|it| it.committed.is_none()) {
            remove_empty_folders_above(&self.press.top, &self.press.path(&place.name));
        }
        Ok(elsewhere)
    }
}

/// What became of the files of a press. One that found no place at all is still held.
#[derive(Debug, Default, PartialEq, Eq)]
pub(super) struct Placed {
    /// These places are as the person had them: the file is there again, or gone again.
    pub(super) back: Vec<Vec<u8>>,
    /// Another file has the place, and these are the names they have now.
    pub(super) beside: Vec<Vec<u8>>,
}

/// Where one file went.
enum Stood {
    There,
    Beside(Vec<u8>),
    Nowhere,
}

impl Placed {
    fn add(&mut self, name: &[u8], stood: Stood) {
        match stood {
            Stood::There => self.back.push(name.to_vec()),
            Stood::Beside(name) => self.beside.push(name),
            Stood::Nowhere => {}
        }
    }
}

impl Press {
    /// Writes the committed files and the list, whole before it has its name.
    fn write(&mut self, places: &[Place]) -> io::Result<()> {
        for kind in [HELD, NEXT] {
            let kind = self.made.join(kind);
            perform(Operation::MakeFolder, &kind, || fs::create_dir(&kind))?;
        }
        let head = self.here.head.as_deref().unwrap_or_default();
        let branch = self.here.branch.as_deref().unwrap_or_default();
        let mut lines = format!("{FORMAT}\0{branch}\0{head}\0{}\0", self.stash).into_bytes();
        for (at, place) in places.iter().enumerate() {
            let mut one = Listed {
                name: place.name.clone(),
                mine: place.mine.as_ref().map(mark),
                next: None,
            };
            if let Some((ready, _)) = &place.committed {
                let next = self.next(at);
                perform(Operation::Create, &next, || copied(ready, &next))?;
                let Found::File(own) = Found::own_at(&next) else {
                    return Err(ErrorKind::InvalidData.into());
                };
                one.next = Some(own);
            }
            lines.extend_from_slice(&one.name);
            let word = |mark: &Option<String>| mark.clone().unwrap_or_default();
            lines.extend(format!("\0{}\0{}\0", word(&one.mine), word(&one.next)).bytes());
            self.listed.push(one);
        }
        let (unnamed, path) = (self.made.join(UNNAMED), self.made.join(LIST));
        let mut list = perform(Operation::Create, &unnamed, || File::create_new(&unnamed))?;
        write_whole(&mut list, &lines, &unnamed)?;
        flush(&unnamed, || list.sync_all())?;
        drop(list);
        perform(Operation::Rename, &path, || fs::rename(&unnamed, &path))
    }

    /// What a press wrote down in `made`; `None` before its list was whole, and for a list of another
    /// kind. Whoever sent the repository may have sent it.
    fn read(top: &Path, made: &Path) -> Option<Self> {
        let of = |name: &str| {
            let path = made.join(name);
            let is_file = fs::symlink_metadata(&path).is_ok_and(|found| found.is_file());
            is_file.then(|| fs::read(&path).ok()).flatten()
        };
        let (is_cleared, text) = match of(CLEARED) {
            Some(text) => (true, text),
            None => (false, of(LIST)?),
        };
        let text_of = |word: &[u8]| String::from_utf8(word.to_vec()).ok();
        let some = |word: &[u8]| {
            let word = text_of(word)?;
            Some((!word.is_empty()).then_some(word))
        };
        let mut words = text.split(|byte| *byte == 0);
        if words.next() != Some(FORMAT.as_bytes()) {
            return None;
        }
        let (branch, head) = (some(words.next()?)?, some(words.next()?)?);
        let stash = text_of(words.next()?)?;
        let words: Vec<&[u8]> = words.collect();
        let (parts, _) = words.as_chunks::<3>();
        let listed = parts.iter().map(|[name, mine, next]| {
            Some(Listed {
                name: name.to_vec(),
                mine: some(mine)?,
                next: some(next)?,
            })
        });
        let listed: Vec<Listed> = listed.collect::<Option<_>>()?;
        // A press that ended as it took its folder away left the list without them.
        let is_ours = [HELD, NEXT, OVER]
            .iter()
            .map(|kind| made.join(kind))
            .all(|kind| is_folder(&kind) || !stands(&kind))
            && listed.iter().all(|one| is_plain(&one.name));
        if !is_ours {
            log::warn!("a list of set-aside files is none that Atlas wrote");
            return None;
        }
        Some(Self {
            top: top.to_path_buf(),
            made: made.to_path_buf(),
            is_cleared,
            here: Here { branch, head },
            stash,
            listed,
        })
    }

    fn path(&self, name: &[u8]) -> PathBuf {
        HeldFiles::of(&self.top).path(name)
    }

    fn held(&self, at: usize) -> PathBuf {
        self.made.join(HELD).join(at.to_string())
    }

    fn next(&self, at: usize) -> PathBuf {
        self.made.join(NEXT).join(at.to_string())
    }

    /// Whether the held file `at` is as the stash has it.
    fn is_mine(&self, at: usize) -> bool {
        let listed = self.listed.get(at).and_then(|one| one.mine.as_ref());
        Found::at(&self.held(at)).is_file(listed)
    }

    fn in_next(&self, at: usize) -> InNext {
        let listed = self.listed.get(at).and_then(|one| one.next.as_ref());
        match Found::own_at(&self.next(at)) {
            Found::Nothing => InNext::Nothing,
            found if found.is_file(listed) => InNext::Ours,
            // Atlas laid none there.
            _ if listed.is_none() => InNext::Theirs,
            Found::CannotTell => InNext::CannotTell,
            _ => InNext::Theirs,
        }
    }

    /// Whether a file of the person's may lie where Atlas's own `at` was.
    fn is_next_a_persons(&self, at: usize) -> bool {
        matches!(self.in_next(at), InNext::Theirs | InNext::CannotTell)
    }

    /// Whether the held file `at` lies there and is not known to be in the stash.
    fn is_held(&self, at: usize) -> bool {
        stands(&self.held(at)) && !(self.is_cleared && self.is_mine(at))
    }

    /// Whether Atlas laid its file at the place `at`, and has not taken it away again.
    fn is_laid(&self, at: usize, one: &Listed) -> bool {
        one.next.is_some() && is_folder(&self.made.join(NEXT)) && !stands(&self.next(at))
    }

    /// Whether a file of a person's lies here that is not known to be in the stash.
    fn holds_any(&self) -> bool {
        (0..self.listed.len()).any(|at| self.is_held(at) || self.is_next_a_persons(at))
    }

    /// Whether Atlas's file may still stand at `at`, where the person had none.
    fn is_to_go(&self, at: usize, one: &Listed) -> bool {
        let may_be_ours = || {
            let found = Found::own_at(&self.path(&one.name));
            found == Found::CannotTell || found.is_file(one.next.as_ref())
        };
        !self.is_cleared && one.mine.is_none() && self.is_laid(at, one) && may_be_ours()
    }

    /// Has the copies that are left here go back like any other file: no list names their stash.
    pub(super) fn without_stash(&mut self) {
        if (0..self.listed.len()).any(|at| stands(&self.held(at))) {
            self.is_cleared = false;
        }
    }

    /// Whether a place is not yet as the person had it.
    pub(super) fn has_something_left(&self) -> bool {
        let mut all = self.listed.iter().enumerate();
        self.holds_any() || all.any(|(at, one)| self.is_to_go(at, one))
    }

    /// Whether the very text the person had stands at its place, or nothing where they had none.
    fn is_as_it_was(&self, one: &Listed) -> bool {
        match (Found::at(&self.path(&one.name)), &one.mine) {
            (Found::Nothing, None) => true,
            (found, mine) => found.is_file(mine.as_ref()),
        }
    }

    /// The files that are as the person had them, where no press took them or it gave them back.
    pub(super) fn all_as_before(&self) -> Vec<Vec<u8>> {
        let all = self.listed.iter().filter(|one| self.is_as_it_was(one));
        all.map(|one| one.name.clone()).collect()
    }

    /// Whether its list is here still, so that the next look finds it again.
    pub(super) fn is_open(&self) -> bool {
        [LIST, CLEARED]
            .iter()
            .any(|name| stands(&self.made.join(name)))
    }

    /// The places that are not proved to be as the person had them: they are empty, hold another text or
    /// cannot be read. Only the stash is known to have what was there.
    fn not_as_before(&self) -> Vec<Vec<u8>> {
        let all = self.listed.iter().enumerate();
        let unproved = all.filter(|(at, one)| {
            self.is_to_go(*at, one) || (one.mine.is_some() && !self.is_as_it_was(one))
        });
        unproved.map(|(_, one)| one.name.clone()).collect()
    }

    /// Gives back all that has to go back and ends the press. Names what has another place now, in the
    /// folder or in Atlas's own.
    fn give_back(&self) -> Vec<Vec<u8>> {
        let mut elsewhere = self.back().beside;
        self.keep();
        list_below(&self.top, &self.made.join(KEPT), &mut elsewhere);
        elsewhere.extend(self.still_held());
        self.close();
        elsewhere
    }

    /// The files of a person's that lie here under their numbers, by their names from the top.
    fn still_held(&self) -> Vec<Vec<u8>> {
        let all = 0..self.listed.len();
        let held = all.clone().filter(|at| self.is_held(*at));
        let next = all.filter(|at| self.is_next_a_persons(*at));
        let files = held.map(|at| self.held(at));
        let files = files.chain(next.map(|at| self.next(at)));
        files
            .filter_map(|file| name_below(&self.top, &file))
            .collect()
    }

    /// Whether the stash of this press holds every file that is away from its place.
    pub(super) fn is_all_in_stash(&self) -> bool {
        let mut all = 0..self.listed.len();
        all.all(|at| !self.is_next_a_persons(at) && (!stands(&self.held(at)) || self.is_mine(at)))
    }

    /// Gives every file its place again, and once the folder was cleared only those that were written
    /// to since.
    pub(super) fn back(&self) -> Placed {
        let mut placed = Placed::default();
        let all = || self.listed.iter().enumerate();
        for (at, one) in all().filter(|(at, _)| self.in_next(*at) == InNext::Theirs) {
            placed.add(&one.name, self.stood(&self.next(at), &one.name));
        }
        // Atlas's own files first, or they would stand in the way of a folder.
        for (at, one) in all().filter(|_| !self.is_cleared) {
            let is_wanted = one.mine.is_none() || stands(&self.held(at));
            if is_wanted && self.is_laid(at, one) {
                self.take_away(at, one, &mut placed);
            }
        }
        for (at, one) in all() {
            let held = self.held(at);
            if !stands(&held) {
                continue;
            }
            let path = self.path(&one.name);
            // The person may have brought the same back from the stash.
            let is_same = || match Found::at(&held) {
                Found::File(mine) => Found::at(&path).is_file(Some(&mine)),
                _ => false,
            };
            let is_back = is_below_folders(&self.top, &path) && is_same();
            if is_back || (self.is_cleared && self.is_mine(at)) {
                let _ = perform(Operation::Remove, &held, || fs::remove_file(&held));
                continue;
            }
            placed.add(&one.name, self.stood(&held, &one.name));
        }
        placed
    }

    /// Takes the committed file of one place away. One that was written since stays, and what was there
    /// before comes beside it.
    fn take_away(&self, at: usize, one: &Listed, placed: &mut Placed) {
        let (path, next) = (self.path(&one.name), self.next(at));
        if !is_below_folders(&self.top, &path) || !Found::own_at(&path).is_file(one.next.as_ref()) {
            return;
        }
        let moved = perform(Operation::Rename, &path, || {
            rename_to_free_name(&path, &next)
        });
        if moved.is_err() {
            return;
        }
        if self.is_next_a_persons(at) {
            // Written between the look and the move, or closed to every reader: it goes where it was.
            placed.add(&one.name, self.stood(&next, &one.name));
        } else if one.mine.is_none() {
            remove_empty_folders_above(&self.top, &path);
            placed.back.push(one.name.clone());
        }
    }

    /// Gives `file` the place `name`, or one beside it.
    fn stood(&self, file: &Path, name: &[u8]) -> Stood {
        let files = HeldFiles::of(&self.top);
        let numbered = |start: &str| -> Vec<String> {
            let more = (2..100).map(|number| format!("{start}-{number}"));
            std::iter::once(start.to_string()).chain(more).collect()
        };
        let beside = numbered(BESIDE);
        let beside = beside.iter().map(|end| [name, end.as_bytes()].concat());
        // A name may be too long for any ending.
        let folder = name.iter().rposition(|byte| *byte == b'/');
        let folder = folder.and_then(|end| name.get(..=end)).unwrap_or_default();
        let plain = numbered(BESIDE.trim_start_matches('.'));
        let plain = plain.iter().map(|it| [folder, it.as_bytes()].concat());
        for given in std::iter::once(name.to_vec()).chain(beside).chain(plain) {
            let path = files.path(&given);
            if !is_below_folders(&self.top, &path) {
                break;
            }
            remove_empty_folders(&path);
            if path
                .parent()
                .is_some_and(|above| fs::create_dir_all(above).is_err())
            {
                break;
            }
            let moved = perform(Operation::Rename, &path, || {
                rename_to_free_name(file, &path)
            });
            match moved {
                Ok(()) if given == name => return Stood::There,
                Ok(()) => return Stood::Beside(given),
                Err(error) if is_nothing(&error) => break,
                Err(_) => {}
            }
        }
        Stood::Nowhere
    }

    /// Whether every file is set aside as the stash has it, and every place is as the last commit has it.
    pub(super) fn has_taken_all(&self) -> bool {
        self.is_all_in_stash()
            && self.listed.iter().enumerate().all(|(at, one)| {
                let path = self.path(&one.name);
                (one.mine.is_none() || self.is_mine(at))
                    && match &one.next {
                        Some(next) => Found::own_at(&path).is_file(Some(next)),
                        // A folder of the last commit may stand there.
                        None => matches!(Found::at(&path), Found::Nothing | Found::Other),
                    }
            })
    }

    /// Deletes the copies, all of which are in the stash.
    pub(super) fn forget(&self) {
        for at in (0..self.listed.len()).filter(|at| self.is_mine(*at)) {
            let held = self.held(at);
            let _ = perform(Operation::Remove, &held, || fs::remove_file(&held));
        }
    }

    /// Leaves the files here under their own names, for a person to find.
    pub(super) fn keep(&self) {
        let kept = self.made.join(KEPT);
        for (at, one) in self.listed.iter().enumerate() {
            if self.is_next_a_persons(at) {
                keep_below(&kept, &one.name, &self.next(at));
            }
            if self.is_held(at) {
                keep_below(&kept, &one.name, &self.held(at));
            }
        }
    }

    /// Takes the press's folder away, unless something of a person's is in it. No file of the folder
    /// moves for this press after that.
    pub(super) fn close(&self) {
        if self.holds_any() {
            return;
        }
        if self.is_cleared {
            self.forget();
        }
        clear_files(&self.made);
        for name in [LIST, CLEARED] {
            let list = self.made.join(name);
            match perform(Operation::Remove, &list, || fs::remove_file(&list)) {
                Err(error) if !is_nothing(&error) => return,
                _ => {}
            }
        }
        clear_folder(&self.top, &self.made);
    }
}

/// Moves `file` below `kept` under its own `name`, or one with a number behind it.
fn keep_below(kept: &Path, name: &[u8], file: &Path) {
    for number in 1..100 {
        let end = if number == 1 {
            String::new()
        } else {
            format!("-{number}")
        };
        let path = HeldFiles::of(kept).path(&[name, end.as_bytes()].concat());
        let made = path.parent().map_or(Ok(()), fs::create_dir_all);
        let moved = made.and_then(|()| {
            perform(Operation::Rename, &path, || {
                rename_to_free_name(file, &path)
            })
        });
        if moved.is_ok() {
            return;
        }
    }
}

/// The files below `folder`, by their names from `top`.
fn list_below(top: &Path, folder: &Path, files: &mut Vec<Vec<u8>>) {
    if !is_folder(folder) {
        return;
    }
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        let path = entry.path();
        if is_folder(&path) {
            list_below(top, &path, files);
        } else {
            files.extend(name_below(top, &path));
        }
    }
}

fn name_below(top: &Path, path: &Path) -> Option<Vec<u8>> {
    let name = path.strip_prefix(top).ok()?;
    let parts: Vec<_> = name.iter().map(bytes_of).collect();
    Some(parts.join(&b'/'))
}

/// The folders of all presses, by their numbers.
fn folders(top: &Path) -> Vec<PathBuf> {
    let all = top.join(FOLDER);
    if !is_folder(&all) {
        return Vec::new();
    }
    let entries = fs::read_dir(&all).into_iter().flatten().flatten();
    let folders = entries.filter(|entry| is_number(entry) && is_folder(&entry.path()));
    let mut folders: Vec<PathBuf> = folders.map(|entry| entry.path()).collect();
    folders.sort_unstable();
    folders
}

fn is_number(entry: &fs::DirEntry) -> bool {
    let name = entry.file_name();
    name.to_str()
        .is_some_and(|name| name.bytes().all(|byte| byte.is_ascii_digit()))
}

fn free_folder(all: &Path) -> io::Result<PathBuf> {
    for number in 1..10_000 {
        let made = all.join(number.to_string());
        match perform(Operation::MakeFolder, &made, || private_folder(&made)) {
            Err(error) if error.kind() == ErrorKind::AlreadyExists => {}
            made_it => return made_it.map(|()| made),
        }
    }
    Err(ErrorKind::AlreadyExists.into())
}

/// Takes away a press's folder without a list: no file of the person's was moved into it yet, or none is
/// there any more. What Atlas did not put there stays, and Git and the next press pass over it.
fn clear_unlisted(top: &Path, made: &Path) {
    if [LIST, CLEARED].iter().any(|name| stands(&made.join(name))) {
        return;
    }
    clear_files(made);
    clear_folder(top, made);
}

/// Takes away all that Atlas made in a press's folder but the list.
fn clear_files(made: &Path) {
    let (next, over) = (made.join(NEXT), made.join(OVER));
    if is_folder(&next) {
        let _ = perform(Operation::Rename, &over, || fs::rename(&next, &over));
    }
    if is_folder(&over) {
        for entry in fs::read_dir(&over).into_iter().flatten().flatten() {
            if is_number(&entry) {
                let path = entry.path();
                let _ = perform(Operation::Remove, &path, || fs::remove_file(&path));
            }
        }
        let _ = perform(Operation::Remove, &over, || fs::remove_dir(&over));
    }
    let (held, unnamed) = (made.join(HELD), made.join(UNNAMED));
    let _ = perform(Operation::Remove, &held, || fs::remove_dir(&held));
    let _ = perform(Operation::Remove, &unnamed, || fs::remove_file(&unnamed));
}

/// Takes a press's empty folder away, and Atlas's own with the last of them.
fn clear_folder(top: &Path, made: &Path) {
    let _ = perform(Operation::Remove, made, || fs::remove_dir(made));
    // The rule goes last, or Git would list what stays.
    let all = top.join(FOLDER);
    let mut entries = fs::read_dir(&all).into_iter().flatten().flatten();
    if entries.all(|entry| entry.file_name() == RULE) {
        let rule = all.join(RULE);
        let _ = perform(Operation::Remove, &rule, || fs::remove_file(&rule));
        let _ = fs::remove_dir(&all);
    }
}

/// Whether `name` leads to a place below the top, and not into Git's own folder in any spelling some
/// disk takes for it. The list came with the folder, which anybody may have sent.
fn is_plain(name: &[u8]) -> bool {
    name.split(|byte| *byte == b'/').all(|part| {
        // A Mac's disk passes over letters nobody sees, and Windows over dots and spaces at the end and
        // over a stream's name.
        let seen = String::from_utf8_lossy(part).to_ascii_lowercase();
        let seen: String = seen.chars().filter(|letter| !is_unseen(*letter)).collect();
        let own = seen.split(':').next().unwrap_or_default();
        let own = own.trim_end_matches(['.', ' ']);
        let is_short = |rest: &str| !rest.is_empty() && rest.bytes().all(|it| it.is_ascii_digit());
        let is_git = own == ".git" || own.strip_prefix("git~").is_some_and(is_short);
        let leads_up = [".", ".."].contains(&seen.trim());
        let is_windows_path = cfg!(windows) && part.iter().any(|byte| b"\\:".contains(byte));
        !(part.is_empty() || leads_up || is_git || is_windows_path)
    })
}

/// The letters HFS+ leaves out where it compares two names; Git refuses `.git` with them too.
fn is_unseen(letter: char) -> bool {
    matches!(letter,
        '\u{200c}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{206a}'..='\u{206f}' | '\u{feff}')
}

/// Whether no link stands for a folder of `path`, which would lead out of the repository.
fn is_below_folders(top: &Path, path: &Path) -> bool {
    let above = path.ancestors().skip(1).take_while(|above| *above != top);
    let mut above = above.map(fs::symlink_metadata);
    above.all(|found| match found {
        Ok(found) => found.is_dir(),
        Err(error) => is_nothing(&error),
    })
}

/// Takes `folder` away with the empty folders in it, if it holds nothing else.
fn remove_empty_folders(folder: &Path) {
    if !fs::symlink_metadata(folder).is_ok_and(|found| found.is_dir()) {
        return;
    }
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        remove_empty_folders(&entry.path());
    }
    let _ = fs::remove_dir(folder);
}

/// Git keeps no empty folder.
fn remove_empty_folders_above(top: &Path, path: &Path) {
    for above in path.ancestors().skip(1).take_while(|above| *above != top) {
        if fs::remove_dir(above).is_err() {
            return;
        }
    }
}

/// A copy of a file or a link, under a name nothing has.
fn copied(from: &Path, to: &Path) -> io::Result<()> {
    if fs::symlink_metadata(from)?.is_symlink() {
        return copied_link(from, to);
    }
    fs::copy(from, to).map(|_| ())
}

#[cfg(unix)]
fn copied_link(from: &Path, to: &Path) -> io::Result<()> {
    std::os::unix::fs::symlink(fs::read_link(from)?, to)
}

#[cfg(windows)]
fn copied_link(from: &Path, to: &Path) -> io::Result<()> {
    std::os::windows::fs::symlink_file(fs::read_link(from)?, to)
}

/// A folder only the person may look into.
#[cfg(unix)]
pub(super) fn private_folder(folder: &Path) -> io::Result<()> {
    use std::os::unix::fs::DirBuilderExt;
    fs::DirBuilder::new().mode(0o700).create(folder)
}

#[cfg(not(unix))]
pub(super) fn private_folder(folder: &Path) -> io::Result<()> {
    fs::create_dir(folder)
}

#[cfg(test)]
mod tests {
    use super::is_plain;

    #[test]
    fn a_listed_name_leads_nowhere_but_below_the_top_and_never_into_gits_folder() {
        for refused in [
            "",
            "/etc/x",
            "a//b",
            "../x",
            "a/../x",
            "a/.",
            ".git/config",
            "a/.GIT/hooks/x",
            ".git./x",
            ".git /x",
            ".g\u{200c}it/x",
            "GIT~1/x",
            ".git::$INDEX_ALLOCATION/x",
        ] {
            assert!(!is_plain(refused.as_bytes()), "{refused:?}");
        }
        for name in [
            "a",
            "새 폴더/새 것.md",
            ".gitignore",
            "a/.github/x",
            "...",
            " ",
            "한글",
        ] {
            assert!(is_plain(name.as_bytes()), "{name:?}");
        }
    }
}
