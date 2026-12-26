//! Which programs end with a terminal, and the one `SIGTERM` each gets. A process signalled
//! while it was still the copy of its parent that a fork makes gets another once it is a program of its own.
//!
//! They are listed while the terminal is open, since closing it ends its shell, and the programs the
//! shell started then belong to the system's first process like any other. A program that left both its parent and its
//! terminal before the listing is not among them.

use std::collections::{HashMap, HashSet};

use machine_calls::process_key::ProcessKey;
use machine_calls::processes::{ProcessRecord, Processes, SessionTerminal, Unlisted};
use machine_calls::signal::Signal;

/// Takes in the programs whose parent ended: launchd, or the init of Linux.
const FIRST_PROCESS: u32 = 1;

/// A terminal as the end rule knows it: its first program, and its number in the system.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Root {
    pub(crate) key: ProcessKey,
    /// None when the terminal is closed, and the number may be another app's.
    pub(crate) device: Option<u32>,
}

/// The programs found under terminals that end. Each is signalled once.
#[derive(Default)]
pub(crate) struct Ending {
    found: HashMap<u32, Found>,
}

struct Found {
    record: ProcessRecord,
    signalled: Signalled,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Signalled {
    NotYet,
    /// It took the signal as its parent does, which a shell ignores.
    AsACopyOfItsParent,
    AsAProgram,
}

impl Ending {
    /// Adds what runs under `roots`, and on their terminals, which the caller keeps open meanwhile.
    pub(crate) fn find(
        &mut self,
        computer: &impl Processes,
        roots: &[Root],
    ) -> Result<(), Unlisted> {
        let running = Running::now(computer)?;
        let is_root = |record: &&ProcessRecord| roots.iter().any(|root| root.key == record.key);
        let mut first: Vec<u32> = running.rows.values().filter(is_root).map(pid).collect();
        first.extend(
            roots
                .iter()
                .filter_map(|root| {
                    let leader = root.key.pid();
                    let device = root.device?;
                    Some(SessionTerminal { device, leader })
                })
                .flat_map(|terminal| computer.on_terminal(terminal)),
        );
        self.add_under(&running, first);
        Ok(())
    }

    /// Signals each program found that is still the one it was, and what those have started since.
    /// Returns how many still run.
    pub(crate) fn signal(
        &mut self,
        computer: &impl Processes,
        mut send: impl FnMut(ProcessKey),
    ) -> Result<usize, Unlisted> {
        let running = Running::now(computer)?;
        let known: Vec<u32> = self
            .found
            .values()
            .filter(|found| running.has(found.record.key))
            .map(|found| pid(&found.record))
            .collect();
        self.add_under(&running, known);
        let ready: Vec<u32> = self
            .found
            .iter()
            .filter(|(_, found)| self.is_unchanged(&running, found))
            .map(|(pid, _)| *pid)
            .collect();
        for pid in ready {
            // Asked before it is signalled: one that changes in between is signalled twice, never not at all.
            let now = if computer.is_copy_of_its_parent(pid) {
                Signalled::AsACopyOfItsParent
            } else {
                Signalled::AsAProgram
            };
            if let Some(found) = self.found.get_mut(&pid)
                && found.signalled != now
            {
                found.signalled = now;
                send(found.record.key);
            }
        }
        let still = self.found.values();
        Ok(still.filter(|found| running.has(found.record.key)).count())
    }

    fn add_under(&mut self, running: &Running, first: Vec<u32>) {
        let mut waiting = first;
        let mut looked_at = HashSet::new();
        while let Some(pid) = waiting.pop() {
            if !looked_at.insert(pid) || !running.may_be_signalled(pid) {
                continue;
            }
            if let Some(record) = running.rows.get(&pid) {
                let found = self.found.entry(pid).or_insert_with(|| Found::new(record));
                if found.record.key != record.key {
                    *found = Found::new(record);
                }
                waiting.extend(running.children.get(&pid).into_iter().flatten());
            }
        }
    }

    /// The same process, of the same person, under the parent it had. Another in its parent's place is
    /// no change when that parent is one that ends here and the other is who the system gives such a
    /// program to: that is what ending it does.
    fn is_unchanged(&self, running: &Running, found: &Found) -> bool {
        let Some(now) = running.rows.get(&pid(&found.record)) else {
            return false;
        };
        let was_orphaned_here = || {
            self.takes_in_orphans(running, now.parent)
                && self
                    .found
                    .get(&found.record.parent)
                    .is_some_and(|parent| !running.has(parent.record.key))
        };
        now.key == found.record.key
            && now.uid == found.record.uid
            && running.may_be_signalled(now.key.pid())
            && (now.parent == found.record.parent || was_orphaned_here())
    }

    /// Linux lets a process take in the orphans below it: the session manager Atlas itself runs under,
    /// or a sandbox in the terminal.
    fn takes_in_orphans(&self, running: &Running, parent: u32) -> bool {
        let is_found = || {
            let found = self.found.get(&parent);
            found.is_some_and(|found| running.has(found.record.key))
        };
        parent == FIRST_PROCESS || running.atlas_and_above.contains(&parent) || is_found()
    }
}

impl Found {
    fn new(record: &ProcessRecord) -> Self {
        Self {
            record: record.clone(),
            signalled: Signalled::NotYet,
        }
    }
}

pub(crate) fn terminate(program: ProcessKey) {
    // One that ended meanwhile, or that the system protects, needs no more from here.
    let _ = program.signal(Signal::TERM);
}

fn pid(record: &ProcessRecord) -> u32 {
    record.key.pid()
}

/// The person's processes at one moment.
struct Running {
    rows: HashMap<u32, ProcessRecord>,
    children: HashMap<u32, Vec<u32>>,
    /// Atlas and every process it runs under.
    atlas_and_above: HashSet<u32>,
}

impl Running {
    fn now(computer: &impl Processes) -> Result<Self, Unlisted> {
        let listed = computer.own()?.into_iter();
        let rows: HashMap<u32, ProcessRecord> = listed.map(|row| (pid(&row), row)).collect();
        let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
        for row in rows.values() {
            children.entry(row.parent).or_default().push(pid(row));
        }
        let mut atlas_and_above = HashSet::new();
        let mut above = Some(computer.atlas());
        while let Some(pid) = above.filter(|pid| atlas_and_above.insert(*pid)) {
            // A terminal starts a shell through `login`, which another user runs.
            above = rows
                .get(&pid)
                .map(|row| row.parent)
                .or_else(|| computer.login_parent(pid));
        }
        Ok(Self {
            rows,
            children,
            atlas_and_above,
        })
    }

    fn has(&self, key: ProcessKey) -> bool {
        self.rows.get(&key.pid()).is_some_and(|row| row.key == key)
    }

    fn may_be_signalled(&self, pid: u32) -> bool {
        pid > FIRST_PROCESS && !self.atlas_and_above.contains(&pid)
    }
}

#[cfg(test)]
mod tests {
    use machine_calls::scripted::{Scripted, ScriptedProcesses};

    use super::*;

    const PERSON: u32 = 501;
    const SHELL: u32 = 100;
    const TERMINAL: u32 = 7;

    fn process(pid: u32, started: u64, parent: u32) -> Scripted {
        of_user(pid, started, parent, PERSON)
    }

    fn of_user(pid: u32, started: u64, parent: u32, uid: u32) -> Scripted {
        Scripted {
            record: ProcessRecord {
                key: ProcessKey::fixture_started(pid, started),
                parent,
                uid,
                name: "program".into(),
            },
            executable: None,
            working_folder: None,
        }
    }

    fn root() -> Root {
        Root {
            key: ProcessKey::fixture_started(SHELL, 10),
            device: Some(TERMINAL),
        }
    }

    /// The shell under Atlas, the agent in it, and a server that it started.
    fn at_work() -> Vec<Scripted> {
        vec![
            process(ScriptedProcesses::ATLAS, 1, 50),
            process(50, 1, 1),
            process(SHELL, 10, ScriptedProcesses::ATLAS),
            process(101, 11, SHELL),
            process(102, 12, 101),
            process(900, 5, 1),
        ]
    }

    fn found(computer: &ScriptedProcesses) -> Ending {
        let mut ending = Ending::default();
        ending.find(computer, &[root()]).unwrap();
        ending
    }

    fn signalled(ending: &mut Ending, computer: &ScriptedProcesses) -> Vec<u32> {
        let mut sent = Vec::new();
        ending.signal(computer, |key| sent.push(key.pid())).unwrap();
        sent.sort_unstable();
        sent
    }

    #[test]
    fn every_program_under_the_terminal_is_signalled_once_and_no_other() {
        let computer = ScriptedProcesses::running(PERSON, at_work());
        let mut ending = found(&computer);
        assert_eq!(signalled(&mut ending, &computer), [SHELL, 101, 102]);
        assert!(signalled(&mut ending, &computer).is_empty());
    }

    #[test]
    fn a_server_is_reached_after_its_shell_ended_and_by_its_terminal_when_its_parent_had_left() {
        let mut rows = at_work();
        rows.push(process(200, 13, 1));
        let computer = ScriptedProcesses::running(PERSON, rows);
        computer.runs_on(200, TERMINAL);
        let mut ending = found(&computer);
        // Closing the terminal ended the shell and the agent, and launchd took the server in.
        computer.becomes(Ok(vec![
            process(ScriptedProcesses::ATLAS, 1, 50),
            process(102, 12, 1),
            process(200, 13, 1),
        ]));
        assert_eq!(signalled(&mut ending, &computer), [102, 200]);
    }

    #[test]
    fn a_program_goes_on_ending_under_the_session_manager_or_the_sandbox_that_took_it_in() {
        let session_manager = 50;
        for taken_in_by in [session_manager, 101] {
            let mut rows = at_work();
            rows.push(process(103, 13, 102));
            let computer = ScriptedProcesses::running(PERSON, rows);
            let mut ending = found(&computer);
            computer.becomes(Ok(vec![
                process(ScriptedProcesses::ATLAS, 1, session_manager),
                process(session_manager, 1, 1),
                process(101, 11, SHELL),
                process(103, 13, taken_in_by),
            ]));
            assert_eq!(signalled(&mut ending, &computer), [101, 103]);
        }
    }

    #[test]
    fn a_number_that_passed_to_another_program_is_not_signalled() {
        let computer = ScriptedProcesses::running(PERSON, at_work());
        let mut ending = found(&computer);
        computer.becomes(Ok(vec![
            process(ScriptedProcesses::ATLAS, 1, 50),
            process(SHELL, 99, 1),
            process(300, 100, SHELL),
            of_user(101, 11, SHELL, 0),
            process(102, 12, 900),
            process(900, 5, 1),
        ]));
        assert!(signalled(&mut ending, &computer).is_empty());
    }

    #[test]
    fn a_program_taken_in_by_launchd_while_its_parent_runs_is_not_signalled() {
        let computer = ScriptedProcesses::running(PERSON, at_work());
        let mut ending = found(&computer);
        let mut rows = at_work();
        rows[4] = process(102, 12, 1);
        computer.becomes(Ok(rows));
        assert_eq!(signalled(&mut ending, &computer), [SHELL, 101]);
    }

    #[test]
    fn atlas_what_it_runs_under_and_launchd_are_never_signalled() {
        // A listing that puts Atlas itself under the terminal, as a forged or raced one could.
        let atlas = ScriptedProcesses::ATLAS;
        let computer = ScriptedProcesses::running(
            PERSON,
            vec![
                process(SHELL, 10, 1),
                process(50, 1, SHELL),
                process(atlas, 1, 50),
                process(1, 0, SHELL),
                process(101, 11, SHELL),
            ],
        );
        for pid in [0, 1, 50, atlas] {
            computer.runs_on(pid, TERMINAL);
        }
        let mut ending = Ending::default();
        ending.find(&computer, &[root()]).unwrap();
        assert!(
            signalled(&mut ending, &computer).is_empty(),
            "the shell stands above Atlas here"
        );
    }

    #[test]
    fn what_a_program_starts_while_it_ends_ends_too() {
        let computer = ScriptedProcesses::running(PERSON, at_work());
        let mut ending = found(&computer);
        signalled(&mut ending, &computer);
        computer.start(process(103, 20, 102));
        assert_eq!(signalled(&mut ending, &computer), [103]);
    }

    #[test]
    fn a_child_is_signalled_as_the_copy_of_its_parent_and_once_more_as_a_program() {
        let computer = ScriptedProcesses::running(PERSON, at_work());
        computer.copies_its_parent(102);
        let mut ending = found(&computer);
        assert_eq!(signalled(&mut ending, &computer), [SHELL, 101, 102]);
        assert!(signalled(&mut ending, &computer).is_empty());
        computer.becomes_a_program(102);
        assert_eq!(signalled(&mut ending, &computer), [102]);
        assert!(signalled(&mut ending, &computer).is_empty());
    }

    #[test]
    fn a_refused_listing_signals_nothing() {
        let computer = ScriptedProcesses::running(PERSON, at_work());
        let mut ending = found(&computer);
        computer.refuse();
        assert!(ending.signal(&computer, |_| panic!("signalled")).is_err());
        assert!(Ending::default().find(&computer, &[root()]).is_err());
    }
}
