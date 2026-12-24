#![expect(
    clippy::disallowed_types,
    clippy::disallowed_methods,
    reason = "these tests start git to make the repository the check reads"
)]

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::SystemTime;

use tauri::async_runtime::block_on;
use vault_validation::MapCheckRule;

use super::*;
use crate::harness_improve::runtime::env::Pressure;
use crate::test_folder::TestFolder;
use crate::vault::EnforcedScope;

const MARKER: &str = "PLANTED-MARKER-4c1d";

/// A repository whose vault is `map/`, granted to the test's thread.
struct Project {
    folder: TestFolder,
    _scope: EnforcedScope,
}

/// Runs Git in a planted repository. Automatic maintenance is off: a newer Git runs it detached
/// after a commit, and its lock file vanishing mid-test reads as a file the check changed.
pub(super) fn git(folder: &Path, args: &[&str]) {
    let output = Command::new("git")
        .args(["-c", "user.name=test", "-c", "commit.gpgsign=false"])
        .args(["-c", "maintenance.auto=false", "-c", "gc.auto=0"])
        .args(["-c", "user.email=test@example.invalid"])
        .args(args)
        .current_dir(folder)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&output.stderr)
    );
}

impl Project {
    fn plant(name: &str) -> Self {
        let folder = TestFolder::canonical(&format!("map-check-{name}"));
        std::fs::create_dir_all(folder.join("map/capabilities")).unwrap();
        std::fs::create_dir_all(folder.join("src")).unwrap();
        let scope = EnforcedScope::granting(&[folder.join("map")]);
        Self {
            folder,
            _scope: scope,
        }
    }

    /// One concept that cites `src/a.ts` and names `src/old.ts`, which a second commit deletes
    /// while it changes the code.
    fn with_findings(name: &str) -> Self {
        let project = Self::plant(name);
        project.write("src/a.ts", "export const a = 1;\n");
        project.write("src/old.ts", "export const old = 1;\n");
        project.write(
            "map/capabilities/pay.md",
            &format!(
                "---\nkind: capability\ntitle: Pay\npath: src/a.ts\n---\n{MARKER} began in `src/old.ts`, beside `secrets/.env`.\n"
            ),
        );
        git(&project.folder, &["init", "-q", "-b", "work"]);
        git(&project.folder, &["add", "-A"]);
        project.commit("2026-01-01T09:00:00+00:00");
        project.write("src/a.ts", "export const a = 2;\n");
        git(&project.folder, &["rm", "-q", "src/old.ts"]);
        git(&project.folder, &["add", "-A"]);
        project.commit("2026-02-01T09:00:00+00:00");
        project
    }

    fn commit(&self, date: &str) {
        let output = Command::new("git")
            .args(["-c", "user.name=test", "-c", "commit.gpgsign=false"])
            .args(["-c", "maintenance.auto=false", "-c", "gc.auto=0"])
            .args(["-c", "user.email=test@example.invalid"])
            .args(["commit", "-q", "-m", "change"])
            .current_dir(&*self.folder)
            .env("GIT_AUTHOR_DATE", date)
            .env("GIT_COMMITTER_DATE", date)
            .output()
            .unwrap();
        assert!(output.status.success());
    }

    fn write(&self, path: &str, text: &str) {
        std::fs::write(self.folder.join(path), text).unwrap();
    }

    fn vault(&self) -> PathBuf {
        self.folder.join("map")
    }

    fn run(&self) -> Result<MapCheckResult, String> {
        self.run_as("one-run")
    }

    fn run_as(&self, id: &str) -> Result<MapCheckResult, String> {
        let root = self.vault().to_string_lossy().into_owned();
        block_on(run_map_check(root, id.to_string()))
    }
}

/// Every file below `folder`, Git's own included, with its bytes and its time.
pub(super) fn every_file(folder: &Path) -> BTreeMap<PathBuf, (Vec<u8>, SystemTime)> {
    let mut found = BTreeMap::new();
    let mut folders = vec![folder.to_path_buf()];
    while let Some(next) = folders.pop() {
        for entry in std::fs::read_dir(next).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                folders.push(path);
            } else {
                let changed = std::fs::metadata(&path).unwrap().modified().unwrap();
                found.insert(path.clone(), (std::fs::read(&path).unwrap(), changed));
            }
        }
    }
    found
}

/// The files that differ between two `every_file` readings, each with how: added, gone, bytes or time.
pub(super) fn changed_files(
    before: &BTreeMap<PathBuf, (Vec<u8>, SystemTime)>,
    after: &BTreeMap<PathBuf, (Vec<u8>, SystemTime)>,
) -> Vec<String> {
    let mut changed = Vec::new();
    for (path, now) in after {
        match before.get(path) {
            None => changed.push(format!("added {}", path.display())),
            Some(was) if was.0 != now.0 => changed.push(format!("bytes {}", path.display())),
            Some(was) if was.1 != now.1 => changed.push(format!("time {}", path.display())),
            Some(_) => {}
        }
    }
    changed.extend(
        before
            .keys()
            .filter(|path| !after.contains_key(*path))
            .map(|path| format!("gone {}", path.display())),
    );
    changed
}

/// The map is in one repository and its code in another, connected for the project: what the check
/// calls gone or changed is what that repository says, and nothing when it cannot be read.
#[test]
fn a_map_beside_its_connected_code_is_checked_against_that_code() {
    let map = Project::plant("connected-map");
    let code = Project::plant("connected-code");
    code.write("src/a.ts", "export const a = 1;\n");
    code.write("src/old.ts", "export const old = 1;\n");
    code.write("src/gone.ts", "export const gone = 1;\n");
    test_git_settings::repository(&code.folder, &[]);
    git(&code.folder, &["add", "-A"]);
    code.commit("2026-01-01T09:00:00+00:00");
    let concept = |title: &str, path: &str, text: &str| {
        format!("---\nkind: capability\ntitle: {title}\npath: {path}\n---\n{text}\n")
    };
    map.write("map/shop.md", "---\nkind: project\ntitle: Shop\n---\n");
    map.write(
        "map/capabilities/pay.md",
        &concept("Pay", "src/a.ts", "Began in `src/old.ts`."),
    );
    map.write(
        "map/capabilities/ship.md",
        &concept("Ship", "src/gone.ts", ""),
    );
    map.write(
        "map/capabilities/stay.md",
        &concept("Stay", "src/stay.ts", ""),
    );
    code.write("src/stay.ts", "export const stay = 1;\n");
    git(&code.folder, &["add", "-A"]);
    code.commit("2026-01-02T09:00:00+00:00");
    test_git_settings::repository(&map.folder, &[]);
    git(&map.folder, &["add", "-A"]);
    map.commit("2026-01-03T09:00:00+00:00");
    code.write("src/a.ts", "export const a = 2;\n");
    code.write("src/stay.ts", "// Stays.\nexport const stay = 1;\n");
    git(&code.folder, &["rm", "-q", "src/old.ts", "src/gone.ts"]);
    git(&code.folder, &["add", "-A"]);
    code.commit("2026-02-01T09:00:00+00:00");
    let _scope = EnforcedScope::granting(&[map.vault(), code.folder.to_path_buf()]);

    crate::test_git::connect(&map.vault(), &[("shop", &code.folder)]);
    let checked = map.run().unwrap();
    let found: Vec<(MapCheckRule, &str, &str, Option<&str>)> = checked
        .findings
        .iter()
        .map(|finding| {
            let date = finding.date.as_deref().map(|date| &date[..10]);
            (finding.rule, &*finding.concept_id, &*finding.path, date)
        })
        .collect();
    let day = Some("2026-02-01");
    assert_eq!(
        found,
        [
            (
                MapCheckRule::NamesGoneFile,
                "capabilities/pay",
                "src/old.ts",
                day
            ),
            (
                MapCheckRule::CitedFileGone,
                "capabilities/ship",
                "src/gone.ts",
                day
            ),
            (
                MapCheckRule::CodeChanged,
                "capabilities/pay",
                "src/a.ts",
                day
            ),
        ]
    );
    assert_eq!((checked.concepts, checked.compared), (4, 4));

    crate::test_git::connect(&map.vault(), &[("shop", Path::new("/no/such/folder"))]);
    let checked = map.run().unwrap();
    assert!(checked.findings.is_empty());
    assert_eq!(
        checked.left_out,
        ["capabilities/pay", "capabilities/ship", "capabilities/stay"]
    );
}

#[test]
fn a_check_writes_no_file_and_its_answer_holds_no_text_of_a_document() {
    let project = Project::with_findings("writes-nothing");
    std::fs::create_dir_all(project.vault().join(".ontology-atlas")).unwrap();
    project.write("map/.ontology-atlas/llm-audit.jsonl", "{\"sent\":1}\n");
    let before = every_file(&project.folder);

    let result = project.run().unwrap();

    let changed = changed_files(&before, &every_file(&project.folder));
    assert!(changed.is_empty(), "the check changed files: {changed:?}");
    let answer = serde_json::to_value(&result).unwrap();
    assert!(!answer.to_string().contains(MARKER));
    assert!(!answer.to_string().contains(".env"));
    // The very shape `MapCheckResult` names in `tauri-map-check.ts`.
    assert_eq!(
        answer,
        serde_json::json!({
            "outcome": "checked",
            "branch": "work",
            "concepts": 1,
            "compared": 1,
            "notDated": 0,
            "leftOut": [],
            "hasCode": true,
            "partlyListed": false,
            "findings": [
                {
                    "conceptId": "capabilities/pay",
                    "rule": "namesGoneFile",
                    "path": "src/old.ts",
                    "date": "2026-02-01T09:00:00.000Z",
                    "daysBehind": null
                },
                {
                    "conceptId": "capabilities/pay",
                    "rule": "codeChanged",
                    "path": "src/a.ts",
                    "date": "2026-02-01T09:00:00.000Z",
                    "daysBehind": null
                }
            ],
            "totalFindings": 2,
            "wallMs": result.wall_ms,
            "cpuMs": result.cpu_ms
        })
    );
    if cfg!(target_os = "macos") {
        assert!(result.cpu_ms > 0, "the git runs alone cost CPU time");
    }
}

#[test]
fn a_folder_nobody_granted_or_that_is_gone_is_refused_before_anything_is_read() {
    let project = Project::with_findings("ungranted");
    let root = |path: &Path| path.to_string_lossy().into_owned();
    let refused = block_on(run_map_check(root(&project.folder), "r".into())).unwrap_err();
    assert_eq!(
        refused,
        "map-check-folder-unreadable: vault-root-not-granted"
    );
    let gone = block_on(run_map_check(root(&project.vault().join("x")), "r".into())).unwrap_err();
    assert_eq!(gone, "map-check-folder-unreadable: vault-path-missing");
}

#[test]
fn without_git_nothing_is_compared_and_before_the_first_commit_nothing_is_dated() {
    let project = Project::plant("no-git");
    project.write(
        "map/capabilities/pay.md",
        "---\nkind: capability\n---\nPay.\n",
    );
    let outside = project.run().unwrap();
    assert_eq!((outside.outcome, outside.branch), (Outcome::NoGit, None));
    assert_eq!(outside.concepts, 0);

    git(&project.folder, &["init", "-q", "-b", "work"]);
    let unborn = project.run().unwrap();
    assert_eq!(unborn.outcome, Outcome::Checked);
    assert_eq!(
        (unborn.concepts, unborn.compared, unborn.not_dated),
        (1, 0, 1)
    );
}

#[test]
fn a_history_git_cannot_read_is_a_coded_failure_with_gits_own_words() {
    let project = Project::with_findings("broken");
    let nowhere = format!("{}\n", "a".repeat(40));
    std::fs::write(project.folder.join(".git/refs/heads/work"), nowhere).unwrap();
    let failed = project.run().unwrap_err();
    assert!(
        failed.starts_with("map-check-git-failed: git log failed: fatal: "),
        "{failed}"
    );
}

/// The one refusal a test can plant on every system: a `.git` that is no repository. Another
/// account's repository is refused the same way (`hardened-git`'s `typed_reads`).
#[test]
fn a_repository_git_refuses_is_a_failure_with_gits_words_and_never_no_repository() {
    let project = Project::plant("refused");
    std::fs::create_dir(project.folder.join(".git")).unwrap();
    let failed = project.run().unwrap_err();
    assert!(
        failed.starts_with("map-check-git-failed: git rev-parse failed: fatal: not a git repo"),
        "{failed}"
    );
    std::fs::remove_dir(project.folder.join(".git")).unwrap();
    project.write(".git", "gitdir: gone\n");
    let failed = project.run().unwrap_err();
    assert!(failed.starts_with("map-check-git-failed: "), "{failed}");
}

/// Finding the repository is a read like the others, so it ends with them.
#[test]
fn a_stopped_run_asks_git_nothing_at_all() {
    let project = Project::plant("stopped-first");
    let stop = Arc::new(AtomicBool::new(true));
    let stopped = check_folder(
        &crate::vault::GrantedVault::at(&project.vault()),
        stop,
        TIME_LIMIT,
    )
    .unwrap();
    assert_eq!(stopped.outcome, Outcome::Stopped);
    let over = check_folder(
        &crate::vault::GrantedVault::at(&project.vault()),
        Arc::default(),
        Duration::ZERO,
    )
    .unwrap();
    assert_eq!(over.outcome, Outcome::OverTime);
}

#[test]
fn quitting_stops_every_run_and_waits_for_it() {
    let project = Project::with_findings("quitting");
    let runs: HashMap<String, Arc<AtomicBool>> =
        ["a", "b"].map(|id| (id.to_string(), Arc::default())).into();
    stop_every(&runs);
    for stop in runs.into_values() {
        let run = check_folder(
            &crate::vault::GrantedVault::at(&project.vault()),
            stop,
            TIME_LIMIT,
        )
        .unwrap();
        assert_eq!(run.outcome, Outcome::Stopped);
    }
    // A run is work the exit handler waits for, so none begins once it has.
    crate::blocking::drain(Duration::ZERO);
    assert_eq!(project.run().unwrap_err(), crate::blocking::CLOSING);
}

#[cfg(unix)]
#[test]
fn one_note_that_cannot_be_read_is_not_compared_and_a_folder_that_cannot_be_listed_fails() {
    use std::os::unix::fs::PermissionsExt;

    let project = Project::with_findings("unreadable");
    let chmod = |path: PathBuf, mode| {
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).unwrap();
    };
    project.write(
        "map/capabilities/shut.md",
        "---\nkind: capability\n---\nShut.\n",
    );
    chmod(project.vault().join("capabilities/shut.md"), 0o000);
    let run = project.run().unwrap();
    assert_eq!((run.concepts, run.compared, run.not_dated), (2, 1, 1));
    assert_eq!(run.left_out, ["capabilities/shut"]);
    assert_eq!(run.findings.len(), 2);

    chmod(project.vault(), 0o311);
    let failed = project.run();
    chmod(project.vault(), 0o755);
    assert_eq!(failed.unwrap_err(), "map-check-folder-unreadable");
}

#[test]
fn gits_words_are_cut_and_lose_their_control_characters() {
    let failed = git_failed(&format!("fatal:\u{1b}[31m bad\n{}", "x".repeat(10_000)));
    assert!(failed.starts_with("map-check-git-failed: fatal: [31m bad xxx"));
    assert!(failed.len() <= GIT_FAILED.len() + 2 + DETAIL_MAX_CHARS);
}

#[test]
fn a_stopped_run_and_one_over_its_time_keep_nothing_and_say_which() {
    let project = Project::with_findings("ended");
    // Sent before the run began, as the page may; a stop for another run changes nothing.
    stop_map_check("ended-a".into());
    let stopped = project.run_as("ended-a").unwrap();
    assert_eq!(stopped.outcome, Outcome::Stopped);
    assert_eq!((stopped.concepts, stopped.findings.len()), (0, 0));
    assert_eq!(project.run_as("ended-b").unwrap().outcome, Outcome::Checked);
    // The stop was for one run: the id is free again.
    assert_eq!(project.run_as("ended-a").unwrap().outcome, Outcome::Checked);

    let over = check_folder(
        &crate::vault::GrantedVault::at(&project.vault()),
        Arc::default(),
        Duration::ZERO,
    )
    .unwrap();
    assert_eq!(over.outcome, Outcome::OverTime);
    assert_eq!((over.concepts, over.findings.len()), (0, 0));
}

#[test]
fn past_the_bound_the_count_is_true_and_the_rows_only_this_check_finds_come_first() {
    let finding = |rule, n: usize| MapCheckFinding {
        rule,
        concept_id: format!("capabilities/c{n:05}"),
        path: "src/a.ts".into(),
        date: None,
        days_behind: None,
    };
    let left_out: Vec<String> = (0..=MAX_LEFT_OUT)
        .map(|n| format!("elements/e{n:05}"))
        .collect();
    let mut findings: Vec<MapCheckFinding> = (0..MAX_FINDINGS)
        .map(|n| finding(MapCheckRule::CodeChanged, n))
        .collect();
    findings.push(finding(MapCheckRule::NamesGoneFile, 9));
    findings.sort_unstable();
    let result = MapCheckResult::checked(
        MapCheck {
            concepts: 11_001,
            compared: 6_000,
            left_out: left_out.clone(),
            has_code: true,
            findings,
        },
        false,
        None,
    );
    assert_eq!(result.findings.len(), MAX_FINDINGS);
    assert_eq!(result.total_findings, MAX_FINDINGS + 1);
    assert_eq!(result.findings[0].rule, MapCheckRule::NamesGoneFile);
    assert_eq!(result.not_dated, MAX_LEFT_OUT + 1);
    assert_eq!(result.left_out, left_out[..MAX_LEFT_OUT]);
}

struct Reading(Option<Pressure>, Option<(f64, f64)>);

impl Gauge for Reading {
    fn pressure(&self) -> Option<Pressure> {
        self.0
    }
    fn load_averages(&self) -> Option<(f64, f64)> {
        self.1
    }
    fn logical_cores(&self) -> u32 {
        8
    }
}

#[test]
fn a_scheduled_check_waits_two_minutes_and_for_a_computer_that_is_free() {
    let two_minutes = 120_000;
    let free = Reading(Some(Pressure::Normal), Some((3.9, 3.9)));
    assert!(may_start(two_minutes, 0, Some(&free), false));
    assert!(!may_start(two_minutes - 1, 0, Some(&free), false));
    for busy in [
        Reading(Some(Pressure::Warning), Some((0.1, 0.1))),
        Reading(Some(Pressure::Normal), Some((4.0, 0.1))),
        Reading(Some(Pressure::Normal), Some((0.1, 4.0))),
        Reading(Some(Pressure::Normal), None),
    ] {
        assert!(!may_start(two_minutes, 0, Some(&busy), false));
    }
    assert!(
        may_start(two_minutes, 0, None, false),
        "a system without a gauge"
    );
    assert!(!may_start(two_minutes - 1, 0, None, false));
}

#[test]
fn an_overdue_check_starts_under_load_but_not_under_memory_pressure_nor_as_the_app_opens() {
    let two_minutes = 120_000;
    let loaded = Reading(Some(Pressure::Normal), Some((30.0, 30.0)));
    assert!(!may_start(two_minutes, 0, Some(&loaded), false));
    assert!(may_start(two_minutes, 0, Some(&loaded), true));
    assert!(!may_start(two_minutes - 1, 0, Some(&loaded), true));
    for pressure in [Pressure::Warning, Pressure::Critical] {
        let short_of_memory = Reading(Some(pressure), Some((0.1, 0.1)));
        assert!(!may_start(two_minutes, 0, Some(&short_of_memory), true));
    }
}

#[test]
fn a_folder_too_deep_is_said_and_one_skipped_by_rule_is_not() {
    let project = Project::with_findings("partly-listed");
    for folder in ["dist", "node_modules", ".hidden"] {
        std::fs::create_dir_all(project.vault().join(folder)).unwrap();
        project.write(
            &format!("map/{folder}/note.md"),
            "---\nkind: element\n---\n",
        );
    }
    let whole = project.run().unwrap();
    assert_eq!((whole.concepts, whole.partly_listed), (1, false));

    let deep = "deep/".repeat(confined_files::VAULT_WALK_MAX_DEPTH + 1);
    std::fs::create_dir_all(project.vault().join(deep)).unwrap();
    let partly = project.run().unwrap();
    assert_eq!((partly.concepts, partly.partly_listed), (1, true));
}

#[cfg(unix)]
#[test]
fn a_folder_the_system_refuses_is_said() {
    use std::os::unix::fs::PermissionsExt;

    let project = Project::with_findings("refused-folder");
    let shut = project.vault().join("shut");
    std::fs::create_dir_all(&shut).unwrap();
    let chmod = |mode| std::fs::set_permissions(&shut, std::fs::Permissions::from_mode(mode));
    chmod(0o000).unwrap();
    let partly = project.run();
    chmod(0o755).unwrap();
    assert!(partly.unwrap().partly_listed);
}
