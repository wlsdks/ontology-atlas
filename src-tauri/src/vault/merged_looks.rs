//! Where a person stopped reading the merged changes, one bookmark per folder and per branch of the
//! code it is about, so Review opens on what was merged after it.
//!
//! It is kept beside the last places (`last_place`), in `<app data>/merged-looks/<format>/`, and like
//! one it answers nothing about the ontology: losing it shows today's changes again. It names no
//! folder and no branch, since both keys are digests. A folder taken off the app's list loses its
//! bookmarks.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{OnceLock, PoisonError};
use std::time::SystemTime;

use serde::{Deserialize, Serialize};

use super::last_place::{LOCK, key_of, now_ms};

#[cfg(test)]
mod tests;

const VERSION: u32 = 1;
const FORMATS_FOLDER: &str = "merged-looks";
const FILE_NAME: &str = "merged-looks.json";
const FOLDERS_KEPT: usize = 64;
const LINES_KEPT: usize = 16;
/// A person gone this long starts a new visit, which lists what was merged after the last one.
const AWAY_MS: u64 = 30 * 60 * 1_000;

/// The newest commit that was on screen, and when.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Look {
    pub(crate) tip: String,
    pub(crate) at_ms: u64,
}

/// `seen` moves while a visit reads; `base`, where that visit's list starts, stays until the next.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Looks {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) earlier: Option<Look>,
    /// `None` during the first visit.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) base: Option<Look>,
    seen: Look,
}

impl Looks {
    /// As they stand at `now`: a visit that starts lists from where the last one stopped. A visit
    /// that found nothing new leaves `earlier`, so the look before is of the last list that held
    /// something. A clock set back far enough starts a visit too, or the list would wait for that
    /// day to come again.
    fn at(self, now: u64) -> Self {
        if now.abs_diff(self.seen.at_ms) < AWAY_MS {
            return self;
        }
        let found_nothing = |base: &Look| base.tip == self.seen.tip;
        Self {
            earlier: if self.base.as_ref().is_some_and(found_nothing) {
                self.earlier
            } else {
                self.base
            },
            base: Some(self.seen.clone()),
            seen: self.seen,
        }
    }
}

/// What the page says once a person has read the list: the branch it is of, by the key the read gave
/// it, and the newest commit on screen.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct SeenMerges {
    line: String,
    tip: String,
}

impl SeenMerges {
    fn is_valid(&self) -> bool {
        let is_hex = |text: &str| text.bytes().all(|byte| byte.is_ascii_hexdigit());
        self.line.len() == 64
            && is_hex(&self.line)
            && matches!(self.tip.len(), 40 | 64)
            && is_hex(&self.tip)
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct LooksFile {
    v: u32,
    folders: BTreeMap<String, BTreeMap<String, Looks>>,
}

struct LooksStore {
    path: PathBuf,
}

static STORE: OnceLock<PathBuf> = OnceLock::new();

/// Set once at launch, which counts as opening this build's bookmarks.
pub(super) fn initialize(app_data: &Path) {
    let store = LooksStore::in_folder(app_data);
    let now = SystemTime::now();
    ::confined_files::mark_opened(&store.path, now);
    let formats = app_data.join(FORMATS_FOLDER);
    ::confined_files::prune_other_formats(&formats, VERSION, &[FILE_NAME], now);
    let _ = STORE.set(store.path);
}

fn store() -> Option<LooksStore> {
    STORE.get().map(|path| LooksStore { path: path.clone() })
}

impl LooksStore {
    fn in_folder(app_data: &Path) -> Self {
        Self {
            path: app_data
                .join(FORMATS_FOLDER)
                .join(VERSION.to_string())
                .join(FILE_NAME),
        }
    }

    /// A file that is missing, damaged or of another format reads as no bookmarks.
    fn load(&self) -> LooksFile {
        std::fs::read(&self.path)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<LooksFile>(&bytes).ok())
            .filter(|file| file.v == VERSION)
            .unwrap_or_default()
    }

    fn save(&self, file: &LooksFile) -> Result<(), String> {
        if let Some(folder) = self.path.parent() {
            std::fs::create_dir_all(folder).map_err(|error| error.to_string())?;
        }
        let json = serde_json::to_vec(file).map_err(|error| error.to_string())?;
        match ::confined_files::write_file_durably(&self.path, &json) {
            Ok(::confined_files::FolderFlush::Failed(error)) => {
                log::warn!("saved the merged looks but could not flush their folder: {error}");
                Ok(())
            }
            Ok(_) => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }

    fn read(&self, root: &Path, line: &str, now: u64) -> Option<Looks> {
        let _held = LOCK.lock().unwrap_or_else(PoisonError::into_inner);
        let looks = self.load().folders.remove(&key_of(root))?.remove(line)?;
        Some(looks.at(now))
    }

    fn write(&self, root: &Path, seen: SeenMerges, now: u64) -> Result<(), String> {
        if !seen.is_valid() {
            return Err("merged-look-invalid".into());
        }
        let _held = LOCK.lock().unwrap_or_else(PoisonError::into_inner);
        let mut file = self.load();
        file.v = VERSION;
        let lines = file.folders.entry(key_of(root)).or_default();
        let look = Look {
            tip: seen.tip,
            at_ms: now,
        };
        let looks = match lines.remove(&seen.line) {
            Some(kept) => Looks {
                seen: look,
                ..kept.at(now)
            },
            None => Looks {
                earlier: None,
                base: None,
                seen: look,
            },
        };
        lines.insert(seen.line, looks);
        keep_newest(lines, LINES_KEPT, |looks| looks.seen.at_ms);
        keep_newest(&mut file.folders, FOLDERS_KEPT, |lines| {
            lines
                .values()
                .map(|looks| looks.seen.at_ms)
                .max()
                .unwrap_or(0)
        });
        self.save(&file)
    }

    fn forget(&self, root: &Path) -> Result<(), String> {
        let _held = LOCK.lock().unwrap_or_else(PoisonError::into_inner);
        let mut file = self.load();
        if file.folders.remove(&key_of(root)).is_none() {
            return Ok(());
        }
        self.save(&file)
    }
}

fn keep_newest<V>(kept: &mut BTreeMap<String, V>, most: usize, at: impl Fn(&V) -> u64) {
    while kept.len() > most {
        let oldest = kept
            .iter()
            .min_by_key(|(_, value)| at(value))
            .map(|(key, _)| key.clone());
        let Some(oldest) = oldest else { return };
        kept.remove(&oldest);
    }
}

/// The bookmarks of one branch as they stand now; `None` before the first was kept.
pub(crate) fn looks_at(root: &Path, line: &str) -> Option<Looks> {
    store()?.read(root, line, now_ms())
}

pub(super) fn keep(root: &Path, seen: SeenMerges) -> Result<(), String> {
    store()
        .ok_or("merged-look-store-unavailable")?
        .write(root, seen, now_ms())
}

/// `root` as `last_place` spells a folder that may be gone.
pub(super) fn forget(root: &Path) {
    if let Some(Err(error)) = store().map(|store| store.forget(root)) {
        log::warn!("the merged looks could not be deleted: {error}");
    }
}
