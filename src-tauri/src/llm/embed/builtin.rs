// bge-m3 run by candle in a worker process the app starts. Preparing downloads the
// pinned files, has a worker convert and check them, and deletes the download.
// Passages and questions go only to the worker, so they write no audit line; the
// download, the one thing that leaves the computer, writes its lines first.

pub(crate) mod client;
mod convert;
mod disk;
mod download;
mod fetch;
pub(crate) mod infer;
#[cfg(test)]
pub(crate) mod measured;
pub(crate) mod pins;
mod protocol;
mod reference;
pub(crate) mod worker;

use super::EmbedError;
use super::audit;
use disk::{
    file_len, remove_folder_if_present, remove_if_present, sha256_file, store_error, sweep_dir,
    sync_dir, sync_file, write_synced,
};
use download::Downloader;
use fetch::Fetch;
use infer::Encoder;
use machine_calls::disk::free_space;
use pins::{MODEL_NAME, PinnedFile};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, SystemTime};

pub(crate) use download::DownloadReport;

/// The provider in the download's lines, the only lines the built-in model writes.
pub(crate) const BUILTIN_PROVIDER: &str = "built-in";
/// The download's first host; the close line names the hosts its redirects added.
pub(crate) const DOWNLOAD_HOST: &str = "huggingface.co";

const WEIGHTS_FILE: &str = "model-f16.safetensors";
const CONVERTING_FILE: &str = "model-f16.safetensors.converting";
const TOKENIZER_FILE: &str = "tokenizer.json";
/// Written last: without it, or when it disagrees with the pins, nothing is ready.
const MANIFEST_FILE: &str = "manifest.json";
const DOWNLOAD_DIR: &str = "download";
const MODEL_FILES: [&str; 3] = [WEIGHTS_FILE, TOKENIZER_FILE, MANIFEST_FILE];
/// Room left over once preparing has written everything it needs.
const SPACE_MARGIN: u64 = 256 * 1024 * 1024;

/// The download's lines, which name the host it asks first.
pub(crate) struct BuiltinSource {
    host: &'static str,
}

pub(crate) const DOWNLOAD_SOURCE: BuiltinSource = BuiltinSource {
    host: DOWNLOAD_HOST,
};

impl audit::Source for BuiltinSource {
    fn provider(&self) -> &str {
        BUILTIN_PROVIDER
    }

    fn host(&self) -> &str {
        self.host
    }

    fn model(&self) -> &str {
        MODEL_NAME
    }

    fn line_wait(&self) -> Duration {
        super::TIMEOUTS.line_wait
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ModelStage {
    /// Hashing a file already on disk, before asking the network for the rest.
    Verify,
    Download,
    Convert,
    /// A worker loading the converted file and comparing it with the reference vectors.
    Check,
}

/// `done` and `total` are bytes, except in `Check`, which is 0 of 1 until it ends.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct ModelProgress {
    pub stage: ModelStage,
    pub done: u64,
    pub total: u64,
}

/// What a preparation did, kept when it fails: the hosts it asked are in `report`.
#[derive(Debug)]
pub(crate) struct Prepared {
    pub report: DownloadReport,
    pub result: Result<(), EmbedError>,
}

/// Whether the store can be loaded, and if not, why.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Readiness {
    Ready,
    /// Nothing prepared, or a preparation that has not finished.
    NotPrepared,
    /// A manifest that disagrees with this build's pins or with the files on disk:
    /// `revision`, `tokenizer`, `weights-size`, `tokenizer-size` or `manifest`.
    Mismatch(&'static str),
}

/// The model work preparation hands off, so its memory never stays in the app.
trait ModelWork: Sync {
    /// Writes the store's converting file from the downloaded weights.
    fn convert(
        &self,
        store: &ModelStore,
        cancel: &AtomicBool,
        on_progress: &mut dyn FnMut(u64, u64),
    ) -> Result<(), EmbedError>;
    /// Compares the store's two files with the reference vectors; `Cancelled` at a stop.
    fn check(&self, store: &ModelStore, cancel: &AtomicBool) -> Result<(), EmbedError>;
}

/// What `prepare` fetches and who converts and checks it; tests pass a tiny model.
struct Recipe<'a> {
    files: &'a [PinnedFile],
    /// The converted file's size, for the space check.
    converted_bytes: u64,
    free_space: fn(&Path) -> std::io::Result<u64>,
    work: &'a dyn ModelWork,
}

const PINNED: Recipe<'static> = Recipe {
    files: &pins::DOWNLOADS,
    converted_bytes: pins::CONVERTED_BYTES,
    free_space,
    work: &InWorker,
};

/// A worker of this executable; it finds the store by the app's own rule, so only
/// that store can be prepared.
struct InWorker;

impl InWorker {
    fn guard(store: &ModelStore) -> Result<(), EmbedError> {
        if worker::app_store().as_ref() != Some(store) {
            return Err(EmbedError::Store("outside-app-data".into()));
        }
        Ok(())
    }
}

impl ModelWork for InWorker {
    fn convert(
        &self,
        store: &ModelStore,
        cancel: &AtomicBool,
        on_progress: &mut dyn FnMut(u64, u64),
    ) -> Result<(), EmbedError> {
        Self::guard(store)?;
        client::convert_in_worker(&client::SelfLaunch, client::LIMITS, cancel, on_progress)
    }

    fn check(&self, store: &ModelStore, cancel: &AtomicBool) -> Result<(), EmbedError> {
        Self::guard(store)?;
        client::check_in_worker(&client::SelfLaunch, client::LIMITS, cancel)
    }
}

impl Recipe<'_> {
    fn file(&self, name: &str) -> Option<&PinnedFile> {
        self.files.iter().find(|file| file.name == name)
    }
}

#[derive(Debug, Serialize, Deserialize)]
struct Manifest {
    model: String,
    repository: String,
    revision: String,
    weights: ManifestFile,
    tokenizer: ManifestFile,
}

#[derive(Debug, Serialize, Deserialize)]
struct ManifestFile {
    bytes: u64,
    sha256: String,
}

/// Model directories being prepared or deleted in this process, whichever window
/// asked; a second request for the same directory is refused, not queued.
static BUSY: LazyLock<Mutex<HashSet<PathBuf>>> = LazyLock::new(|| Mutex::new(HashSet::new()));

struct Busy(PathBuf);

impl Busy {
    fn claim(dir: &Path) -> Result<Self, EmbedError> {
        let mut busy = BUSY
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if !busy.insert(dir.to_path_buf()) {
            return Err(EmbedError::ModelBusy);
        }
        Ok(Self(dir.to_path_buf()))
    }
}

impl Drop for Busy {
    fn drop(&mut self) {
        BUSY.lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .remove(&self.0);
    }
}

/// The model's directory in the app's data directory for this user account:
/// outside every vault, Git and the cache the index sweep clears.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ModelStore {
    dir: PathBuf,
}

impl ModelStore {
    pub(crate) fn in_app_data(app_data_dir: &Path) -> Self {
        Self::of_format(app_data_dir, pins::MODEL_FORMAT)
    }

    fn of_format(app_data_dir: &Path, format: u32) -> Self {
        Self::at(app_data_dir.join("models").join(folder_name(format)))
    }

    pub(crate) fn at(dir: PathBuf) -> Self {
        Self { dir }
    }

    pub(crate) fn dir(&self) -> &Path {
        &self.dir
    }

    /// Dates the manifest, by which another build knows the model is in use, and removes the
    /// folders of other formats no build opened for 30 days.
    fn note_opened(&self, now: SystemTime) {
        ::confined_files::mark_opened(&self.dir.join(MANIFEST_FILE), now);
        for folder in self.of_other_formats() {
            ::confined_files::prune_unopened_folder(&folder, &MODEL_FILES, now);
        }
    }

    /// The folders beside this one where builds of other formats keep the model.
    fn of_other_formats(&self) -> Vec<PathBuf> {
        let Some(folders) = self
            .dir
            .parent()
            .and_then(|models| fs::read_dir(models).ok())
        else {
            return Vec::new();
        };
        folders
            .flatten()
            .filter(|folder| {
                folder.file_type().is_ok_and(|kind| kind.is_dir())
                    && folder
                        .file_name()
                        .to_str()
                        .and_then(folder_format)
                        .is_some()
            })
            .map(|folder| folder.path())
            .filter(|folder| *folder != self.dir)
            .collect()
    }

    fn weights(&self) -> PathBuf {
        self.dir.join(WEIGHTS_FILE)
    }

    fn tokenizer(&self) -> PathBuf {
        self.dir.join(TOKENIZER_FILE)
    }

    fn download_dir(&self) -> PathBuf {
        self.dir.join(DOWNLOAD_DIR)
    }

    fn converting(&self) -> PathBuf {
        self.dir.join(CONVERTING_FILE)
    }

    /// The worker's half of preparing: the downloaded weights to the converting file.
    fn convert_download(
        &self,
        config: &str,
        cancel: &AtomicBool,
        on_progress: &mut dyn FnMut(u64, u64),
    ) -> Result<(), EmbedError> {
        convert::convert(
            &self.download_dir().join(pins::WEIGHTS.name),
            &infer::config(config)?,
            &self.converting(),
            cancel,
            on_progress,
        )
    }

    pub(crate) fn readiness(&self) -> Readiness {
        self.readiness_for(&PINNED)
    }

    pub(crate) fn is_ready(&self) -> bool {
        self.readiness() == Readiness::Ready
    }

    /// Reads only the manifest and two file sizes: the content was hashed and
    /// synced before the manifest was written.
    fn readiness_for(&self, recipe: &Recipe<'_>) -> Readiness {
        let path = self.dir.join(MANIFEST_FILE);
        let is_file = fs::symlink_metadata(&path).is_ok_and(|meta| meta.is_file());
        let Some(text) = is_file.then(|| fs::read_to_string(&path).ok()).flatten() else {
            return Readiness::NotPrepared;
        };
        let Ok(manifest) = serde_json::from_str::<Manifest>(&text) else {
            return Readiness::Mismatch("manifest");
        };
        if manifest.revision != pins::REVISION || manifest.model != MODEL_NAME {
            return Readiness::Mismatch("revision");
        }
        let pinned = recipe.file(TOKENIZER_FILE);
        if pinned.is_none_or(|pin| {
            pin.sha256 != manifest.tokenizer.sha256 || pin.bytes != manifest.tokenizer.bytes
        }) {
            return Readiness::Mismatch("tokenizer");
        }
        if file_len(&self.weights()) != manifest.weights.bytes {
            return Readiness::Mismatch("weights-size");
        }
        if file_len(&self.tokenizer()) != manifest.tokenizer.bytes {
            return Readiness::Mismatch("tokenizer-size");
        }
        Readiness::Ready
    }

    /// Every byte of the model, in this build's format and any other, a partial download included.
    pub(crate) fn bytes(&self) -> u64 {
        fn walk(dir: &Path) -> u64 {
            let Ok(entries) = fs::read_dir(dir) else {
                return 0;
            };
            entries
                .flatten()
                .map(|entry| match entry.file_type() {
                    Ok(kind) if kind.is_dir() => walk(&entry.path()),
                    Ok(kind) if kind.is_file() => entry.metadata().map_or(0, |meta| meta.len()),
                    _ => 0,
                })
                .sum()
        }
        walk(&self.dir)
            + self
                .of_other_formats()
                .iter()
                .map(|folder| walk(folder))
                .sum::<u64>()
    }

    /// Removes the model, in this build's format and any other, and any partial download. Release the model first: a
    /// running worker maps the weights, and Windows refuses to delete a mapped file.
    pub(crate) fn delete(&self) -> Result<(), EmbedError> {
        let _busy = Busy::claim(&self.dir)?;
        remove_folder_if_present(&self.dir)?;
        self.of_other_formats()
            .iter()
            .try_for_each(|folder| remove_folder_if_present(folder))
    }

    /// Downloads, verifies, converts and checks the model, then deletes the
    /// download. Resumes whatever an earlier run left; returns at once when ready.
    pub(crate) fn prepare(
        &self,
        vault_dir: &Path,
        cancel: &AtomicBool,
        on_progress: &mut dyn FnMut(&ModelProgress),
    ) -> Prepared {
        self.prepare_with(&fetch::HTTPS_ONLY, &PINNED, vault_dir, cancel, on_progress)
    }

    fn prepare_with(
        &self,
        fetch: &dyn Fetch,
        recipe: &Recipe<'_>,
        vault_dir: &Path,
        cancel: &AtomicBool,
        on_progress: &mut dyn FnMut(&ModelProgress),
    ) -> Prepared {
        let mut report = DownloadReport::default();
        let result = self.prepare_steps(fetch, recipe, vault_dir, cancel, on_progress, &mut report);
        Prepared { report, result }
    }

    fn prepare_steps(
        &self,
        fetch: &dyn Fetch,
        recipe: &Recipe<'_>,
        vault_dir: &Path,
        cancel: &AtomicBool,
        on_progress: &mut dyn FnMut(&ModelProgress),
        report: &mut DownloadReport,
    ) -> Result<(), EmbedError> {
        let _busy = Busy::claim(&self.dir)?;
        let ready = self.readiness_for(recipe) == Readiness::Ready;
        self.sweep(recipe, ready)?;
        if ready {
            return Ok(());
        }
        self.check_space(recipe)?;
        let downloads = self.download_dir();
        Downloader {
            fetch,
            files: recipe.files,
            dir: &downloads,
            vault_dir,
            cancel,
            on_progress: &mut *on_progress,
        }
        .run(report)?;
        self.convert_and_check(recipe, &downloads, cancel, on_progress)
    }

    /// Removes what no step will use: a quit can leave the writer's hidden
    /// temporary file, a half-converted file or the download of a ready model.
    /// When not ready, only the download's own files stay.
    fn sweep(&self, recipe: &Recipe<'_>, ready: bool) -> Result<(), EmbedError> {
        sweep_dir(&self.dir, &|name, meta| {
            (name == DOWNLOAD_DIR && meta.is_dir())
                || (ready && MODEL_FILES.contains(&name) && meta.is_file())
        })?;
        if ready {
            return download::remove_download(&self.download_dir());
        }
        let mut names: Vec<String> = vec![download::OPEN_RUN.to_string()];
        for file in recipe.files {
            names.push(file.name.to_string());
            names.push(format!("{}.part", file.name));
        }
        sweep_dir(&self.download_dir(), &|name, meta| {
            meta.is_file() && names.iter().any(|kept| kept == name)
        })
    }

    /// Refuses before the first byte when the volume cannot hold the rest of the
    /// download, the converted file beside it, and the margin.
    fn check_space(&self, recipe: &Recipe<'_>) -> Result<(), EmbedError> {
        let needed = self.space_needed_for(recipe);
        let free = (recipe.free_space)(self.space_probe()).map_err(store_error)?;
        if free < needed {
            return Err(EmbedError::DiskSpace { needed, free });
        }
        Ok(())
    }

    /// What `prepare` would refuse to start without: the rest of the download, the
    /// converted file and the margin; 0 once the model is ready.
    pub(crate) fn space_needed(&self) -> u64 {
        if self.is_ready() {
            return 0;
        }
        self.space_needed_for(&PINNED)
    }

    /// Bytes still free on the volume that will hold the model.
    pub(crate) fn free_bytes(&self) -> Option<u64> {
        (PINNED.free_space)(self.space_probe()).ok()
    }

    /// Every pinned file's size: what a download from nothing fetches.
    pub(crate) fn download_bytes() -> u64 {
        PINNED.files.iter().map(|file| file.bytes).sum()
    }

    /// What a ready store keeps: the converted weights and the tokenizer.
    pub(crate) fn kept_bytes() -> u64 {
        PINNED.converted_bytes + pins::TOKENIZER.bytes
    }

    fn space_probe(&self) -> &Path {
        self.dir
            .ancestors()
            .find(|dir| dir.is_dir())
            .unwrap_or(&self.dir)
    }

    /// What a download of the pinned files has fetched so far, its parts included; the
    /// converted file and anything else in the store do not count.
    pub(crate) fn downloaded_bytes(&self) -> u64 {
        self.downloaded_for(&PINNED)
    }

    fn downloaded_for(&self, recipe: &Recipe<'_>) -> u64 {
        let downloads = self.download_dir();
        recipe
            .files
            .iter()
            .map(|file| {
                let done = file_len(&downloads.join(file.name));
                if done == file.bytes {
                    done
                } else {
                    file_len(&download::part_path(&downloads, file)).min(file.bytes)
                }
            })
            .sum()
    }

    fn space_needed_for(&self, recipe: &Recipe<'_>) -> u64 {
        let total: u64 = recipe.files.iter().map(|file| file.bytes).sum();
        total - self.downloaded_for(recipe) + recipe.converted_bytes + SPACE_MARGIN
    }

    fn convert_and_check(
        &self,
        recipe: &Recipe<'_>,
        downloads: &Path,
        cancel: &AtomicBool,
        on_progress: &mut dyn FnMut(&ModelProgress),
    ) -> Result<(), EmbedError> {
        let converting = self.converting();
        // The download is done: a failure from here is the model's, not the network's.
        on_progress(&ModelProgress {
            stage: ModelStage::Convert,
            done: 0,
            total: 0,
        });
        let converted = recipe.work.convert(self, cancel, &mut |done, total| {
            on_progress(&ModelProgress {
                stage: ModelStage::Convert,
                done,
                total,
            });
        });
        if let Err(error) = converted {
            // A worker that was killed mid-write leaves its file behind.
            remove_if_present(&converting)?;
            return Err(error);
        }
        let checked = (|| {
            if cancel.load(Ordering::Relaxed) {
                return Err(EmbedError::Cancelled);
            }
            sync_file(&converting)?;
            let digest = sha256_file(&converting, cancel)?;
            on_progress(&ModelProgress {
                stage: ModelStage::Check,
                done: 0,
                total: 1,
            });
            // Copied, so a failed check leaves the download whole for the next try.
            fs::copy(downloads.join(TOKENIZER_FILE), self.tokenizer()).map_err(store_error)?;
            sync_file(&self.tokenizer())?;
            fs::rename(&converting, self.weights()).map_err(store_error)?;
            sync_dir(&self.dir)?;
            recipe.work.check(self, cancel)?;
            Ok(digest)
        })();
        let weights_sha256 = match checked {
            Ok(digest) => digest,
            Err(error) => {
                for path in [converting, self.weights(), self.tokenizer()] {
                    remove_if_present(&path)?;
                }
                return Err(error);
            }
        };
        let tokenizer = recipe
            .file(TOKENIZER_FILE)
            .ok_or_else(|| EmbedError::Store("recipe".into()))?;
        let manifest = Manifest {
            model: MODEL_NAME.into(),
            repository: pins::REPOSITORY.into(),
            revision: pins::REVISION.into(),
            weights: ManifestFile {
                bytes: file_len(&self.weights()),
                sha256: weights_sha256,
            },
            tokenizer: ManifestFile {
                bytes: tokenizer.bytes,
                sha256: tokenizer.sha256.into(),
            },
        };
        let text =
            serde_json::to_vec(&manifest).map_err(|error| EmbedError::Store(error.to_string()))?;
        write_synced(&self.dir.join(MANIFEST_FILE), &text)?;
        sync_dir(&self.dir)?;
        on_progress(&ModelProgress {
            stage: ModelStage::Check,
            done: 1,
            total: 1,
        });
        download::remove_download(downloads)
    }
}

/// Format 1 keeps the folder builds before format folders used, so neither they nor this one
/// fetch the model again. A later format's is a sibling: those builds empty their own folder of
/// names they do not know.
fn folder_name(format: u32) -> String {
    match format {
        1 => MODEL_NAME.into(),
        format => format!("{MODEL_NAME}-{format}"),
    }
}

fn folder_format(name: &str) -> Option<u32> {
    let format = match name.strip_prefix(MODEL_NAME)? {
        "" => 1,
        rest => rest.strip_prefix('-')?.parse().ok()?,
    };
    (folder_name(format) == name).then_some(format)
}

fn load_from_store(store: &ModelStore) -> Result<Encoder, EmbedError> {
    if !store.is_ready() {
        return Err(EmbedError::ModelNotReady);
    }
    store.note_opened(SystemTime::now());
    let (device, dtype) = infer::device();
    Encoder::load(
        &store.weights(),
        &store.tokenizer(),
        &infer::config(pins::CONFIG_JSON)?,
        device,
        dtype,
    )
}

#[cfg(test)]
mod tests;
