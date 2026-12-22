//! The cores each program used between two samples, with those of the programs that started and
//! ended in between. No sample sees those, and on a Mac at work they are most of its load: a
//! compiler, a linker, `git`. macOS adds a program's time to its parent's own count once the parent
//! has waited for it, so the parent's rate takes it in; what earlier samples already gave the ended
//! program is taken off first, so no time counts twice.

use std::collections::{HashMap, HashSet};
use std::time::Instant;

use answer_format::number::nearest;

use super::source::Usage;
use crate::work_status::agent_processes::ProcessFacts;

/// A process across samples: its pid and start, so a reused pid is another process.
type ProcessKey = (u32, Option<i64>);

const fn key_of(fact: &ProcessFacts) -> ProcessKey {
    (fact.pid, fact.started_at)
}

/// The CPU time one process had used when it was read.
#[derive(Clone, Copy)]
struct Spent {
    parent: u32,
    own_ns: u64,
    children_ns: u64,
}

/// The CPU totals of one sample, to make the next one's rates.
pub(super) struct Totals {
    at: Instant,
    /// Seconds since the epoch, to tell a process that started since this sample.
    at_epoch_seconds: i64,
    spent: HashMap<ProcessKey, Spent>,
}

impl Totals {
    /// `read` holds every listed process with its usage, `None` for one that ended since the
    /// listing or waits for its parent to take its time over: it keeps the figure of `previous`
    /// until it is gone from the listing. O(processes).
    pub(super) fn new<'a>(
        at: Instant,
        at_epoch_seconds: i64,
        read: impl Iterator<Item = (&'a ProcessFacts, Option<Usage>)>,
        previous: Option<&Self>,
    ) -> Self {
        let spent = read
            .filter_map(|(fact, usage)| {
                let key = key_of(fact);
                let spent = match usage {
                    Some(usage) => Spent {
                        parent: fact.parent,
                        own_ns: usage.cpu_ns,
                        children_ns: usage.children_cpu_ns,
                    },
                    None => *previous?.spent.get(&key)?,
                };
                Some((key, spent))
            })
            .collect();
        Self {
            at,
            at_epoch_seconds,
            spent,
        }
    }

    pub(super) const fn at(&self) -> Instant {
        self.at
    }

    /// The time earlier samples gave to programs that ended since, by the pid of the nearest
    /// program above each that still runs: its count of ended children now holds that time again.
    /// O(processes + ended × ancestor chain).
    pub(super) fn already_given<'a>(
        &self,
        listed: impl Iterator<Item = &'a ProcessFacts>,
    ) -> HashMap<u32, u64> {
        let running: HashSet<ProcessKey> = listed.map(key_of).collect();
        let ended: HashMap<u32, &Spent> = self
            .spent
            .iter()
            .filter(|(key, _)| !running.contains(*key))
            .map(|((pid, _), spent)| (*pid, spent))
            .collect();
        let mut given = HashMap::new();
        for spent in ended.values() {
            let mut above = spent.parent;
            // A chain is never longer than the programs that ended; a reused pid could close one.
            for _ in 0..ended.len() {
                match ended.get(&above) {
                    Some(parent) => above = parent.parent,
                    None => break,
                }
            }
            *given.entry(above).or_insert(0) += spent.own_ns + spent.children_ns;
        }
        given
    }

    /// The cores `fact` used from this sample to `now`, with those of its children that ended,
    /// `given_ns` of their time being counted already. O(1).
    pub(super) fn cores_until(
        &self,
        now: Instant,
        fact: &ProcessFacts,
        usage: Usage,
        given_ns: u64,
    ) -> f64 {
        let started_since = fact
            .started_at
            .is_some_and(|start| start >= self.at_epoch_seconds);
        let before = match self.spent.get(&key_of(fact)) {
            Some(spent) => (spent.own_ns, spent.children_ns),
            // A process that started since the last sample used all its time in between.
            None if started_since => (0, 0),
            None => return 0.0,
        };
        let own = usage.cpu_ns.saturating_sub(before.0);
        let children = usage
            .children_cpu_ns
            .saturating_sub(before.1)
            .saturating_sub(given_ns);
        let wall_ns = now.saturating_duration_since(self.at).as_nanos();
        let wall_ns = nearest(u64::try_from(wall_ns).unwrap_or(u64::MAX));
        nearest(own + children) / wall_ns.max(1.0)
    }
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use super::super::fake_mac::{EPOCH_SECONDS, FakeMac};
    use super::super::source::LoadSource;
    use super::Totals;

    const AGENT: u32 = 10;
    const SHELL: u32 = 11;
    const BUILD: u32 = 12;
    const COMPILER: u32 = 13;
    const SECOND_NS: u64 = 1_000_000_000;
    const GAP: Duration = Duration::from_secs(5);

    /// An agent, its shell, the shell's build and the build's compiler, sampled every five seconds.
    struct Clock {
        mac: FakeMac,
        at: Instant,
        previous: Option<Totals>,
    }

    impl Clock {
        fn new() -> Self {
            let mut mac = FakeMac::default();
            for (pid, parent, name) in [
                (AGENT, 1, "claude"),
                (SHELL, AGENT, "zsh"),
                (BUILD, SHELL, "cargo"),
                (COMPILER, BUILD, "rustc"),
            ] {
                mac.add(pid, parent, name, None, "/repo", 10);
            }
            let mut clock = Self {
                mac,
                at: Instant::now(),
                previous: None,
            };
            clock.sample();
            clock
        }

        fn uses(&mut self, pid: u32, seconds: u64) {
            self.mac.usage.get_mut(&pid).expect("listed").cpu_ns += seconds * SECOND_NS;
        }

        /// What macOS does when `parent` has waited for a child that used `seconds` in its life.
        fn takes_over(&mut self, parent: u32, seconds: u64) {
            self.mac
                .usage
                .get_mut(&parent)
                .expect("listed")
                .children_cpu_ns += seconds * SECOND_NS;
        }

        /// Every program's CPU seconds since the last sample, by pid.
        fn sample(&mut self) -> Vec<(u32, u64)> {
            self.at += GAP;
            let facts = self.mac.processes.clone();
            let read: Vec<_> = facts
                .iter()
                .map(|fact| (fact, self.mac.usage(fact.pid)))
                .collect();
            let rates = self.previous.as_ref().map_or_else(Vec::new, |previous| {
                let given = previous.already_given(facts.iter());
                read.iter()
                    .filter_map(|(fact, usage)| {
                        let given = given.get(&fact.pid).copied().unwrap_or(0);
                        let cores = previous.cores_until(self.at, fact, (*usage)?, given);
                        Some((
                            fact.pid,
                            Duration::from_secs_f64(cores * GAP.as_secs_f64() + 0.5).as_secs(),
                        ))
                    })
                    .filter(|(_, seconds)| *seconds > 0)
                    .collect()
            });
            self.previous = Some(Totals::new(
                self.at,
                EPOCH_SECONDS,
                read.into_iter(),
                self.previous.as_ref(),
            ));
            rates
        }
    }

    #[test]
    fn a_program_no_sample_saw_counts_with_the_one_that_ran_it() {
        let mut clock = Clock::new();
        clock.takes_over(BUILD, 20);
        assert_eq!(clock.sample(), [(BUILD, 20)]);
        assert_eq!(clock.sample(), [], "and only once");
    }

    #[test]
    fn time_a_sample_already_gave_is_not_given_again_when_the_program_ends() {
        let mut clock = Clock::new();
        clock.uses(COMPILER, 30);
        assert_eq!(clock.sample(), [(COMPILER, 30)]);
        // It ends after two more seconds: a life of 33 with the one before the first sample.
        clock.mac.end(COMPILER);
        clock.takes_over(BUILD, 33);
        assert_eq!(clock.sample(), [(BUILD, 2)]);
    }

    #[test]
    fn a_whole_tree_that_ends_at_once_leaves_only_its_last_seconds() {
        let mut clock = Clock::new();
        clock.uses(COMPILER, 30);
        clock.uses(BUILD, 4);
        clock.sample();
        clock.mac.end(COMPILER);
        clock.mac.end(BUILD);
        // 31 and 5 were given or came before the first sample; three seconds are new.
        clock.takes_over(SHELL, 39);
        assert_eq!(clock.sample(), [(SHELL, 3)]);
    }

    #[test]
    fn an_ended_program_its_parent_has_not_waited_for_yet_keeps_its_figure() {
        let mut clock = Clock::new();
        clock.uses(COMPILER, 30);
        clock.sample();
        clock.mac.usage.remove(&COMPILER);
        assert_eq!(clock.sample(), [], "listed, with no usage to read");
        clock.mac.end(COMPILER);
        clock.takes_over(BUILD, 31);
        assert_eq!(clock.sample(), []);
    }

    #[test]
    fn a_program_its_parent_never_waited_for_takes_nothing_from_it() {
        let mut clock = Clock::new();
        clock.uses(COMPILER, 30);
        clock.sample();
        clock.mac.end(COMPILER);
        clock.uses(BUILD, 5);
        assert_eq!(clock.sample(), [(BUILD, 5)]);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_hands_an_ended_childs_time_to_this_process() {
        use super::super::source::MacSource;

        let own = std::process::id();
        let before = MacSource.usage(own).expect("own usage").children_cpu_ns;
        let spin = "i=0; while [ $i -lt 100000 ]; do i=$((i+1)); done";
        let status = std::process::Command::new("/bin/sh")
            .args(["-c", spin])
            .status()
            .expect("a shell");
        assert!(status.success());
        let after = MacSource.usage(own).expect("own usage").children_cpu_ns;
        assert!(after - before > SECOND_NS / 1000, "{}", after - before);
    }
}
