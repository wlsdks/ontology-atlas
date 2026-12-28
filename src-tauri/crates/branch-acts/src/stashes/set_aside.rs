//! Files taken out of the folder in two steps: all of them are renamed into a folder of Atlas's own and
//! compared with the bytes a stash was proved to hold, and only then is one deleted. A program that
//! writes a file by its name meanwhile writes one of its own, which nobody here touches.
//!
//! The folder lies at the top of the worktree, so a rename never crosses to another disk, and also where
//! Git's own folder does. Git ignores it by a rule of its own, and the map passes over it by its name.
//! Its list is on the disk before the first file moves: whoever finds the list, and nobody holding it,
//! puts back what a press left ([`recover`]).

use std::fs::{self, File, TryLockError};
use std::io::{self, ErrorKind, Read};
use std::path::{Path, PathBuf};

use confined_files::fault_points::{Operation, flush, perform, write_whole};
use confined_files::rename_to_free_name;
use shown_changes::held_files::HeldFiles;

use super::file_bytes::{FileBytes, Stamp, Stands, is_nothing};

/// At the top of the worktree.
const FOLDER: &str = ".atlas-set-aside";
const LIST: &str = "list";
const UNNAMED: &str = "list.new";
const RULE: &str = ".gitignore";
/// Files of the person's, each by its place in the list.
const HELD: &str = "held";
/// Files of the last commit that take their places.
const NEXT: &str = "next";
/// The first word of a list.
const FORMAT: &str = "1";
/// Behind the name of a file that came back to a place another program had written to.
const BESIDE: &str = ".atlas-kept";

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

struct Listed {
    name: Vec<u8>,
    /// The digest of the committed file that takes its place.
    next: Option<String>,
}

#[derive(Debug)]
pub(super) struct SetAside {
    top: PathBuf,
    places: Vec<Place>,
    /// As each held file was when its text was compared.
    stamps: Vec<Option<Stamp>>,
    /// Locked as long as the press runs, which a crash ends too.
    list: File,
}

fn folder(top: &Path) -> PathBuf {
    top.join(FOLDER)
}

fn held(top: &Path, at: usize) -> PathBuf {
    folder(top).join(HELD).join(at.to_string())
}

fn next(top: &Path, at: usize) -> PathBuf {
    folder(top).join(NEXT).join(at.to_string())
}

impl SetAside {
    /// Makes the folder ready and writes the list down. No file of the person's has moved yet.
    pub(super) fn begin(top: &Path, places: Vec<Place>) -> io::Result<Self> {
        let made = folder(top);
        // What a press left that ended before its list was whole.
        if fs::symlink_metadata(made.join(LIST)).is_err() {
            let _ = clear_away(top);
        }
        perform(Operation::MakeFolder, &made, || private_folder(&made))?;
        let begun = Self::write(top, &made, places);
        if begun.is_err() {
            let _ = clear_away(top);
        }
        begun
    }

    fn write(top: &Path, made: &Path, places: Vec<Place>) -> io::Result<Self> {
        let rule = made.join(RULE);
        perform(Operation::Write, &rule, || fs::write(&rule, "*\n"))?;
        for kind in [HELD, NEXT] {
            let kind = made.join(kind);
            perform(Operation::MakeFolder, &kind, || fs::create_dir(&kind))?;
        }
        let mut lines = format!("{FORMAT}\0").into_bytes();
        for (at, place) in places.iter().enumerate() {
            if let Some((ready, _)) = &place.committed {
                let next = next(top, at);
                perform(Operation::Create, &next, || copied(ready, &next))?;
            }
            lines.extend_from_slice(&place.name);
            let digest = place.committed.as_ref().map(|(_, bytes)| &bytes.digest);
            lines.extend(format!("\0{}\0", digest.map_or("", String::as_str)).bytes());
        }
        // Whole and locked before it has its name: whoever finds it unlocked finds a press that ended.
        let (unnamed, path) = (made.join(UNNAMED), made.join(LIST));
        let mut list = perform(Operation::Create, &unnamed, || File::create_new(&unnamed))?;
        perform(Operation::Lock, &unnamed, || list.lock())?;
        write_whole(&mut list, &lines, &unnamed)?;
        flush(&unnamed, || list.sync_all())?;
        perform(Operation::Rename, &path, || fs::rename(&unnamed, &path))?;
        Ok(Self {
            top: top.to_path_buf(),
            stamps: places.iter().map(|_| None).collect(),
            places,
            list,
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
        let stands = Stands::at(&self.path(&place.name));
        match (&place.committed, stands) {
            // A folder of the last commit may stand where a file of the person's was.
            (None, Ok(Stands::Nothing | Stands::Other)) => true,
            (Some((_, bytes)), Ok(Stands::File(found))) => found.digest == bytes.digest,
            _ => false,
        }
    }

    fn path(&self, name: &[u8]) -> PathBuf {
        HeldFiles::of(&self.top).path(name)
    }

    fn take(&mut self, at: usize) -> Result<(), Trouble> {
        let Some(place) = self.places.get(at) else {
            return Ok(());
        };
        let path = self.path(&place.name);
        let written = || Trouble::Written(place.name.clone());
        let unmovable = |_| Trouble::Unmovable(place.name.clone());
        if !is_below_folders(&self.top, &path) {
            return Err(written());
        }
        if let Some(mine) = &place.mine {
            let held = held(&self.top, at);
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
            let next = next(&self.top, at);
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

    /// Puts all of it back as it was. Answers whether every file has its own place again; one whose
    /// place was written to meanwhile stands beside it.
    pub(super) fn put_back(self) -> bool {
        let listed: Vec<_> = self.places.iter().map(Listed::of).collect();
        let beside = put_back(&self.top, &listed);
        self.closed() && beside.is_empty()
    }

    /// Deletes what was set aside, once all of it is the same as in the stash. A file that a program
    /// still had open and wrote to after it was compared is put back instead.
    pub(super) fn delete(self) {
        for (at, (place, stamp)) in self.places.iter().zip(&self.stamps).enumerate() {
            let held = held(&self.top, at);
            let Some(mine) = &place.mine else {
                continue;
            };
            let is_same = |now: Stamp| {
                Some(&now) == stamp.as_ref()
                    || Stands::at(&held).is_ok_and(|now| now == Stands::File(mine.clone()))
            };
            if Stamp::of(&held).is_ok_and(is_same) {
                let _ = perform(Operation::Remove, &held, || fs::remove_file(&held));
            } else {
                let _ = stood_beside(&self.top, at, &place.name);
            }
        }
        for place in self.places.iter().filter(|it| it.committed.is_none()) {
            remove_empty_folders_above(&self.top, &self.path(&place.name));
        }
        self.closed();
    }

    /// Lets go of the list first: Windows deletes no file that is open.
    fn closed(self) -> bool {
        let top = self.top;
        drop(self.list);
        clear_away(&top).is_ok()
    }
}

impl Listed {
    fn of(place: &Place) -> Self {
        Self {
            name: place.name.clone(),
            next: place
                .committed
                .as_ref()
                .map(|(_, bytes)| bytes.digest.clone()),
        }
    }

    /// What a press wrote down; `None` for a list of another kind.
    fn all(list: &mut File) -> Option<Vec<Self>> {
        let mut text = Vec::new();
        list.read_to_end(&mut text).ok()?;
        let mut words = text.split(|byte| *byte == 0);
        if words.next() != Some(FORMAT.as_bytes()) {
            return None;
        }
        let words: Vec<&[u8]> = words.collect();
        let (pairs, _) = words.as_chunks::<2>();
        let listed = pairs.iter().map(|[name, next]| Self {
            name: name.to_vec(),
            next: (!next.is_empty()).then(|| String::from_utf8_lossy(next).into_owned()),
        });
        Some(listed.collect())
    }
}

/// Puts back what a press that was cut off left set aside. Answers the files that could not have their
/// places again, each by the name it has now. Nothing where a press still runs.
pub(crate) fn recover(top: &Path) -> io::Result<Vec<Vec<u8>>> {
    let made = folder(top);
    let path = made.join(LIST);
    // Whoever sent the folder may have put a link there.
    let is_folder = |path: &Path| fs::symlink_metadata(path).is_ok_and(|found| found.is_dir());
    if !is_folder(&made) {
        return Ok(Vec::new());
    }
    let mut list = match File::options().read(true).write(true).open(&path) {
        Ok(list) => list,
        Err(error) if is_nothing(&error) => return Ok(Vec::new()),
        Err(error) => return Err(error),
    };
    match list.try_lock() {
        Ok(()) => {}
        Err(TryLockError::WouldBlock) => return Ok(Vec::new()),
        Err(TryLockError::Error(error)) => return Err(error),
    }
    let listed = Listed::all(&mut list).unwrap_or_default();
    let is_ours = [HELD, NEXT].iter().all(|kind| is_folder(&made.join(kind)));
    let beside = if is_ours && listed.iter().all(|one| is_plain(&one.name)) {
        put_back(top, &listed)
    } else {
        log::warn!("a list of set-aside files is none that Atlas wrote");
        Vec::new()
    };
    drop(list);
    let _ = clear_away(top);
    Ok(beside)
}

/// Whether `name` leads to a place below the top, and not into Git's own folder in any spelling some
/// disk takes for it. The list came with the folder, which anybody may have sent.
fn is_plain(name: &[u8]) -> bool {
    name.split(|byte| *byte == b'/').all(|part| {
        // Some disks pass over letters nobody sees, and over dots and spaces at the end.
        let seen = part.iter().copied().filter(u8::is_ascii_graphic);
        let seen = seen.collect::<Vec<u8>>().to_ascii_lowercase();
        let is_git = seen
            .strip_prefix(b".git")
            .is_some_and(|rest| rest.starts_with(b":") || rest.iter().all(|byte| *byte == b'.'));
        let leads_up = [&b"."[..], b".."].contains(&part.trim_ascii());
        let is_windows_path = cfg!(windows) && part.iter().any(|byte| b"\\:".contains(byte));
        !(part.is_empty() || leads_up || is_git || seen.starts_with(b"git~") || is_windows_path)
    })
}

/// The files that have no place of their own again, by the names they have now.
fn put_back(top: &Path, listed: &[Listed]) -> Vec<Vec<u8>> {
    let files = HeldFiles::of(top);
    // Atlas's own files first, or they would stand in the way of a folder.
    for (at, one) in listed.iter().enumerate() {
        let path = files.path(&one.name);
        let next = next(top, at);
        let is_placed = one.next.is_some() && fs::symlink_metadata(&next).is_err();
        if !is_placed || !is_below_folders(top, &path) {
            continue;
        }
        let moved = perform(Operation::Rename, &path, || fs::rename(&path, &next));
        let is_ours = || match Stands::at(&next) {
            Ok(Stands::File(found)) => Some(&found.digest) == one.next.as_ref(),
            _ => false,
        };
        if moved.is_ok() && !is_ours() {
            // Written since: it stays, and what was there before comes beside it.
            let _ = perform(Operation::Rename, &path, || {
                rename_to_free_name(&next, &path)
            });
        }
    }
    let mut beside = Vec::new();
    for (at, one) in listed.iter().enumerate() {
        if fs::symlink_metadata(held(top, at)).is_ok() {
            beside.extend(stood_beside(top, at, &one.name));
        }
    }
    beside
}

/// Gives the held file `at` its place `name` back, or one beside it, which is answered then.
fn stood_beside(top: &Path, at: usize, name: &[u8]) -> Option<Vec<u8>> {
    let files = HeldFiles::of(top);
    let held = held(top, at);
    let numbered = (2..100).map(|number| format!("{BESIDE}-{number}"));
    let endings = [String::new(), BESIDE.to_string()]
        .into_iter()
        .chain(numbered);
    for ending in endings {
        let given = [name, ending.as_bytes()].concat();
        let path = files.path(&given);
        if !is_below_folders(top, &path) {
            break;
        }
        remove_empty_folders(&path);
        if let Some(above) = path.parent()
            && fs::create_dir_all(above).is_err()
        {
            break;
        }
        match perform(Operation::Rename, &path, || {
            rename_to_free_name(&held, &path)
        }) {
            Ok(()) => return (!ending.is_empty()).then_some(given),
            Err(error) if error.kind() == ErrorKind::AlreadyExists => {}
            Err(_) => break,
        }
    }
    // It stays where it is, and so does the list: the next look tries again.
    Some(
        [FOLDER, "/", HELD, "/", &at.to_string()]
            .concat()
            .into_bytes(),
    )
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

/// Takes Atlas's folder away. Not as long as a file of the person's is in it: neither the list nor
/// that file goes then.
fn clear_away(top: &Path) -> io::Result<()> {
    let folder = folder(top);
    match fs::symlink_metadata(&folder) {
        Ok(found) if found.is_dir() => {}
        Ok(_) => return Err(ErrorKind::AlreadyExists.into()),
        Err(error) if is_nothing(&error) => return Ok(()),
        Err(error) => return Err(error),
    }
    let gone = |name: &str, take: fn(&Path) -> io::Result<()>| {
        let path = folder.join(name);
        match perform(Operation::Remove, &path, || take(&path)) {
            Err(error) if !is_nothing(&error) => Err(error),
            _ => Ok(()),
        }
    };
    gone(HELD, |path| fs::remove_dir(path))?;
    gone(NEXT, |path| fs::remove_dir_all(path))?;
    gone(UNNAMED, |path| fs::remove_file(path))?;
    gone(LIST, |path| fs::remove_file(path))?;
    gone(RULE, |path| fs::remove_file(path))?;
    fs::remove_dir(&folder)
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
