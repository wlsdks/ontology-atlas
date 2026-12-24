//! The model over a store a measurement prepared, for a measurement outside `llm`. Its worker is this
//! test binary again, running the caller's one test, which calls [`serve_measured_store`].

use super::client::{BuiltinModel, LIMITS, Launch, Spawned};
use super::tests::process::harness_child;
use super::worker::{StoreModels, WORKER_IDLE, serve};
use super::{EmbedError, ModelStore, pins};
use std::path::{Path, PathBuf};

const SERVED_STORE: &str = "ATLAS_MEASURED_WORKER_STORE";

struct MeasuredWorker {
    store: PathBuf,
    child_test: &'static str,
}

impl Launch for MeasuredWorker {
    fn launch(&self) -> Result<Spawned, EmbedError> {
        let store = self.store.to_string_lossy().into_owned();
        harness_child(self.child_test, &[(SERVED_STORE, store)])
    }
}

/// Panics when the store is not ready: a measurement downloads nothing.
pub(crate) fn model_of_measured_store(store: &Path, child_test: &'static str) -> BuiltinModel {
    let ready = ModelStore::at(store.to_path_buf());
    assert!(
        ready.is_ready(),
        "prepare the store with perf:builtin-model first"
    );
    let worker = MeasuredWorker {
        store: store.to_path_buf(),
        child_test,
    };
    BuiltinModel::with_launch(ready, Box::new(worker), LIMITS, pins::DIMENSIONS)
}

/// Serves the store and ends the process; returns at once when no measurement started this one.
pub(crate) fn serve_measured_store() {
    let Some(store) = std::env::var_os(SERVED_STORE) else {
        return;
    };
    let models = StoreModels(ModelStore::at(PathBuf::from(store)));
    let code = serve(std::io::stdin(), std::io::stdout(), &models, WORKER_IDLE);
    std::process::exit(code);
}
