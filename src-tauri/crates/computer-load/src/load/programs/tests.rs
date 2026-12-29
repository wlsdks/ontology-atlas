use std::path::PathBuf;
use std::time::{Duration, Instant};

use super::{MAX_PROGRAMS, OutsidePrograms, shown_name};
use crate::load::Asked;
use crate::load::fake_mac::{FakeMac, MIB, sample};
use agents_at_work::plain_text::PlainText;
use machine_facts::AgentTool;

fn outside(mac: &mut FakeMac) -> OutsidePrograms {
    sample(mac, Asked::new(&[], &[20]), None, Instant::now())
        .expect("a sample")
        .0
        .outside_programs
        .expect("the programs outside")
}

fn told(outside: &OutsidePrograms) -> Vec<(&str, u32, u64)> {
    outside
        .programs
        .iter()
        .map(|program| {
            let sum = program.sum;
            (program.name.text(), sum.count, sum.memory_bytes / MIB)
        })
        .collect()
}

#[test]
fn a_shown_name_is_one_plain_line_of_forty_characters() {
    let long = "가".repeat(50);
    let shown = shown_name(&long).expect("a name");
    assert_eq!(shown.text(), "가".repeat(40));
    assert_eq!(shown_name("a\u{202E}b\nc").expect("a name").text(), "ab");
    assert!(shown_name("\u{200B}").is_none());
}

#[test]
fn one_name_sums_its_processes_and_a_sessions_tree_is_not_outside() {
    let mut mac = FakeMac::with_cpu();
    mac.add(20, 1, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 300);
    mac.add(21, 20, "node", None, "/repo", 80);
    mac.add(30, 1, "codex", Some(AgentTool::Codex), "/other", 70);
    mac.add(31, 30, "node", None, "/other", 60);
    for (pid, memory_mib) in [(90, 10), (91, 25)] {
        mac.add(pid, 1, "Helper", None, "/", memory_mib);
        let program = "/Applications/Sample Browser.app/Contents/MacOS/Helper";
        mac.executables.insert(pid, program.into());
    }
    mac.add(92, 1, "replaced", None, "/", 5);
    mac.executables.remove(&92);
    assert_eq!(
        told(&outside(&mut mac)),
        [("Sample Browser", 2, 35), ("replaced", 1, 5)]
    );
}

#[test]
fn programs_past_forty_are_one_rest() {
    let mut mac = FakeMac::with_cpu();
    for number in (0_u32..).take(MAX_PROGRAMS + 2) {
        let name = format!("program-{number}");
        mac.add(100 + number, 1, &name, None, "/", u64::from(number) + 1);
    }
    mac.add(99, 1, "program-0", None, "/", 1);
    let read = outside(&mut mac);
    assert_eq!(read.programs.len(), MAX_PROGRAMS);
    assert_eq!(told(&read).first(), Some(&("program-41", 1, 42)));
    let rest = read.rest.expect("two programs past forty");
    assert_eq!((rest.programs, rest.sum.count), (2, 3));
    assert_eq!((rest.sum.memory_bytes, rest.sum.cpu_cores), (4 * MIB, None));
}

#[test]
fn a_programs_cores_come_with_the_second_sample() {
    let mut mac = FakeMac::with_cpu();
    mac.add(90, 1, "postgres", None, "/", 10);
    let start = Instant::now();
    let asked = Asked::new(&[], &[]);
    let first = sample(&mut mac, asked, None, start).expect("a sample").1;
    mac.usage.get_mut(&90).expect("its usage").cpu_ns += 2_500_000_000;
    let later = start + Duration::from_secs(5);
    let read = sample(&mut mac, asked, Some(&first), later)
        .expect("a sample")
        .0;
    let programs = read
        .outside_programs
        .expect("the programs outside")
        .programs;
    assert_eq!(programs[0].sum.cpu_cores, Some(0.5));
}

/// One app under two names is one row; two apps under one name are two, and so is a program of no app.
#[test]
fn an_app_is_one_row_by_its_identifier_and_its_port_carries_the_same() {
    let mut mac = FakeMac::with_cpu();
    for (pid, program, memory_mib) in [
        (90, "/Applications/Sample.app/Contents/MacOS/Sample", 40),
        (91, "/Users/me/Renamed.app/Contents/MacOS/Sample", 5),
        (92, "/Users/me/Other/Sample.app/Contents/MacOS/Sample", 20),
        (93, "/opt/bin/Sample", 10),
    ] {
        mac.add(pid, 1, "Sample", None, "/", memory_mib);
        mac.executables.insert(pid, program.into());
    }
    for (app, identifier) in [
        ("/Applications/Sample.app", "org.example.one"),
        ("/Users/me/Renamed.app", "org.example.one"),
        ("/Users/me/Other/Sample.app", "org.example.two"),
    ] {
        mac.apps.insert(app.into(), identifier.into());
    }
    mac.ports.insert(92, vec![4000]);
    let read = sample(&mut mac, Asked::new(&[], &[]), None, Instant::now())
        .expect("a sample")
        .0;
    let programs = read.outside_programs.expect("the programs").programs;
    let rows: Vec<_> = programs
        .iter()
        .map(|program| (program.app.as_ref().map(PlainText::text), program.sum.count))
        .collect();
    assert_eq!(
        rows,
        [
            (Some("org.example.one"), 2),
            (Some("org.example.two"), 1),
            (None, 1)
        ]
    );
    let ports = read.ports.expect("the ports");
    let app = ports[0].app.as_ref().map(PlainText::text);
    assert_eq!(app, Some("org.example.two"));
}

#[test]
fn macos_is_asked_for_an_app_once_while_it_runs_and_no_other_app_has_a_folder() {
    let mut mac = FakeMac::with_cpu();
    mac.add(90, 1, "Sample", None, "/", 40);
    mac.executables
        .insert(90, "/Applications/Sample.app/Contents/MacOS/Sample".into());
    let app: PathBuf = "/Applications/Sample.app".into();
    mac.apps.insert(app.clone(), "org.example.one".into());
    let (first, reads) = mac
        .load(mac.table().expect("a table"), None)
        .expect("a reading");
    assert_eq!(reads.apps, 1);
    let ago = Duration::from_secs(5);
    let table = mac.table().expect("a table");
    let (second, reads) = mac.load(table, Some((&first, ago))).expect("a reading");
    assert_eq!(reads.apps, 0);
    assert_eq!(second.app_folder("org.example.one"), Some(app.as_path()));
    assert_eq!(second.app_folder("org.example.two"), None);
}

/// A helper may run before its app, and macOS holds the app a moment after its program is there.
#[test]
fn an_app_macos_does_not_hold_yet_is_asked_for_a_few_times_and_again_with_a_new_program() {
    let mut mac = FakeMac::with_cpu();
    let within = "/Applications/Sample.app/Contents";
    mac.add(90, 1, "Helper", None, "/", 40);
    mac.executables
        .insert(90, format!("{within}/Helpers/Helper").into());
    let ago = Duration::from_secs(5);
    let mut last = None;
    let mut asks = vec![];
    for reading in 0..6 {
        if reading == 5 {
            mac.add(91, 1, "Sample", None, "/", 40);
            mac.executables
                .insert(91, format!("{within}/MacOS/Sample").into());
            let app = PathBuf::from("/Applications/Sample.app");
            mac.apps.insert(app, "org.example.one".into());
        }
        let table = mac.table().expect("a table");
        let earlier = last.as_ref().map(|last| (last, ago));
        let (load, reads) = mac.load(table, earlier).expect("a reading");
        asks.push(reads.apps);
        last = Some(load);
    }
    assert_eq!(asks, [1, 1, 1, 0, 0, 1]);
    let last = last.expect("a reading");
    assert!(last.app_folder("org.example.one").is_some());
}
