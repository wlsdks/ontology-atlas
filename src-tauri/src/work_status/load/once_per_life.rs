//! What is read of a process once in its life.

use std::collections::HashMap;

use crate::work_status::agent_processes::Birth;
use machine_calls::process_key::ProcessKey;

/// One answer for each process asked about; `None` when there was none to have, which is not asked
/// again. No `Debug`: it may hold paths.
pub(super) struct OncePerLife<T>(HashMap<u32, (ProcessKey, Option<T>)>);

impl<T: Clone> OncePerLife<T> {
    /// The answers for `pids`, each from `earlier` or by one `read`; those of other processes are
    /// let go. O(pids).
    pub(super) fn of(
        pids: impl Iterator<Item = u32>,
        births: &HashMap<u32, Birth>,
        earlier: Option<&Self>,
        mut read: impl FnMut(u32) -> Option<T>,
    ) -> Self {
        let mut answers = HashMap::new();
        for pid in pids {
            let Some(key) = births.get(&pid).map(|birth| birth.key) else {
                continue;
            };
            answers.entry(pid).or_insert_with(|| {
                earlier
                    .and_then(|earlier| earlier.0.get(&pid))
                    .filter(|(of, _)| *of == key)
                    .cloned()
                    .unwrap_or_else(|| (key, read(pid)))
            });
        }
        Self(answers)
    }

    pub(super) fn get(&self, pid: u32) -> Option<&T> {
        self.0.get(&pid)?.1.as_ref()
    }
}
