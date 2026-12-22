//! What a press can take back while Git has not done its part: the files it set aside, and the
//! person's index as it was.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use super::entries::{Index, when_free};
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
    /// The entries as the press left them, once it has changed some.
    after: Option<Index>,
}

impl<'a> IndexBefore<'a> {
    pub(super) fn read(repo_root: &'a Path, git_dir: &Path) -> Result<Self, String> {
        let file = git_dir.join("index");
        let read = || {
            let written = fs::metadata(&file)?.modified()?;
            Ok((fs::read(&file)?, written))
        };
        let (bytes, written) = read().map_err(|error| not_kept(&error))?;
        Ok(Self {
            repo_root,
            file,
            bytes,
            written,
            after: None,
        })
    }

    /// Notes what the press made of it: any other entries later are another program's.
    pub(super) fn note(&mut self) -> Result<(), String> {
        self.after = Some(Index::read(self.repo_root)?);
        Ok(())
    }

    /// `false` when another program has changed it since; its entries then stand.
    pub(super) fn put_back(&self) -> Result<bool, String> {
        let Some(after) = &self.after else {
            return Ok(true);
        };
        when_free(|| {
            let lock = Lock::take(self.file.with_extension("lock")).map_err(|it| not_kept(&it))?;
            if Index::read(self.repo_root)? != *after {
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
