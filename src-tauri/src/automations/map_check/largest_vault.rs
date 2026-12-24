//! The check on a generated vault with history. CI runs 300 concepts; the largest measured vault,
//! 12,000, is run by hand and prints what it cost:
//! `cargo test --release -p ontology-atlas --lib the_largest_vault -- --ignored --nocapture`.

#![expect(
    clippy::disallowed_types,
    reason = "these tests start git to make the repository the check reads"
)]

use std::fmt::Write as _;
use std::io::Write as _;
use std::process::{Command, Stdio};

use vault_validation::MapCheckRule;

use super::tests::{changed_files, every_file, git};
use super::*;
use crate::child_process::no_console::hide_console;
use crate::test_folder::TestFolder;

/// Concepts below one domain.
const PER_DOMAIN: usize = 100;

/// What a generated vault must be found to hold.
struct Planted {
    folder: TestFolder,
    concepts: usize,
    changed_files: usize,
}

fn file_of(n: usize) -> String {
    format!("src/m{}/f{n}.ts", n / PER_DOMAIN)
}

fn code_of(n: usize, version: usize) -> String {
    format!("export function rule{n}() {{\n  return {version};\n}}\n").repeat(8)
}

/// One element of a domain of [`PER_DOMAIN`]: it cites its own file and names another.
fn element_of(n: usize, version: usize) -> String {
    format!(
        "---\nkind: element\ntitle: Rule {n}\npath: {}\n---\n{}\nVersion {version}; see `{}`.\n",
        file_of(n),
        "One sentence of the kind a concept holds, about as long as they are. ".repeat(12),
        file_of(n + 1),
    )
}

fn domain_of(domain: usize) -> String {
    let members: Vec<String> = (1..PER_DOMAIN)
        .map(|n| format!("elements/e{}", domain * PER_DOMAIN + n))
        .collect();
    format!(
        "---\nkind: domain\ntitle: Area {domain}\nelements: [{}]\n---\nWhat the area holds.\n",
        members.join(", ")
    )
}

/// `concepts` concepts and as many files in one commit, then `commits` commits that each change
/// one file and, every other one, another concept, written through `git fast-import`.
fn generated(concepts: usize, commits: usize) -> Planted {
    let folder = TestFolder::canonical("map-check-largest");
    git(&folder, &["init", "-q", "-b", "main"]);
    let mut stream = String::new();
    let add = |stream: &mut String, path: &str, text: &str| {
        let _ = write!(
            stream,
            "M 100644 inline {path}\ndata {}\n{text}\n",
            text.len()
        );
    };
    let commit = |stream: &mut String, day: usize| {
        let at = 1_750_000_000 + day * 600;
        let _ = write!(
            stream,
            "commit refs/heads/main\ncommitter test <t@example.invalid> {at} +0000\ndata 1\nc\n"
        );
    };
    commit(&mut stream, 0);
    for n in 0..concepts {
        if n.is_multiple_of(PER_DOMAIN) {
            add(
                &mut stream,
                &format!("map/domains/d{}.md", n / PER_DOMAIN),
                &domain_of(n / PER_DOMAIN),
            );
        } else {
            add(
                &mut stream,
                &format!("map/elements/e{n}.md"),
                &element_of(n, 0),
            );
        }
        add(&mut stream, &file_of(n), &code_of(n, 0));
    }
    let mut changed = std::collections::HashSet::new();
    for step in 1..=commits {
        commit(&mut stream, step);
        // A step coprime to the size visits every element before one twice.
        let n = (step * 7) % concepts;
        let n = if n.is_multiple_of(PER_DOMAIN) {
            n + 1
        } else {
            n
        };
        add(&mut stream, &file_of(n), &code_of(n, step));
        changed.insert(n);
        let other = (n + concepts / 2) % concepts;
        if step.is_multiple_of(2) && !other.is_multiple_of(PER_DOMAIN) && !changed.contains(&other)
        {
            add(
                &mut stream,
                &format!("map/elements/e{other}.md"),
                &element_of(other, step),
            );
        }
    }
    let mut command = Command::new("git");
    hide_console(&mut command);
    command
        .args([
            "-c",
            "maintenance.auto=false",
            "-c",
            "gc.auto=0",
            "fast-import",
            "--quiet",
        ])
        .current_dir(&*folder)
        .stdin(Stdio::piped());
    let mut import = command.spawn().unwrap();
    import
        .stdin
        .take()
        .unwrap()
        .write_all(stream.as_bytes())
        .unwrap();
    assert!(import.wait().unwrap().success());
    git(&folder, &["checkout", "-q", "-f", "main"]);
    Planted {
        folder,
        concepts,
        changed_files: changed.len(),
    }
}

fn assert_every_concept_is_compared(planted: &Planted, result: &MapCheckResult) {
    assert_eq!(result.outcome, Outcome::Checked);
    assert_eq!(result.concepts, planted.concepts);
    assert_eq!(result.compared + result.not_dated, planted.concepts);
    assert_eq!(result.not_dated, 0);
    // Each changed file is cited by its element and, through the element, by its domain.
    assert!(result.total_findings >= planted.changed_files);
    assert!(
        result
            .findings
            .iter()
            .all(|finding| finding.rule == MapCheckRule::CodeChanged),
        "no file was deleted and no list changed"
    );
}

#[test]
fn every_concept_of_a_generated_vault_is_compared_and_a_run_cut_short_leaves_the_folder_alone() {
    let planted = generated(300, 60);
    let before = every_file(&planted.folder);
    let vault = crate::vault::GrantedVault::at(&planted.folder.join("map"));
    let result = check_folder(&vault, Arc::default(), TIME_LIMIT).unwrap();
    assert_every_concept_is_compared(&planted, &result);
    let cut = check_folder(&vault, Arc::default(), Duration::ZERO).unwrap();
    assert_eq!(cut.outcome, Outcome::OverTime);
    let changed = changed_files(&before, &every_file(&planted.folder));
    assert!(changed.is_empty(), "the check changed files: {changed:?}");
}

/// This process's memory now, as Activity Monitor counts it; Git's own is not in it.
fn footprint_mib() -> f64 {
    #[cfg(target_os = "macos")]
    return machine_calls::macos::processes::footprint_mib(std::process::id())
        .unwrap()
        .0;
    #[cfg(not(target_os = "macos"))]
    return f64::NAN;
}

#[test]
#[ignore = "checks 12,000 concepts with 4,000 commits; run it in a release build"]
fn the_largest_vault_is_checked_within_the_limit() {
    let planted = generated(12_000, 4_000);
    let vault = crate::vault::GrantedVault::at(&planted.folder.join("map"));
    let before = footprint_mib();
    let running = Arc::new(AtomicBool::new(true));
    let watcher = {
        let running = Arc::clone(&running);
        std::thread::spawn(move || {
            let mut peak = footprint_mib();
            while running.load(Ordering::Relaxed) {
                peak = peak.max(footprint_mib());
                std::thread::sleep(Duration::from_millis(5));
            }
            peak
        })
    };
    let result = check_folder(&vault, Arc::default(), TIME_LIMIT).unwrap();
    running.store(false, Ordering::Relaxed);
    let peak = watcher.join().unwrap();
    println!(
        "{} concepts, {} findings: {} ms wall, {} ms CPU with Git's, app memory {before:.0} MiB before and {peak:.0} MiB at most",
        result.concepts, result.total_findings, result.wall_ms, result.cpu_ms
    );
    assert_every_concept_is_compared(&planted, &result);
}
