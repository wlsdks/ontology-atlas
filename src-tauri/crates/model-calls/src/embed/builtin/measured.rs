//! The model over a store a measurement prepared, for a measurement outside this crate. Its worker is this
//! test binary again, running the caller's one test, which calls [`serve_measured_store`].
#![expect(
    clippy::disallowed_types,
    reason = "a measurement runs its test binary again"
)]

use super::client::{BuiltinModel, LIMITS, Launch, Spawned, spawn_piped};
use super::worker::{StoreModels, WORKER_IDLE, serve};
use super::{EmbedError, ModelStore, pins};
use std::path::{Path, PathBuf};
use std::process::Command;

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
pub fn model_of_measured_store(store: &Path, child_test: &'static str) -> BuiltinModel {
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
pub fn serve_measured_store() {
    let Some(store) = std::env::var_os(SERVED_STORE) else {
        return;
    };
    let models = StoreModels(ModelStore::at(PathBuf::from(store)));
    let code = serve(std::io::stdin(), std::io::stdout(), &models, WORKER_IDLE);
    std::process::exit(code);
}

/// Starts this test binary again as a worker selecting only `test`.
pub(super) fn harness_child(test: &str, env: &[(&str, String)]) -> Result<Spawned, EmbedError> {
    let mut command = Command::new(std::env::current_exe().map_err(|_| EmbedError::WorkerExited)?);
    machine_calls::no_console::hide_console(&mut command)
        .args([
            "--exact",
            test,
            "--ignored",
            "--nocapture",
            "--test-threads=1",
            "-q",
        ])
        .envs(env.iter().map(|(key, value)| (*key, value)));
    let mut spawned = spawn_piped(command)?;
    spawned.output = Box::new(AfterHarnessBanner::new(spawned.output));
    Ok(spawned)
}

/// Reads past the test harness's own first lines to the worker's first frame.
struct AfterHarnessBanner<R> {
    inner: R,
    seen: bool,
}

impl<R: std::io::Read> AfterHarnessBanner<R> {
    pub fn new(inner: R) -> Self {
        Self { inner, seen: false }
    }
}

impl<R: std::io::Read> std::io::Read for AfterHarnessBanner<R> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        if !self.seen {
            const BANNER: &[u8] = b"running 1 test\n";
            let mut tail = Vec::new();
            let mut byte = [0u8; 1];
            while !tail.ends_with(BANNER) {
                if self.inner.read(&mut byte)? == 0 {
                    return Ok(0);
                }
                tail.push(byte[0]);
            }
            self.seen = true;
        }
        self.inner.read(buf)
    }
}
