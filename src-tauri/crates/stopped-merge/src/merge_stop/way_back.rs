//! What a press can take back while Git has not done its part: the files it set aside, and the
//! person's index as it was.

use std::collections::BTreeSet;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use act_door::Turn;

use super::entries::{Entry, Index, put, put_as_in, when_free};
use atlas_contract::coded_error::coded;
use git_review::discard::clear;
use git_review::held_text::{Act, Aside, Left, is_free, on_another_disk};

/// The index file before the press, so that a press Git refuses leaves every entry and every mark on
/// it as they were. Atlas writes it back as Git writes one: under Git's own lock, whole.
pub(super) struct IndexBefore<'a> {
    turn: &'a Turn,
    repo_root: &'a Path,
    file: PathBuf,
    bytes: Vec<u8>,
    /// Git compares it with the times of the files to tell which it has to read again.
    written: SystemTime,
    /// The entries as the press makes them.
    after: Index,
}

/// Git may write the same entries again at any moment, as `git status` does with their times.
const READS_OF_AN_INDEX: usize = 3;

impl<'a> IndexBefore<'a> {
    /// `None` when its entries are no longer the `known` ones.
    pub(super) fn read(
        turn: &'a Turn,
        repo_root: &'a Path,
        git_dir: &Path,
        known: &Index,
    ) -> Result<Option<Self>, String> {
        let file = git_dir.join("index");
        let read = || -> std::io::Result<_> {
            let written = fs::metadata(&file)?.modified()?;
            Ok((fs::read(&file)?, written))
        };
        let read = || read().map_err(|error| not_kept(&error));
        for _ in 0..READS_OF_AN_INDEX {
            let (bytes, written) = read()?;
            if Index::read(repo_root)? != *known {
                return Ok(None);
            }
            if read()? == (bytes.clone(), written) {
                return Ok(Some(Self {
                    turn,
                    repo_root,
                    file,
                    bytes,
                    written,
                    after: known.clone(),
                }));
            }
        }
        Ok(None)
    }

    /// Gives the index `entries` as [`put`] does. Any other entries later are another program's.
    pub(super) fn change(&mut self, entries: &[(&str, Option<&Entry>)]) -> Result<(), String> {
        for (path, entry) in entries {
            self.after.unmerged.remove(*path);
            match entry {
                Some(entry) => self
                    .after
                    .entries
                    .insert((*path).to_string(), (*entry).clone()),
                None => self.after.entries.remove(*path),
            };
        }
        put(self.turn, self.repo_root, entries)
    }

    /// The entries as `known` again, and the names of those that are not.
    pub(super) fn give_back(&self, known: &Index) -> Vec<String> {
        let Err(error) = self.put_back(known) else {
            return Vec::new();
        };
        log::warn!("git: the index is not as before a press: {error}");
        // Nobody can say what it has now, so it has what the press gave it.
        let now = Index::read(self.repo_root);
        let now = now.as_ref().unwrap_or(&self.after);
        let names = self.changed(known).into_iter();
        names
            .filter(|name| !now.is_same_at(name, known))
            .map(str::to_string)
            .collect()
    }

    /// The names that the press gave other entries than the `known` ones.
    fn changed<'k>(&'k self, known: &'k Index) -> BTreeSet<&'k str> {
        let names = self.after.entries.keys().chain(known.entries.keys());
        names
            .chain(known.unmerged.keys())
            .map(String::as_str)
            .filter(|name| !self.after.is_same_at(name, known))
            .collect()
    }

    /// An entry that another program made since stands.
    fn put_back(&self, known: &Index) -> Result<(), String> {
        if self.after == *known || self.put_whole_back(known)? {
            return Ok(());
        }
        let now = Index::read(self.repo_root)?;
        let names = self.changed(known).into_iter();
        let names: Vec<&str> = names
            .filter(|name| self.after.is_same_at(name, &now))
            .collect();
        put_as_in(self.turn, self.repo_root, &names, known)
    }

    /// `false` when it is no longer as the press made it.
    fn put_whole_back(&self, known: &Index) -> Result<bool, String> {
        when_free(|| {
            let lock = Lock::take(self.file.with_extension("lock")).map_err(|it| not_kept(&it))?;
            let now = Index::read(self.repo_root)?;
            if now == *known {
                return Ok(true);
            }
            if now != self.after {
                return Ok(false);
            }
            self.write(lock).map_err(|error| not_kept(&error))?;
            Ok(true)
        })
    }

    fn write(&self, lock: Lock) -> std::io::Result<()> {
        let mut file = fs::File::options().write(true).open(&lock.file)?;
        file.write_all(&self.bytes)?;
        file.sync_all()?;
        file.set_modified(self.written)?;
        drop(file);
        fs::set_permissions(&lock.file, fs::metadata(&self.file)?.permissions())?;
        lock.becomes(&self.file)
    }
}

/// Git's own lock of the index, which goes when this is dropped.
struct Lock {
    file: PathBuf,
    is_held: bool,
}

impl Lock {
    fn take(file: PathBuf) -> std::io::Result<Self> {
        let taken = fs::File::options().write(true).create_new(true).open(&file);
        taken.map_err(|error| std::io::Error::new(error.kind(), format!("index.lock: {error}")))?;
        Ok(Self {
            file,
            is_held: true,
        })
    }

    fn becomes(mut self, index: &Path) -> std::io::Result<()> {
        fs::rename(&self.file, index)?;
        // Whatever stands under the name from now on is another Git's.
        self.is_held = false;
        Ok(())
    }
}

impl Drop for Lock {
    fn drop(&mut self) {
        if self.is_held {
            let _ = fs::remove_file(&self.file);
        }
    }
}

fn not_kept(error: &std::io::Error) -> String {
    coded("git-command-failed", format!("index: {error}"))
}

/// The files a press took out of their places. One that Atlas cannot give back, because it ended first
/// or another file took the place, is found by the next question or list of held texts.
pub(super) struct SetAside<'a> {
    turn: &'a Turn,
    act: Act,
    files: Vec<OneAside>,
}

struct OneAside {
    path: String,
    aside: Aside,
    /// What Git wrote in its place.
    written: Left,
}

impl<'a> SetAside<'a> {
    pub(super) fn of(turn: &'a Turn, act: Act) -> Self {
        Self {
            turn,
            act,
            files: Vec::new(),
        }
    }

    /// Takes the file at `path` away, and says whether it is still `as_seen`. One that is not goes
    /// back with the others.
    pub(super) fn take(
        &mut self,
        repo_root: &Path,
        path: &str,
        as_seen: &Left,
    ) -> Result<bool, String> {
        let aside = Aside::take(self.turn, repo_root, path, self.act);
        let aside = aside.map_err(|error| {
            let other = || coded("git-command-failed", format!("{path}: {error}"));
            on_another_disk(&error).unwrap_or_else(other)
        })?;
        let is_as_seen = as_seen.is_still(&aside.standing());
        self.files.push(OneAside {
            path: path.to_string(),
            aside,
            written: Left::Nothing,
        });
        Ok(is_as_seen)
    }

    /// Notes what the press wrote in the places of `paths`.
    pub(super) fn note(&mut self, repo_root: &Path, paths: &[&str]) {
        let written = self.files.iter_mut();
        for file in written.filter(|file| paths.contains(&file.path.as_str())) {
            file.written = Left::read(repo_root, &file.path);
        }
    }

    /// Whether nobody wrote in the places since.
    pub(super) fn are_as_written(&self, repo_root: &Path) -> bool {
        let mut files = self.files.iter();
        files.all(|file| file.written == Left::read(repo_root, &file.path))
    }

    pub(super) fn has(&self, path: &str) -> bool {
        self.files.iter().any(|file| file.path == path)
    }

    /// Every file back in its place, over what the press wrote there and what Git did before it gave
    /// an abort up. One whose place somebody else took stays aside, and is named; the next question
    /// or list of held texts finds it.
    pub(super) fn give_back(self, repo_root: &Path) -> Vec<String> {
        let mut not_back = Vec::new();
        for OneAside {
            path,
            aside,
            written,
        } in self.files
        {
            take_away(self.turn, repo_root, &path, self.act, &written);
            if self.act == Act::Abort && Left::read(repo_root, &path) != Left::Nothing {
                clear(self.turn, repo_root, "HEAD", &path);
            }
            if let Err(error) = aside.give_back() {
                log::warn!("git: a file stays aside: {error}");
                not_back.push(path);
            }
        }
        not_back
    }

    /// Lets each file go where another stands in its place now, and gives the rest back.
    pub(super) fn throw_away_where_replaced(self, repo_root: &Path) {
        for OneAside { path, aside, .. } in self.files {
            if !is_free(repo_root, &path) {
                aside.throw_away();
            } else if let Err(error) = aside.give_back() {
                log::warn!("git: a file stays aside: {error}");
            }
        }
    }

    /// The press is done, and what the person was told of goes.
    pub(super) fn throw_away(self) {
        for file in self.files {
            file.aside.throw_away();
        }
    }
}

/// Removes what stands at `path` when it is what Git wrote there.
fn take_away(turn: &Turn, repo_root: &Path, path: &str, act: Act, written: &Left) {
    if *written == Left::Nothing {
        return;
    }
    if let Ok(copy) = Aside::take(turn, repo_root, path, act)
        && written.is_still(&copy.standing())
    {
        copy.throw_away();
    }
}

/// Takes away the folders above `path` that nothing stands in any more, as Git does when it removes
/// a file.
pub(super) fn clear_folders(repo_root: &Path, path: &str) {
    let mut folder = Path::new(path).parent();
    while let Some(name) = folder.filter(|name| !name.as_os_str().is_empty()) {
        if fs::remove_dir(repo_root.join(name)).is_err() {
            return;
        }
        folder = name.parent();
    }
}
