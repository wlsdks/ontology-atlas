//! Another program's change to a folder, planted by a test at a point where a command has read what
//! it is about to write over and has not written yet. Each such point in the shipped code calls
//! [`may_change`] under `cfg(test)`; a test plants its change at point 0, 1, 2 and on until none is
//! reached, so it covers every point and not a chosen few.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

struct Planted {
    root: PathBuf,
    points_before: usize,
    change: Option<Box<dyn FnOnce() + Send>>,
}

static PLANTED: Mutex<Vec<Planted>> = Mutex::new(Vec::new());

/// A change waiting in one folder until it is dropped; other folders never meet it, so tests with a
/// folder of their own run side by side.
pub(crate) struct AnotherWriter {
    root: PathBuf,
}

impl AnotherWriter {
    /// Runs `change` at the point numbered `at` (from 0) that a command working in `root` reaches.
    pub(crate) fn at(root: &Path, at: usize, change: impl FnOnce() + Send + 'static) -> Self {
        lock().push(Planted {
            root: root.to_path_buf(),
            points_before: at,
            change: Some(Box::new(change)),
        });
        Self {
            root: root.to_path_buf(),
        }
    }

    /// Whether the change was made: `false` says the command has fewer points than that.
    pub(crate) fn came(&self) -> bool {
        lock()
            .iter()
            .any(|planted| planted.root == self.root && planted.change.is_none())
    }
}

impl Drop for AnotherWriter {
    fn drop(&mut self) {
        lock().retain(|planted| planted.root != self.root);
    }
}

fn lock() -> std::sync::MutexGuard<'static, Vec<Planted>> {
    PLANTED.lock().unwrap_or_else(PoisonError::into_inner)
}

/// A point of a command working in `root` at which another program may have changed a file.
pub(crate) fn may_change(root: &str) {
    let due = {
        let mut planted = lock();
        let Some(waiting) = planted
            .iter_mut()
            .find(|planted| planted.root == Path::new(root) && planted.change.is_some())
        else {
            return;
        };
        if waiting.points_before > 0 {
            waiting.points_before -= 1;
            return;
        }
        waiting.change.take()
    };
    if let Some(change) = due {
        change();
    }
}
