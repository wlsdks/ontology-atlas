use std::path::Path;
use std::time::{Duration, Instant};

use super::{MAX_PROGRAMS, OutsidePrograms, is_macos_own, program_name, shown_name};
use crate::work_status::agent_processes::AgentTool;
use crate::work_status::load::fake_mac::{EPOCH_SECONDS, FakeMac, MIB};
use crate::work_status::load::offers::Offers;
use crate::work_status::load::{Asked, sample};

fn outside(mac: &mut FakeMac) -> OutsidePrograms {
    sample(
        mac,
        &[],
        Asked::new(&[], &[20]),
        None,
        &mut Offers::default(),
        Instant::now(),
        EPOCH_SECONDS,
    )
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
fn a_program_is_named_by_its_outermost_application_or_its_file() {
    for (path, name) in [
        (
            "/Applications/Sample Browser.app/Contents/Frameworks/Helper.app/Contents/MacOS/Helper",
            "Sample Browser",
        ),
        ("/opt/homebrew/bin/postgres", "postgres"),
        ("/Users/me/tools.apparatus/run", "run"),
    ] {
        assert_eq!(program_name(Path::new(path)).as_deref(), Some(name));
    }
    assert_eq!(program_name(Path::new("/")), None);
}

#[test]
fn macos_own_is_what_lies_in_its_own_folders() {
    for (path, own) in [
        (
            "/System/Library/CoreServices/Sample.app/Contents/MacOS/Sample",
            true,
        ),
        ("/usr/libexec/sampled", true),
        ("/System/Volumes/Data/Users/me/bin/server", false),
        ("/usr/libexecutable/server", false),
        ("/usr/local/bin/node", false),
        ("/Applications/Sample.app/Contents/MacOS/Sample", false),
    ] {
        assert_eq!(is_macos_own(Path::new(path)), own, "{path}");
    }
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
    let read = outside(&mut mac);
    assert_eq!(read.programs.len(), MAX_PROGRAMS);
    assert_eq!(told(&read).first(), Some(&("program-41", 1, 42)));
    let rest = read.rest.expect("two programs past forty");
    assert_eq!((rest.count, rest.memory_bytes), (2, 3 * MIB));
    assert_eq!(rest.cpu_cores, None);
}

#[test]
fn a_programs_cores_come_with_the_second_sample() {
    let mut mac = FakeMac::with_cpu();
    mac.add(90, 1, "postgres", None, "/", 10);
    let start = Instant::now();
    let mut offers = Offers::default();
    let asked = Asked::new(&[], &[]);
    let first = sample(
        &mut mac,
        &[],
        asked,
        None,
        &mut offers,
        start,
        EPOCH_SECONDS,
    )
    .expect("a sample")
    .1;
    mac.usage.get_mut(&90).expect("its usage").cpu_ns += 2_500_000_000;
    let later = start + Duration::from_secs(5);
    let read = sample(
        &mut mac,
        &[],
        asked,
        Some(&first),
        &mut offers,
        later,
        EPOCH_SECONDS + 5,
    )
    .expect("a sample")
    .0;
    let programs = read
        .outside_programs
        .expect("the programs outside")
        .programs;
    assert_eq!(programs[0].sum.cpu_cores, Some(0.5));
}
