use std::time::{Duration, Instant};

use super::WeighedHolder;
use crate::load::Asked;
use crate::load::fake_mac::{FakeMac, sample};
use crate::load::programs::PlainKind;
use machine_facts::AgentTool;

/// A program with little memory and many cores comes before one with more memory: by memory alone the
/// loudest one is never named.
#[test]
fn the_heaviest_comes_first_by_cores_or_by_memory() {
    let mut mac = FakeMac::with_cpu();
    mac.add(20, 1, "2.1.330", Some(AgentTool::ClaudeCode), "/repo", 300);
    mac.add(21, 20, "cargo", None, "/repo", 80);
    mac.add(90, 1, "large", None, "/", 900);
    mac.add(91, 1, "zsh", None, "/", 5);
    mac.add(92, 1, "bash", None, "/", 5);
    let asked = Asked::new(&[], &[20]);
    let start = Instant::now();
    let (first, before) = sample(&mut mac, asked, None, start).expect("a sample");
    let programs = first.outside_programs.expect("programs").programs;
    assert_eq!(programs[0].name.text(), "large");
    for (pid, seconds) in [(91, 10), (21, 20)] {
        mac.usage.get_mut(&pid).expect("its usage").cpu_ns += seconds * 1_000_000_000;
    }
    let later = start + Duration::from_secs(5);
    let (read, _) = sample(&mut mac, asked, Some(&before), later).expect("a sample");
    let programs = read.outside_programs.expect("programs").programs;
    assert_eq!(programs[0].name.text(), "zsh");
    assert_eq!(programs[0].plain, Some(PlainKind::Terminal));
    assert_eq!(programs[0].sum.count, 2, "one plain word, one row");
    assert_eq!(programs[1].plain, None);
    let who: Vec<_> = read.weights.iter().map(|weight| &weight.who).collect();
    assert_eq!(who[0], &WeighedHolder::Session { pid: 20 });
    assert!(matches!(who[1], WeighedHolder::Program { name, .. } if name.text() == "zsh"));
    assert_eq!(who.len(), 3);
    assert!(read.weights.is_sorted_by(|a, b| a.share >= b.share));
}

/// The web view of an app runs as several of macOS's own programs, whose names mean nothing to a person.
#[test]
fn every_helper_of_a_web_view_is_one_row() {
    let mut mac = FakeMac::with_cpu();
    for (pid, name) in [
        (90, "com.apple.WebKit.WebContent"),
        (91, "com.apple.WebKit.GPU"),
        (92, "com.apple.WebKit.Networking"),
    ] {
        mac.add(pid, 1, name, None, "/", 100);
    }
    let (read, _) = sample(&mut mac, Asked::new(&[], &[]), None, Instant::now()).expect("a sample");
    let programs = read.outside_programs.expect("programs").programs;
    assert_eq!(programs.len(), 1);
    assert_eq!(programs[0].plain, Some(PlainKind::WebPage));
    assert_eq!(programs[0].sum.count, 3);
}
