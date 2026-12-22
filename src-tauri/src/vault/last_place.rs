//! Where the map was last looked at, one small record per folder, so a relaunch opens there.
//!
//! The records live in `<app data>/last-places/<format>/last-places.json`, beside the folder
//! grants, because the page's web storage may not reach the disk before Cmd+Q, which runs no page
//! code. A build of another format keeps its own folder beside this one, so neither replaces the
//! other's places; `<app data>/last-places.json`, where builds before format folders kept them, is
//! read while this build has none and never written. A folder no build opened for 30 days goes
//! (Q53). A write goes through the blocking pool and a temporary file plus rename, so the exit
//! drain finishes one in flight.
//!
//! A record holds only what the page sent back from its own address and cameras: map address
//! values and camera numbers. It is keyed by a hash of the folder's path, so the file names no
//! folder the grants list does not already name. Losing it loses nothing: the next look writes it
//! again, and a folder taken off the app's list loses its record with its index.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::blocking::run_blocking;
use crate::vault::scope::canonical_root;

/// The record format, and the name of this build's folder; another value reads as no record.
const VERSION: u32 = 1;
const FILE_NAME: &str = "last-places.json";
const FORMATS_FOLDER: &str = "last-places";
/// Another build's places go once no build opened them for this long (Q53).
const OTHER_FORMAT_UNOPENED_AFTER: Duration = Duration::from_hours(720);
/// A record above this many bytes drops its expanded parents (`open`) first, and is refused if it
/// is still above it.
const RECORD_MAX_BYTES: usize = 8_000;
/// The file keeps this many folders' records, the newest by `savedAt`, so it stays under 64 KiB.
const RECORDS_KEPT: usize = 8;
/// The address key whose list of slugs grows with what the person opened.
const EXPANDED_PARENTS: &str = "open";
/// The address keys a place may hold, as `LAST_PLACE_KEYS` in `src/shared/lib/navigation/last-place.ts`
/// lists them (`scope-registry.contract.test.ts` holds the two lists equal). Any other key, such as a
/// one-time act that opens the agent panel or the editor, is no record the page wrote.
const PLACE_KEYS: [&str; 10] = [
    "p", "open", "realm", "c", "pathFrom", "pathTo", "mode", "impact", "recent", "lens",
];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct FlatCamera {
    x: f64,
    y: f64,
    scale: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct HexCamera {
    bx: f64,
    by: f64,
    zoom: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct NeuralCamera {
    x: f64,
    y: f64,
    scale: f64,
    yaw: f64,
    pitch: f64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Cameras {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    flat: Option<FlatCamera>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    hex: Option<HexCamera>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    neural: Option<NeuralCamera>,
}

/// One folder's last place: the map address values that decide its picture and each view's camera.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct LastPlace {
    v: u32,
    /// Stamped here on every write; what the page sends is ignored.
    #[serde(default)]
    saved_at: u64,
    place: BTreeMap<String, String>,
    #[serde(default)]
    cameras: Cameras,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct PlacesFile {
    v: u32,
    places: BTreeMap<String, LastPlace>,
}

fn positive(value: f64) -> bool {
    value.is_finite() && value > 0.0
}

impl Cameras {
    fn valid(&self) -> bool {
        let flat = self
            .flat
            .as_ref()
            .is_none_or(|c| c.x.is_finite() && c.y.is_finite() && positive(c.scale));
        let hex = self
            .hex
            .as_ref()
            .is_none_or(|c| c.bx.is_finite() && c.by.is_finite() && positive(c.zoom));
        // The dome always looks down at the cloud; its own limits sit inside this quarter turn.
        let neural = self.neural.as_ref().is_none_or(|c| {
            c.x.is_finite()
                && c.y.is_finite()
                && positive(c.scale)
                && c.yaw.is_finite()
                && (0.0..=std::f64::consts::FRAC_PI_2).contains(&c.pitch)
        });
        flat && hex && neural
    }
}

impl LastPlace {
    fn valid(&self) -> bool {
        self.v == VERSION
            && self
                .place
                .keys()
                .all(|key| PLACE_KEYS.contains(&key.as_str()))
            && self.cameras.valid()
    }

    fn bytes(&self) -> usize {
        serde_json::to_vec(self).map_or(usize::MAX, |json| json.len())
    }

    /// Within the record bound, dropping the expanded parents first; `None` when still above it.
    fn bounded(mut self) -> Option<Self> {
        if self.bytes() > RECORD_MAX_BYTES {
            self.place.remove(EXPANDED_PARENTS);
        }
        (self.bytes() <= RECORD_MAX_BYTES).then_some(self)
    }
}

/// The file's key for a folder: a digest of its path, so the file names no folder by itself.
fn key_of(root: &Path) -> String {
    crate::lower_hex::lower_hex(&Sha256::digest(root.to_string_lossy().as_bytes()))
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| {
            u64::try_from(since.as_millis()).unwrap_or(u64::MAX)
        })
}

/// The records file of this build's format. Every read-modify-write holds `LOCK`, so two writes
/// queue and the last one wins.
pub(crate) struct PlacesStore {
    path: PathBuf,
    /// Where builds before format folders kept the records; read until this build writes its own.
    earlier: Option<PathBuf>,
}

static LOCK: Mutex<()> = Mutex::new(());
static STORE: OnceLock<PathBuf> = OnceLock::new();

/// Where builds before format folders kept the records, `<app data>/last-places.json`; this
/// build's own file is beside it. Set once at launch, which counts as opening this build's places
/// and removes what other builds left unopened.
pub(crate) fn initialize(path: PathBuf) {
    let store = PlacesStore::at(path.clone());
    store.mark_opened();
    store.prune_other_formats(SystemTime::now());
    let _ = STORE.set(path);
}

fn store() -> Result<PlacesStore, String> {
    STORE
        .get()
        .map(|path| PlacesStore::at(path.clone()))
        .ok_or_else(|| "last-place-store-unavailable".to_string())
}

impl PlacesStore {
    /// The store beside `earlier`, the file builds before format folders kept.
    pub(crate) fn at(earlier: PathBuf) -> Self {
        let path = earlier
            .with_file_name(FORMATS_FOLDER)
            .join(VERSION.to_string())
            .join(FILE_NAME);
        Self {
            path,
            earlier: Some(earlier),
        }
    }

    /// The store as builds before format folders kept it, at the shared path itself.
    #[cfg(test)]
    pub(crate) fn earlier_build(path: PathBuf) -> Self {
        Self {
            path,
            earlier: None,
        }
    }

    #[cfg(test)]
    pub(crate) fn path(&self) -> &Path {
        &self.path
    }

    fn formats_folder(&self) -> Option<&Path> {
        self.path.parent()?.parent()
    }

    fn mark_opened(&self) {
        if let Ok(file) = std::fs::File::options().write(true).open(&self.path) {
            let _ = file.set_modified(SystemTime::now());
        }
    }

    /// Removes each other format's folder, and the file builds before format folders kept, that no
    /// build opened for `OTHER_FORMAT_UNOPENED_AFTER`. A folder holding anything but its records
    /// file is left as it is.
    pub(crate) fn prune_other_formats(&self, now: SystemTime) {
        let unopened = |file: &Path| {
            std::fs::symlink_metadata(file)
                .and_then(|meta| meta.modified())
                .ok()
                .and_then(|opened| now.duration_since(opened).ok())
                .is_some_and(|age| age > OTHER_FORMAT_UNOPENED_AFTER)
        };
        if let Some(earlier) = &self.earlier
            && unopened(earlier)
        {
            let _ = std::fs::remove_file(earlier);
        }
        let own = self.path.parent();
        let Some(Ok(entries)) = self.formats_folder().map(std::fs::read_dir) else {
            return;
        };
        for folder in entries.flatten().map(|entry| entry.path()) {
            if Some(folder.as_path()) == own {
                continue;
            }
            let holds_only_records = std::fs::read_dir(&folder)
                .is_ok_and(|inside| inside.flatten().all(|entry| entry.file_name() == FILE_NAME));
            if holds_only_records && unopened(&folder.join(FILE_NAME)) {
                let _ = std::fs::remove_file(folder.join(FILE_NAME));
                let _ = std::fs::remove_dir(&folder);
            }
        }
    }

    /// A file that is missing, damaged or of another format reads as no records. While this build
    /// has written none, the places an earlier build kept at the shared path are read.
    fn load(&self) -> PlacesFile {
        let bytes = match std::fs::read(&self.path) {
            Ok(bytes) => bytes,
            Err(_) => match self.earlier.as_deref().map(std::fs::read) {
                Some(Ok(bytes)) => bytes,
                _ => return PlacesFile::default(),
            },
        };
        match serde_json::from_slice::<PlacesFile>(&bytes) {
            Ok(file) if file.v == VERSION => file,
            _ => PlacesFile::default(),
        }
    }

    fn save(&self, file: &PlacesFile) -> Result<(), String> {
        if let Some(folder) = self.path.parent() {
            std::fs::create_dir_all(folder).map_err(|error| error.to_string())?;
        }
        let json = serde_json::to_vec(file).map_err(|error| error.to_string())?;
        match ::confined_files::write_file_durably(&self.path, &json) {
            Ok(::confined_files::FolderFlush::Failed(error)) => {
                log::warn!("saved the last places but could not flush their folder: {error}");
                Ok(())
            }
            Ok(_) => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }

    /// The folder's record, or `None` when it has none or the one kept is not valid.
    pub(crate) fn read(&self, root: &Path) -> Option<LastPlace> {
        let _held = LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        self.load()
            .places
            .remove(&key_of(root))
            .filter(LastPlace::valid)
    }

    /// Replaces the folder's record and keeps the newest `RECORDS_KEPT`. Returns what was kept.
    pub(crate) fn write(
        &self,
        root: &Path,
        record: LastPlace,
        now: u64,
    ) -> Result<LastPlace, String> {
        if !record.valid() {
            return Err("last-place-invalid".into());
        }
        let record = LastPlace {
            saved_at: now,
            ..record
        }
        .bounded()
        .ok_or_else(|| "last-place-too-large".to_string())?;
        let _held = LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let mut file = self.load();
        file.v = VERSION;
        file.places.retain(|_, kept| kept.valid());
        file.places.insert(key_of(root), record.clone());
        while file.places.len() > RECORDS_KEPT {
            let oldest = file
                .places
                .iter()
                .min_by_key(|(_, kept)| kept.saved_at)
                .map(|(key, _)| key.clone());
            match oldest {
                Some(key) => file.places.remove(&key),
                None => break,
            };
        }
        self.save(&file)?;
        Ok(record)
    }

    /// Deletes the folder's record; a file without one is left as it is.
    pub(crate) fn forget(&self, root: &Path) -> Result<(), String> {
        let _held = LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let mut file = self.load();
        if file.places.remove(&key_of(root)).is_none() {
            return Ok(());
        }
        self.save(&file)
    }
}

/// A folder taken off the app's folder list loses its last place. The folder may be gone, so the
/// path is canonical when it still resolves and is used as given otherwise, as the undo store does.
pub(crate) fn forget(root: &Path) {
    let Ok(store) = store() else {
        return;
    };
    let root = crate::verbatim::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    if let Err(error) = store.forget(&root) {
        log::warn!("the last place could not be deleted: {error}");
    }
}

/// The granted folder's last place, or `None`. Asked only once the page has verified the folder.
#[tauri::command]
pub(crate) async fn last_place_read(root_path: String) -> Result<Option<LastPlace>, String> {
    run_blocking(move || {
        let root = canonical_root(&root_path)?;
        Ok(store()?.read(&root))
    })
    .await
}

/// Keeps `record` as the granted folder's last place.
#[tauri::command]
pub(crate) async fn last_place_write(root_path: String, record: LastPlace) -> Result<(), String> {
    run_blocking(move || {
        let root = canonical_root(&root_path)?;
        store()?.write(&root, record, now_ms()).map(|_| ())
    })
    .await
}

#[cfg(test)]
mod tests;
