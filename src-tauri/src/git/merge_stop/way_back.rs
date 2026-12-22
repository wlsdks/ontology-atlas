//! What a press can take back while Git has not done its part: the files it set aside, and the
//! person's index as it was.

use std::collections::BTreeSet;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use super::entries::{Entry, Index, put, put_as_in, when_free};
use crate::coded_error::coded;
use crate::git::held_text::{Act, Aside, Left};

/// The index file before the press, so that a press Git refuses leaves every entry and every mark on
/// it as they were. Atlas writes it back as Git writes one: under Git's own lock, whole.
pub(super) struct IndexBefore<'a> {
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
        put(self.repo_root, entries)
    }

    /// An entry that another program made since stands.
    pub(super) fn put_back(&self, known: &Index) -> Result<(), String> {
        if self.after == *known || self.put_whole_back(known)? {
            return Ok(());
        }
        let now = Index::read(self.repo_root)?;
        let names = self.after.entries.keys().chain(known.entries.keys());
        let names: BTreeSet<&str> = names
            .chain(known.unmerged.keys())
            .map(String::as_str)
            .filter(|name| !self.after.is_same_at(name, known))
            .filter(|name| self.after.is_same_at(name, &now))
            .collect();
        put_as_in(
            self.repo_root,
            &names.into_iter().collect::<Vec<_>>(),
            known,
        )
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
pub(super) struct SetAside {
    act: Act,
    files: Vec<OneAside>,
}

struct OneAside {
    path: String,
    aside: Aside,
    /// What Git wrote in its place.
    written: Left,
}

impl SetAside {
    pub(super) fn of(act: Act) -> Self {
        Self {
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
        let aside = Aside::take(repo_root, path, self.act);
        let aside =
            aside.map_err(|error| coded("git-command-failed", format!("{path}: {error}")))?;
        let is_as_seen = as_seen.is_still(&Left::read(repo_root, aside.path()));
        self.files.push(OneAside {
            path: path.to_string(),
            aside,
            written: Left::Nothing,
        });
        Ok(is_as_seen)
    }

    /// Notes what stands in the places now.
    pub(super) fn note(&mut self, repo_root: &Path) {
        for file in &mut self.files {
            file.written = Left::read(repo_root, &file.path);
        }
    }

    /// Every file back in its place. One whose place somebody else took stays aside, and the error
    /// names where.
    pub(super) fn give_back(self, repo_root: &Path) -> Result<(), String> {
        let mut failed = Vec::new();
        for OneAside {
            path,
            aside,
            written,
        } in self.files
        {
            take_away(repo_root, &path, self.act, &written);
            failed.extend(aside.give_back().err());
        }
        failed.into_iter().next().map_or(Ok(()), Err)
    }

    /// The press is done, and what the person was told of goes.
    pub(super) fn throw_away(self) {
        for file in self.files {
            file.aside.throw_away();
        }
    }
}

/// Removes what stands at `path` when it is what Git wrote there.
fn take_away(repo_root: &Path, path: &str, act: Act, written: &Left) {
    if *written == Left::Nothing {
        return;
    }
    if let Ok(copy) = Aside::take(repo_root, path, act)
        && written.is_still(&Left::read(repo_root, copy.path()))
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
