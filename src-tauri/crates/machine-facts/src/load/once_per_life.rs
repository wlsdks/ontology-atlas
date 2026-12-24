//! What is read of a process once in its life.

use std::collections::HashMap;

use machine_calls::process_key::ProcessKey;

/// One answer for each process asked about; `None` when there was none to have, which is not asked
/// again. No `Debug`: it may hold paths.
pub(super) struct OncePerLife<T>(HashMap<ProcessKey, Option<T>>);

impl<T: Clone> OncePerLife<T> {
    /// The answers for `processes`, each from `earlier` or by one `read`; those of other processes
    /// are let go. O(processes).
    pub(super) fn of(
        processes: impl Iterator<Item = ProcessKey>,
        earlier: Option<&Self>,
        mut read: impl FnMut(u32) -> Option<T>,
    ) -> Self {
        let mut answers = HashMap::new();
        for process in processes {
            answers.entry(process).or_insert_with(|| {
                earlier
                    .and_then(|earlier| earlier.0.get(&process))
                    .cloned()
                    .unwrap_or_else(|| read(process.pid()))
            });
        }
        Self(answers)
    }

    pub(super) fn get(&self, process: ProcessKey) -> Option<&T> {
        self.0.get(&process)?.as_ref()
    }
}
