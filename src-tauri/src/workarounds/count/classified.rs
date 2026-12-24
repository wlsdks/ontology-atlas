//! What the classifier found in each version of a file, kept while the app runs.
//!
//! A version is a path and its text: the classifier reads the path too (the shared timing helpers'
//! own bodies do not count), so the same text at another path is classified again. A week's file
//! is first known by its blob id; once its text has been read the id leads to the same entry, so
//! twelve weeks of a repository read each changed file once.

use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock, PoisonError};

use confined_files::FileStamp;
use rayon::prelude::*;
use workaround_count::WorkaroundFinding;

/// The classifier: a repository-relative path and its text to the workarounds in it.
pub(in crate::workarounds) type Classify = dyn Fn(&str, &str) -> Vec<WorkaroundFinding> + Sync;

/// Past this many versions the cache starts again, so a long session on a large repository keeps
/// a bounded amount.
const MAX_VERSIONS: usize = 200_000;

/// A text as a key: its hash and its length.
type TextKey = (u64, usize);

/// The findings of one version.
pub(in crate::workarounds) type Found = Arc<[WorkaroundFinding]>;

#[derive(Default)]
struct Kept {
    /// By path and text.
    findings: HashMap<(String, TextKey), Found>,
    /// A blob id's text, once read.
    blob_texts: HashMap<String, TextKey>,
    /// By path in the working tree: the file as it was when its text was read.
    disk_texts: HashMap<PathBuf, (FileStamp, TextKey)>,
}

/// What counting keeps between reads while the app runs.
#[derive(Default)]
pub(crate) struct CountCache {
    kept: Mutex<Kept>,
    threads: OnceLock<Option<rayon::ThreadPool>>,
}

fn text_key(text: &str) -> TextKey {
    let mut hasher = DefaultHasher::new();
    text.hash(&mut hasher);
    (hasher.finish(), text.len())
}

impl CountCache {
    fn kept(&self) -> std::sync::MutexGuard<'_, Kept> {
        self.kept.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Half the machine's cores, so a count leaves room for the rest of the app and other work.
    fn threads(&self) -> Option<&rayon::ThreadPool> {
        self.threads
            .get_or_init(|| {
                let cores = std::thread::available_parallelism().map_or(2, usize::from);
                rayon::ThreadPoolBuilder::new()
                    .num_threads((cores / 2).clamp(1, 8))
                    .thread_name(|index| format!("workaround-count-{index}"))
                    .build()
                    .ok()
            })
            .as_ref()
    }

    /// The findings of `blob` at `path` when that version has been classified.
    pub(in crate::workarounds) fn findings_of_blob(&self, blob: &str, path: &str) -> Option<Found> {
        let kept = self.kept();
        let key = kept.blob_texts.get(blob)?;
        kept.findings.get(&(path.to_string(), *key)).cloned()
    }

    /// The findings of the working tree's file at `path`, when it is as it was when last read.
    pub(in crate::workarounds) fn findings_on_disk(
        &self,
        root: &Path,
        path: &str,
        now: FileStamp,
    ) -> Option<Found> {
        let kept = self.kept();
        let (then, key) = kept.disk_texts.get(&root.join(path))?;
        (*then == now)
            .then(|| kept.findings.get(&(path.to_string(), *key)).cloned())
            .flatten()
    }

    /// The working tree's file at `file` held `text` when it had `stamp`.
    pub(in crate::workarounds) fn read_on_disk(&self, file: PathBuf, stamp: FileStamp, text: &str) {
        self.kept().disk_texts.insert(file, (stamp, text_key(text)));
    }

    /// Each path's findings, in the order given, classifying the versions not yet kept on the
    /// count's own threads. `blob` names the blob id a text was read from, when it was.
    pub(in crate::workarounds) fn findings_of_texts(
        &self,
        texts: Vec<(String, String)>,
        classify: &Classify,
    ) -> Vec<(String, Found)> {
        self.findings_of_blob_texts(
            texts
                .into_iter()
                .map(|(path, text)| (path, text, None))
                .collect(),
            classify,
        )
    }

    /// [`Self::findings_of_texts`] for texts read from blobs, each with its blob id.
    pub(in crate::workarounds) fn findings_of_blob_texts(
        &self,
        texts: Vec<(String, String, Option<String>)>,
        classify: &Classify,
    ) -> Vec<(String, Found)> {
        let keyed: Vec<(String, String, Option<String>, TextKey)> = texts
            .into_iter()
            .map(|(path, text, blob)| {
                let key = text_key(&text);
                (path, text, blob, key)
            })
            .collect();
        let known: Vec<Option<Found>> = {
            let mut kept = self.kept();
            if kept.findings.len() > MAX_VERSIONS {
                *kept = Kept::default();
            }
            keyed
                .iter()
                .map(|(path, _, blob, key)| {
                    if let Some(blob) = blob {
                        kept.blob_texts.insert(blob.clone(), *key);
                    }
                    kept.findings.get(&(path.clone(), *key)).cloned()
                })
                .collect()
        };
        let missing: Vec<&(String, String, Option<String>, TextKey)> = keyed
            .iter()
            .zip(&known)
            .filter_map(|(version, found)| found.is_none().then_some(version))
            .collect();
        let classify_one = |(path, text, _, key): &&(String, String, Option<String>, TextKey)| {
            ((path.clone(), *key), Found::from(classify(path, text)))
        };
        let classified: Vec<((String, TextKey), Found)> = match self.threads() {
            Some(threads) => threads.install(|| missing.par_iter().map(classify_one).collect()),
            None => missing.iter().map(classify_one).collect(),
        };
        let classified: HashMap<(String, TextKey), Found> = classified.into_iter().collect();
        {
            let mut kept = self.kept();
            for (version, found) in &classified {
                kept.findings.insert(version.clone(), Arc::clone(found));
            }
        }
        keyed
            .into_iter()
            .zip(known)
            .map(|((path, _, _, key), found)| {
                let found = found
                    .or_else(|| classified.get(&(path.clone(), key)).cloned())
                    .unwrap_or_else(|| Found::from(Vec::new()));
                (path, found)
            })
            .collect()
    }
}
