//! The cores each program used between two readings, with those of the programs that started and
//! ended in between. No reading sees those, and on a Mac at work they are most of its load: a
//! compiler, a linker, `git`. macOS adds a program's time to its parent's own count once the parent
//! has waited for it, so the parent's rate takes it in; what earlier readings already gave the ended
//! program is taken off first, so no time counts twice.

use std::collections::HashMap;
use std::time::Duration;

use machine_calls::process_key::ProcessKey;
use machine_calls::resources::Usage;

use crate::listing::Listing;

/// The CPU time one process had used when it was read.
#[derive(Clone, Copy)]
pub(super) struct Spent {
    pub(super) parent: u32,
    pub(super) usage: Usage,
}

/// The CPU totals of one reading, to make the next one's rates.
#[derive(Default)]
pub(super) struct Totals(HashMap<ProcessKey, Spent>);

/// What was used since the reading before.
pub(super) struct Since<'a> {
    totals: &'a Totals,
    listing: &'a Listing,
    ago: Duration,
    /// Not waited for yet, or still running.
    still_there: HashMap<ProcessKey, Spent>,
    /// The time earlier readings gave to programs that ended since, by the pid of the nearest program
    /// above each that did not: its count of ended children now holds that time again.
    given_ns: HashMap<u32, u64>,
}

impl<'a> Since<'a> {
    /// `is_there` is asked before any usage is read, as a program that ends after that is still
    /// absent from its parent's count. A listing cannot tell it: one may be older than an end, and it
    /// leaves out a program whose parent has not waited for it. O(processes + ended × chain length).
    pub(super) fn of(
        totals: &'a Totals,
        listing: &'a Listing,
        ago: Duration,
        is_there: impl Fn(ProcessKey) -> bool,
    ) -> Self {
        let mut still_there = HashMap::new();
        let mut ended: HashMap<u32, &Spent> = HashMap::new();
        for (key, spent) in &totals.0 {
            if is_there(*key) {
                still_there.insert(*key, *spent);
            } else {
                ended.insert(key.pid(), spent);
            }
        }
        let mut given_ns = HashMap::new();
        for spent in ended.values() {
            let mut above = spent.parent;
            // A chain is never longer than the programs that ended; a reused pid could close one.
            for _ in 0..ended.len() {
                match ended.get(&above) {
                    Some(parent) => above = parent.parent,
                    None => break,
                }
            }
            *given_ns.entry(above).or_insert(0) += spent.usage.cpu_ns + spent.usage.children_cpu_ns;
        }
        Self {
            totals,
            listing,
            ago,
            still_there,
            given_ns,
        }
    }

    /// The cores `process` used, with those of its children that ended. O(1).
    pub(super) fn cores(&self, process: ProcessKey, usage: Usage) -> f64 {
        let before = match self.totals.0.get(&process) {
            Some(spent) => (spent.usage.cpu_ns, spent.usage.children_cpu_ns),
            None if self.listing.has(process) => return 0.0,
            // A process that started since used all its time in between.
            None => (0, 0),
        };
        let given_ns = self.given_ns.get(&process.pid()).copied().unwrap_or(0);
        let own = usage.cpu_ns.saturating_sub(before.0);
        let children = usage
            .children_cpu_ns
            .saturating_sub(before.1)
            .saturating_sub(given_ns);
        Duration::from_nanos(own + children).div_duration_f64(self.ago.max(Duration::from_nanos(1)))
    }
}

impl Totals {
    /// `read` now, after those of `since` that are still there: one that waits for its parent keeps
    /// its figure until the parent takes its time over.
    pub(super) fn after(
        since: Option<Since<'_>>,
        read: impl Iterator<Item = (ProcessKey, Spent)>,
    ) -> Self {
        let mut spent = since.map_or_default(|since| since.still_there);
        spent.extend(read);
        Self(spent)
    }
}

#[cfg(test)]
mod tests;
