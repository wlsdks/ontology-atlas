use std::collections::HashMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use changed_file::SecretRules;
use folder_answers::evidence::Placing;
use started_work::StartedWork;
use task_changes::Kept;

use super::operations::AskedMap;
use crate::compositions::tickets::reads::FindBelongings;

/// Where each file stands on that map, by the absolute paths it has and had; `None` when the folder
/// is not held at that revision any more.
pub(crate) type FindPlaces =
    dyn Fn(&AskedMap, &[Vec<String>]) -> Option<Vec<Placing>> + Send + Sync;

/// What this domain's operations read.
#[derive(Clone)]
pub(crate) struct Reads {
    pub(super) work: StartedWork,
    pub(super) places: Arc<FindPlaces>,
    pub(super) belongings: Arc<FindBelongings>,
    pub(super) secret: SecretRules<'static>,
    /// Whether a name is that of a picture.
    pub(super) is_picture: fn(&str) -> bool,
    pub(super) environment: fn() -> Vec<(OsString, OsString)>,
    kept: Arc<Mutex<HashMap<PathBuf, KeptOfRepository>>>,
}

/// Held for a whole read, so that two questions about one repository never read it at once.
pub(super) type KeptOfRepository = Arc<Mutex<Kept>>;

impl Reads {
    pub(crate) fn of(
        work: StartedWork,
        places: Arc<FindPlaces>,
        belongings: Arc<FindBelongings>,
        secret: SecretRules<'static>,
        is_picture: fn(&str) -> bool,
        environment: fn() -> Vec<(OsString, OsString)>,
    ) -> Self {
        Self {
            work,
            places,
            belongings,
            secret,
            is_picture,
            environment,
            kept: Arc::default(),
        }
    }

    /// What the last question found in the repository whose Git folder is `shared`.
    pub(super) fn kept_of(&self, shared: &Path) -> KeptOfRepository {
        let mut kept = locked(&self.kept);
        Arc::clone(kept.entry(shared.to_path_buf()).or_default())
    }
}

/// A read that panicked left only what it had finished.
pub(super) fn locked<T>(held: &Mutex<T>) -> MutexGuard<'_, T> {
    held.lock().unwrap_or_else(PoisonError::into_inner)
}
