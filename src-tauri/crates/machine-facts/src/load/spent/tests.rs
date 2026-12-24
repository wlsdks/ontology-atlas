use std::collections::HashMap;

use actor_kit::Source as _;
use machine_calls::processes::ProcessRecord;
use machine_calls::scripted::{Scripted, ScriptedProcesses, ScriptedUse};

use super::*;
use crate::load::Load;
use crate::process_table::TableOf;

const AGENT: u32 = 10;
const SHELL: u32 = 11;
const BUILD: u32 = 12;
const COMPILER: u32 = 13;
const SECOND_NS: u64 = 1_000_000_000;
const GAP: Duration = Duration::from_secs(5);

/// An agent, its shell, the shell's build and the build's compiler, read every five seconds.
struct Clock {
    computer: ScriptedProcesses,
    used: HashMap<u32, Usage>,
    last: Option<Load>,
}

fn process(pid: u32, parent: u32, name: &str) -> Scripted {
    Scripted {
        record: ProcessRecord {
            key: ProcessKey::fixture(pid),
            parent,
            uid: 501,
            name: name.into(),
        },
        executable: None,
        working_folder: None,
    }
}

impl Clock {
    fn new() -> Self {
        let tree = [
            process(AGENT, 1, "codex"),
            process(SHELL, AGENT, "zsh"),
            process(BUILD, SHELL, "cargo"),
            process(COMPILER, BUILD, "rustc"),
        ];
        let mut clock = Self {
            used: HashMap::new(),
            computer: ScriptedProcesses::running(501, tree.into()),
            last: None,
        };
        for pid in [AGENT, SHELL, BUILD, COMPILER] {
            clock.uses(pid, 1);
        }
        clock.read();
        clock
    }

    fn change(&mut self, pid: u32, change: impl FnOnce(&mut Usage)) {
        let used = self.used.entry(pid).or_insert(Usage {
            memory_bytes: 1,
            cpu_ns: 0,
            children_cpu_ns: 0,
        });
        change(used);
        let what = ScriptedUse {
            usage: Some(*used),
            ..ScriptedUse::default()
        };
        self.computer.uses(pid, what);
    }

    fn uses(&mut self, pid: u32, seconds: u64) {
        self.change(pid, |usage| usage.cpu_ns += seconds * SECOND_NS);
    }

    /// What macOS does when `parent` has waited for a child that used `seconds` in its life.
    fn takes_over(&mut self, parent: u32, seconds: u64) {
        self.change(parent, |usage| usage.children_cpu_ns += seconds * SECOND_NS);
    }

    fn read(&mut self) -> Vec<(u32, u64)> {
        let table = TableOf(self.computer.clone()).read((), None);
        self.read_of(table.expect("a table"))
    }

    /// Every program's CPU seconds since the last reading, by pid.
    fn read_of(&mut self, table: crate::ProcessTable) -> Vec<(u32, u64)> {
        let earlier = self.last.as_ref().map(|last| (last, GAP));
        let load = Load::read_once(table, &self.computer, |_, _| None, earlier);
        let load = load.expect("a reading");
        let mut rates: Vec<(u32, u64)> = load
            .processes
            .iter()
            .filter_map(|process| {
                let seconds = Duration::from_secs_f64(process.cores? * GAP.as_secs_f64() + 0.5);
                Some((process.pid, seconds.as_secs()))
            })
            .filter(|(_, seconds)| *seconds > 0)
            .collect();
        rates.sort_unstable();
        self.last = Some(load);
        rates
    }

    fn table(&self) -> crate::ProcessTable {
        let table = TableOf(self.computer.clone()).read((), None);
        table.expect("a table")
    }

    fn ends(&self, pid: u32) {
        self.computer.end_after_the_list(ProcessKey::fixture(pid));
        self.computer.end(ProcessKey::fixture(pid));
    }
}

#[test]
fn a_program_no_reading_saw_counts_with_the_one_that_ran_it() {
    let mut clock = Clock::new();
    clock.takes_over(BUILD, 20);
    assert_eq!(clock.read(), [(BUILD, 20)]);
    assert_eq!(clock.read(), [], "and only once");
}

#[test]
fn time_a_reading_already_gave_is_not_given_again_when_the_program_ends() {
    let mut clock = Clock::new();
    clock.uses(COMPILER, 30);
    assert_eq!(clock.read(), [(COMPILER, 30)]);
    // It ends after two more seconds: a life of 33 with the one before the first reading.
    clock.ends(COMPILER);
    clock.takes_over(BUILD, 33);
    assert_eq!(clock.read(), [(BUILD, 2)]);
}

/// The table may be a second old, and still names a program that ended since.
#[test]
fn time_is_not_given_twice_when_the_program_ended_after_the_table_was_made() {
    let mut clock = Clock::new();
    clock.uses(COMPILER, 30);
    clock.read();
    let table = clock.table();
    clock.ends(COMPILER);
    clock.takes_over(BUILD, 33);
    assert_eq!(clock.read_of(table), [(BUILD, 2)]);
}

#[test]
fn a_whole_tree_that_ends_at_once_leaves_only_its_last_seconds() {
    let mut clock = Clock::new();
    clock.uses(COMPILER, 30);
    clock.uses(BUILD, 4);
    clock.read();
    clock.ends(COMPILER);
    clock.ends(BUILD);
    // 31 and 5 were given or came before the first reading; three seconds are new.
    clock.takes_over(SHELL, 39);
    assert_eq!(clock.read(), [(SHELL, 3)]);
}

#[test]
fn an_ended_program_its_parent_has_not_waited_for_yet_keeps_its_figure() {
    let mut clock = Clock::new();
    clock.uses(COMPILER, 30);
    clock.read();
    clock
        .computer
        .exit_uncollected(ProcessKey::fixture(COMPILER));
    assert_eq!(clock.read(), [], "not listed, and its time is nobody's yet");
    assert_eq!(clock.read(), []);
    clock.ends(COMPILER);
    clock.takes_over(BUILD, 31);
    assert_eq!(clock.read(), []);
}

#[test]
fn a_program_its_parent_never_waited_for_takes_nothing_from_it() {
    let mut clock = Clock::new();
    clock.uses(COMPILER, 30);
    clock.read();
    clock.ends(COMPILER);
    clock.uses(BUILD, 5);
    assert_eq!(clock.read(), [(BUILD, 5)]);
}

#[test]
fn a_program_that_started_since_used_all_its_time_in_between() {
    let mut clock = Clock::new();
    clock.computer.start(process(20, AGENT, "git"));
    clock.uses(20, 4);
    assert_eq!(clock.read(), [(20, 4)]);
}
