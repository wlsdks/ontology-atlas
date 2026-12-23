use std::collections::HashMap;
use std::fmt::Debug;
use std::time::Duration;

use machine_calls::processes::ProcessRecord;
use machine_calls::resources::Memory;
use machine_calls::scripted::{Scripted, ScriptedProcesses, ScriptedUse};

use super::*;
use crate::process_table::TableOf;

const PERSON: u32 = 501;
const GAP: Duration = Duration::from_secs(5);
const ATLAS: u32 = ScriptedProcesses::ATLAS;

/// `not_shown` is ambiguous, so this file does not compile, once a type of load can be printed.
trait NotShown<Marker> {
    fn not_shown() {}
}
impl<T> NotShown<()> for T {}
impl<T: Debug> NotShown<u8> for T {}
const _: [fn(); 5] = [
    Load::not_shown,
    ProcessLoad::not_shown,
    Program::not_shown,
    OncePerLife::<PathBuf>::not_shown,
    crate::HeldLoad::not_shown,
];

fn process(pid: u32, parent: u32, name: &str) -> Scripted {
    Scripted {
        record: ProcessRecord {
            key: ProcessKey::fixture(pid),
            parent,
            uid: PERSON,
            name: name.into(),
        },
        executable: Some(format!("/opt/{name}").into()),
        working_folder: Some(format!("/work/{pid}").into()),
    }
}

fn computer(processes: impl IntoIterator<Item = Scripted>) -> ScriptedProcesses {
    ScriptedProcesses::running(PERSON, processes.into_iter().collect())
}

fn listens_on(port: u16) -> ScriptedUse {
    ScriptedUse {
        usage: None,
        ports: Some(vec![port]),
        arguments: vec!["its-own-name".into(), "server.js".into()],
    }
}

fn a_script(_: Runtime, read: &mut dyn FnMut(&mut [u8]) -> Option<usize>) -> Option<String> {
    read(&mut [0; 4096]).map(|_| "server.js".into())
}

fn read(computer: &ScriptedProcesses, earlier: Option<&Load>) -> Load {
    let earlier = earlier.map(|reading| (reading, GAP));
    let table = TableOf(computer.clone()).read((), None).expect("a table");
    let load = Load::read_once(table, computer, a_script, earlier);
    load.expect("a reading")
}

/// Of a session's server, one outside and one under another agent; never of an app, an agent
/// program, a program with no port, the system's own, a conversation's adapter or a worker on its
/// server's port.
#[test]
fn a_script_is_read_once_in_a_program_s_life_and_only_of_node_and_python_with_a_port() {
    let mut of_the_system = process(42, 1, "Python");
    of_the_system.executable = Some("/System/Library/Frameworks/Python".into());
    let mut of_an_app = process(43, 1, "node");
    of_an_app.executable = Some("/Applications/Sample.app/Contents/bin/node".into());
    let source = computer([
        process(20, 1, "codex"),
        process(21, 20, "node"),
        process(22, 20, "node"),
        process(23, 22, "node"),
        process(30, 1, "codex"),
        process(31, 30, "python3"),
        process(40, 1, "node"),
        process(41, 1, "ollama"),
        of_the_system,
        of_an_app,
        process(50, ATLAS, "node"),
    ]);
    for (pid, port) in [
        (20, 1),
        (22, 2),
        (23, 2),
        (30, 3),
        (31, 4),
        (40, 5),
        (41, 6),
        (42, 7),
        (43, 8),
        (50, 9),
    ] {
        source.uses(pid, listens_on(port));
    }
    let mut last = read(&source, None);
    let mut asked = source.reads().arguments;
    asked.sort_unstable();
    assert_eq!(asked, [22, 31, 40]);
    assert_eq!(last.script(40), Some("server.js"));
    for _ in 0..20 {
        last = read(&source, Some(&last));
    }
    assert_eq!(source.reads().arguments.len(), 3);

    source.end(ProcessKey::fixture(40));
    let mut later = process(40, 1, "node");
    later.record.key = ProcessKey::fixture_started(40, 1);
    source.start(later);
    read(&source, Some(&last));
    assert_eq!(source.reads().arguments.last(), Some(&40));
    assert_eq!(source.reads().arguments.len(), 4);
}

/// The table already holds those of an agent's own tree.
#[test]
fn a_folder_is_read_once_in_a_process_s_life_and_only_of_a_server_and_whom_it_runs_for() {
    let mut of_the_system = process(42, 1, "sharingd");
    of_the_system.executable = Some("/usr/libexec/sharingd".into());
    let source = computer([
        process(20, 1, "codex"),
        process(22, 20, "node"),
        process(40, 1, "node"),
        process(41, 1, "Safari"),
        of_the_system,
        process(50, ATLAS, "node"),
        process(51, 50, "codex"),
        process(52, 51, "node"),
    ]);
    for (pid, port) in [(22, 1), (40, 2), (42, 3), (52, 4)] {
        source.uses(pid, listens_on(port));
    }
    let of_the_load = |source: &ScriptedProcesses, earlier: Option<&Load>| {
        let table = TableOf(source.clone()).read((), None).expect("a table");
        let before = source.reads().folders.len();
        let earlier = earlier.map(|reading| (reading, GAP));
        let load = Load::read_once(table, source, a_script, earlier);
        let read = source.reads().folders.split_off(before);
        (load.expect("a reading"), read)
    };
    let (mut last, mut read) = of_the_load(&source, None);
    read.sort_unstable();
    assert_eq!(read, [40, 50], "the others are in the table");
    for pid in [20, 22, 40, 50, 51, 52] {
        let folder = format!("/work/{pid}");
        assert_eq!(last.folder(pid), Some(Path::new(&folder)), "{pid}");
    }
    assert!(last.folder(41).is_none() && last.folder(42).is_none());
    for _ in 0..20 {
        (last, read) = of_the_load(&source, Some(&last));
        assert_eq!(read, [0; 0]);
    }
}

#[test]
fn a_program_is_named_outside_every_agent_or_when_it_listens() {
    let source = computer([
        process(20, 1, "codex"),
        process(21, 20, "make"),
        process(22, 20, "ruby"),
        process(41, 1, "postgres"),
    ]);
    source.uses(22, listens_on(1));
    let load = read(&source, None);
    let named: HashMap<u32, &str> = load
        .processes
        .iter()
        .filter_map(|process| Some((process.pid, process.program.as_ref()?.name.as_str())))
        .filter(|(pid, _)| *pid != ATLAS)
        .collect();
    assert_eq!(named, HashMap::from([(22, "ruby"), (41, "postgres")]));
}

#[test]
fn a_rate_needs_a_reading_no_longer_than_fifteen_seconds_before() {
    let source = computer([process(40, 1, "codex")]);
    let using = |cpu_ns| ScriptedUse {
        usage: Some(Usage {
            memory_bytes: 1,
            cpu_ns,
            children_cpu_ns: 0,
        }),
        ..ScriptedUse::default()
    };
    let busy = |user, idle| {
        source.uses_as_a_whole(Ok(ComputerUse {
            memory: Memory {
                used_bytes: 1,
                total_bytes: 2,
                pressure: None,
            },
            cpu: CpuTicks {
                busy: [user, 0, 0],
                idle,
                core_count: 8,
            },
            gpu_percent: None,
            load_average: None,
        }));
    };
    source.uses(40, using(0));
    busy(u32::MAX, 0);
    let first = read(&source, None);
    let cores_of = |load: &Load| load.processes.iter().find(|one| one.pid == 40)?.cores;
    assert!(!first.has_rates && cores_of(&first).is_none() && first.busy_cores.is_none());

    source.uses(40, using(10_000_000_000));
    busy(24, 75);
    let after = |ago| {
        let table = TableOf(source.clone()).read((), None).expect("a table");
        let load = Load::read_once(table, &source, a_script, Some((&first, ago)));
        load.expect("a reading")
    };
    let second = after(GAP);
    assert!(second.has_rates);
    assert_eq!(cores_of(&second), Some(2.0));
    assert_eq!(second.busy_cores, Some(2.0), "the counter wrapped");
    assert!(after(RATE_LAPSE).has_rates);
    let late = after(RATE_LAPSE + Duration::from_millis(1));
    assert!(!late.has_rates && cores_of(&late).is_none() && late.busy_cores.is_none());
}

/// A Mac at work runs hundreds of programs, and a reading is made every few seconds.
#[test]
fn a_reading_makes_one_read_of_each_kind_per_process_and_one_of_the_computer() {
    for others in [10, 600] {
        let tree = [process(20, 1, "codex"), process(21, 20, "make")];
        let beside = (0..others).map(|number| process(1_000 + number, 1, "Safari"));
        let source = computer(tree.into_iter().chain(beside));
        let table = TableOf(source.clone()).read((), None).expect("a table");
        let before = source.reads();
        let load = Load::read_once(table, &source, a_script, None).expect("a reading");
        let after = source.reads();
        let processes = load.processes.len();
        assert_eq!(processes, 3 + others as usize, "Atlas is one of them");
        assert_eq!(after.listings, before.listings);
        assert_eq!((after.usages, after.ports), (processes, processes));
        assert_eq!(after.programs.len() - before.programs.len(), processes - 2);
        assert_eq!(after.folders, before.folders);
        assert_eq!((after.computers, after.arguments.len()), (1, 0));
    }
}
