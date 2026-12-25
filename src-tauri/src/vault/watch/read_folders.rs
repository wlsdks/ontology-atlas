//! Linux watches one folder at a time, so watching a vault with everything below it asks the kernel
//! for each folder of `node_modules`, `.git` and a build's output too. This watches the folders the
//! app reads, and follows folders as they are made, renamed and removed.

use std::collections::BTreeSet;
use std::ffi::OsStr;
use std::fs;
use std::ops::Bound;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Instant;

use notify_debouncer_full::notify::event::{CreateKind, ModifyKind, RemoveKind};
use notify_debouncer_full::notify::{self, ErrorKind, Event, EventKind, RecursiveMode};
use notify_debouncer_full::{DebounceEventResult, DebouncedEvent};

use super::{VaultDebouncer, new_debouncer};
use crate::vault::walk::{VAULT_CACHE_DIR_TAG, VAULT_WALK_MAX_DEPTH, vault_walk_skips_directory};

/// Read whole, though a vault walk enters no hidden folder.
const ATLAS_FOLDER: &str = ".ontology-atlas";
/// Read for its `config.toml` alone.
const CODEX_FOLDER: &str = ".codex";

/// A running watcher; dropping it ends the watch.
pub(super) struct RunningWatcher {
    #[expect(
        dead_code,
        reason = "holding it is the behaviour: dropping the debouncer stops the watcher"
    )]
    watched: Arc<Mutex<Option<Watched>>>,
}

struct Watched {
    debouncer: VaultDebouncer,
    folders: ReadFolders,
}

/// Watches the folders of `root` the app reads, and hands on every answer after the watch follows
/// what the answer says of folders, so whoever then lists a new folder misses nothing in it.
pub(super) fn run_watcher(
    root: &Path,
    mut tell: impl FnMut(DebounceEventResult) + Send + 'static,
) -> notify::Result<RunningWatcher> {
    let watched = Arc::new(Mutex::new(None::<Watched>));
    // Held until every folder is watched: an answer that comes meanwhile waits for it.
    let mut starting = watched.lock().unwrap_or_else(PoisonError::into_inner);
    let followed = Arc::downgrade(&watched);
    let mut debouncer = new_debouncer(move |result: DebounceEventResult| {
        let Some(watched) = followed.upgrade() else {
            return;
        };
        let result = result.and_then(|events| {
            let mut watched = watched.lock().unwrap_or_else(PoisonError::into_inner);
            match watched.as_mut() {
                Some(watched) => watched.follow(events).map_err(|error| vec![error]),
                None => Ok(events),
            }
        });
        tell(result);
    })?;
    let mut folders = ReadFolders::of(root);
    folders.watch_below(&mut debouncer, root)?;
    log::info!("vault watcher holds {} folder(s)", folders.watched.len());
    *starting = Some(Watched { debouncer, folders });
    drop(starting);
    Ok(RunningWatcher { watched })
}

impl Watched {
    /// Adds the files found in a hidden folder that came: no batch names that folder itself.
    fn follow(&mut self, mut events: Vec<DebouncedEvent>) -> notify::Result<Vec<DebouncedEvent>> {
        let found = if events.iter().any(|event| event.need_rescan()) {
            let root = self.folders.root.clone();
            self.folders.watch_below(&mut self.debouncer, &root)?
        } else {
            let mut found = Vec::new();
            let moved: BTreeSet<PathBuf> = events.iter().flat_map(folders_to_look_at).collect();
            for path in &moved {
                self.folders.forget_below(&mut self.debouncer, path);
            }
            for path in &moved {
                found.extend(self.folders.watch_below(&mut self.debouncer, path)?);
            }
            found
        };
        events.extend(found.into_iter().map(|file| {
            let event = Event::new(EventKind::Create(CreateKind::File)).add_path(file);
            DebouncedEvent::new(event, Instant::now())
        }));
        Ok(events)
    }
}

/// The places where `event` may have brought or taken a folder: what was made, removed or renamed,
/// and a folder whose cache tag came or went.
fn folders_to_look_at(event: &DebouncedEvent) -> Vec<PathBuf> {
    let may_be_folder = matches!(
        event.kind,
        EventKind::Create(CreateKind::Folder | CreateKind::Any)
            | EventKind::Remove(RemoveKind::Folder | RemoveKind::Any)
            | EventKind::Modify(ModifyKind::Name(_))
    );
    let may_be_tag =
        may_be_folder || matches!(event.kind, EventKind::Create(_) | EventKind::Remove(_));
    event
        .paths
        .iter()
        .filter_map(|path| {
            if path.file_name() == Some(OsStr::new(VAULT_CACHE_DIR_TAG)) {
                return path.parent().filter(|_| may_be_tag).map(Path::to_path_buf);
            }
            may_be_folder.then(|| path.clone())
        })
        .collect()
}

/// How much of a folder the app reads.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Reach {
    /// By the rule of the vault walk, this many folders below the root.
    Walked(usize),
    /// Every folder below.
    All,
    /// Its own files only.
    Itself,
}

impl Reach {
    /// What the app reads of `name`, a folder in one it reads this much of.
    fn into_folder(self, name: &str) -> Option<Self> {
        match self {
            Self::Walked(0) if name == ATLAS_FOLDER => Some(Self::All),
            Self::Walked(0) if name == CODEX_FOLDER => Some(Self::Itself),
            Self::Walked(depth) => (depth < VAULT_WALK_MAX_DEPTH
                && !vault_walk_skips_directory(name))
            .then_some(Self::Walked(depth + 1)),
            Self::All => Some(Self::All),
            Self::Itself => None,
        }
    }
}

struct ReadFolders {
    root: PathBuf,
    watched: BTreeSet<PathBuf>,
}

impl ReadFolders {
    fn of(root: &Path) -> Self {
        Self {
            root: root.to_path_buf(),
            watched: BTreeSet::new(),
        }
    }

    /// `None` for a folder the app does not read.
    fn reach_of(&self, folder: &Path) -> Option<Reach> {
        let mut reach = Reach::Walked(0);
        let mut above = self.root.clone();
        for name in folder.strip_prefix(&self.root).ok()? {
            if is_pruned(&above, reach) {
                return None;
            }
            reach = reach.into_folder(name.to_str()?)?;
            above.push(name);
        }
        Some(reach)
    }

    /// A renamed folder takes its watches along under the old name, so they end before the new name
    /// is watched. Most are gone with a removed folder, which is no failure.
    fn forget_below(&mut self, debouncer: &mut VaultDebouncer, folder: &Path) {
        let stale: Vec<PathBuf> = self
            .watched
            .range::<Path, _>((Bound::Included(folder), Bound::Unbounded))
            .take_while(|path| path.starts_with(folder))
            .cloned()
            .collect();
        for path in stale {
            let _ = debouncer.unwatch(&path);
            self.watched.remove(&path);
        }
    }

    /// Watches `folder` and each folder below it that the app reads, and names the files of the
    /// hidden ones. A folder is watched before it is listed, so one made meanwhile is seen by one
    /// or the other. A folder that went or may not be read is left out; only the root and the
    /// kernel's limit on watches fail the whole.
    fn watch_below(
        &mut self,
        debouncer: &mut VaultDebouncer,
        folder: &Path,
    ) -> notify::Result<Vec<PathBuf>> {
        let mut hidden_files = Vec::new();
        let is_folder = fs::symlink_metadata(folder).is_ok_and(|metadata| metadata.is_dir());
        if !is_folder && folder == self.root {
            return Err(notify::Error::path_not_found().add_path(self.root.clone()));
        }
        let mut waiting: Vec<(PathBuf, Reach)> = self
            .reach_of(folder)
            .filter(|_| is_folder)
            .map(|reach| (folder.to_path_buf(), reach))
            .into_iter()
            .collect();
        while let Some((folder, reach)) = waiting.pop() {
            match debouncer.watch(&folder, RecursiveMode::NonRecursive) {
                Ok(()) => {}
                Err(error)
                    if folder == self.root || matches!(error.kind, ErrorKind::MaxFilesWatch) =>
                {
                    return Err(error);
                }
                Err(error) => {
                    log::debug!("a folder is not watched: {:?}", error.kind);
                    continue;
                }
            }
            self.watched.insert(folder.clone());
            if is_pruned(&folder, reach) {
                continue;
            }
            let Ok(entries) = fs::read_dir(&folder) else {
                continue;
            };
            let mut below = Vec::new();
            for entry in entries.flatten() {
                let Ok(kind) = entry.file_type() else {
                    continue;
                };
                if kind.is_dir() {
                    let reach = entry
                        .file_name()
                        .to_str()
                        .and_then(|name| reach.into_folder(name));
                    below.extend(reach.map(|reach| (entry.path(), reach)));
                } else if kind.is_file() && !matches!(reach, Reach::Walked(_)) {
                    hidden_files.push(entry.path());
                }
            }
            // Last in, first out: the debouncer keeps its folders sorted and appends fastest.
            below.sort_unstable_by(|(one, _), (other, _)| other.cmp(one));
            waiting.append(&mut below);
        }
        Ok(hidden_files)
    }
}

/// A walk enters no folder with a cache tag. The folder itself stays watched, so its tag going is seen.
fn is_pruned(folder: &Path, reach: Reach) -> bool {
    matches!(reach, Reach::Walked(_))
        && fs::symlink_metadata(folder.join(VAULT_CACHE_DIR_TAG)).is_ok()
}

#[cfg(test)]
mod tests;
