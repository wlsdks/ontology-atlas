use std::cell::RefCell;
use std::fs;
use std::path::Path;
use std::time::Instant;

use agent_file_scan::{AgentFileSource, HookStatus, ScanProgress, ScanStage, SkipReason};
use serde_json::json;

use super::{Repository, TOLD_AGAIN_AFTER, scan_own_folder, scan_repository};
use granted_vault::{EnforcedScope, grant_source_root};

const SECRET: &str = "sk-test-SECRET";

fn put(root: &Path, relative: &str, content: &str) {
    let path = root.join(relative);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, content).unwrap();
}

/// A repository holding its ontology in `ontology/`, bound as the project `shop`.
fn repository(base: &Path) -> (std::path::PathBuf, std::path::PathBuf) {
    let repo = base.join("repo");
    let vault = repo.join("ontology");
    fs::create_dir_all(vault.join(".ontology-atlas")).unwrap();
    let root = confined_files::verbatim::as_recorded(&repo);
    let root = root.to_string_lossy();
    let id = ::project_source::source_digest(&[b"folder", root.as_bytes()]);
    let row = json!({"projectSlug":"shop","sourceId":id,"rootPath":root,"kind":"folder","boundAt":"2026-12-17","receipt":{"projectSlug":"shop","sourceId":id,"sourceKind":"folder"}});
    let sidecar = json!({"contractVersion":1,"bindings":[row]});
    put(
        &vault,
        ".ontology-atlas/project-sources.json",
        &sidecar.to_string(),
    );
    (repo, vault)
}

#[test]
fn scans_the_bound_repository_and_keeps_secrets_on_the_disk() {
    let base = crate::test_folder::TestFolder::canonical("agent-files-scan");
    let (repo, vault) = repository(&base);
    let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
    grant_source_root(&repo);
    put(&repo, "AGENTS.md", "# Guide\n");
    put(&repo, ".claude/rules/a.md", "---\npaths: src/**\n---\n");
    put(&repo, ".claude/hooks/guard.sh", "#!/bin/sh\n");
    put(&repo, ".claude/hooks/.env", SECRET);
    put(&repo, ".env", SECRET);
    put(&repo, "README.md", SECRET);
    put(&repo, "src/index.ts", SECRET);
    let settings = json!({"env":{"TOKEN":SECRET},"hooks":{"PreToolUse":[{"hooks":[{"command":"bash .claude/hooks/guard.sh"}]}]}});
    put(&repo, ".claude/settings.json", &settings.to_string());
    fs::write(repo.join(".claude/rules/b.md"), [0_u8, 1, 2]).unwrap();

    let mut stages = Vec::new();
    let scan = scan_repository(&vault.to_string_lossy(), Some("shop"), |step| {
        stages.push(step.stage);
    })
    .unwrap();

    let paths: Vec<_> = scan.files.iter().map(|file| file.path.as_str()).collect();
    assert_eq!(
        paths,
        [
            "AGENTS.md",
            ".claude/settings.json",
            ".claude/rules/a.md",
            ".claude/hooks/guard.sh"
        ]
    );
    let reply = serde_json::to_string(&scan).unwrap();
    assert!(!reply.contains(SECRET), "{reply}");
    assert_eq!(scan.top_level_folders, ["src"]);
    assert_eq!(scan.skipped.len(), 1);
    assert_eq!(scan.skipped[0].path, ".claude/rules/b.md");
    assert_eq!(scan.skipped[0].reason, SkipReason::NotText);
    assert_eq!(scan.hook_groups[0].hooks[0].status, HookStatus::Wired);
    assert_eq!(stages.first(), Some(&ScanStage::Roots));
    assert_eq!(stages.last(), Some(&ScanStage::Hooks));
}

#[test]
fn a_refused_scan_says_when_a_newer_atlas_wrote_the_code_folders() {
    let base = crate::test_folder::TestFolder::canonical("agent-files-newer-grants");
    let (_, vault) = repository(&base);
    let scan = || scan_repository(&vault.to_string_lossy(), Some("shop"), |_| {}).unwrap_err();
    {
        let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
        assert_eq!(scan(), "source-root-not-granted");
    }
    let _scope = EnforcedScope::beside_newer_sources(&base, &[&vault]);
    assert_eq!(scan(), "source-root-not-granted: granted-by-newer-atlas");
}

#[test]
fn refuses_a_project_with_no_binding() {
    let base = crate::test_folder::TestFolder::canonical("agent-files-unbound");
    let (repo, vault) = repository(&base);
    let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
    grant_source_root(&repo);
    let refusal = scan_repository(&vault.to_string_lossy(), Some("other"), |_| {}).unwrap_err();
    assert_eq!(refusal, "harness-binding-ambiguous");
}

/// Before a map holds a project, no connection can be recorded, and the project the person opened
/// around it is read by the same rules.
#[test]
fn a_map_without_a_connection_reads_only_the_project_opened_around_it() {
    let base = crate::test_folder::TestFolder::canonical("agent-files-opened");
    let project = base.join("shop");
    let map = project.join("atlas");
    fs::create_dir_all(&map).unwrap();
    put(&project, "AGENTS.md", "# Guide\n");
    put(&project, ".env", SECRET);
    let scan = || scan_repository(&map.to_string_lossy(), None, |_| {});
    let nothing_to_read = "harness-no-opened-project";
    {
        let _map_only = EnforcedScope::granting(std::slice::from_ref(&map));
        assert_eq!(scan().unwrap_err(), nothing_to_read);
    }
    let _whole = EnforcedScope::granting(std::slice::from_ref(&project));
    let read = scan().unwrap();
    let paths: Vec<_> = read.files.iter().map(|file| file.path.as_str()).collect();
    assert_eq!(paths, ["AGENTS.md"]);
    assert!(!serde_json::to_string(&read).unwrap().contains(SECRET));
    assert!(!map.join(".ontology-atlas").exists(), "nothing is recorded");

    for record in [r#"{"contractVersion":1,"bindings":[]}"#, "damaged"] {
        put(&map, ".ontology-atlas/project-sources.json", record);
        assert_eq!(scan().unwrap_err(), nothing_to_read, "{record}");
    }
}

/// "Open as is": the opened folder is the repository, with no map folder below it.
#[test]
fn a_code_folder_opened_as_it_is_reads_its_own_files() {
    let base = crate::test_folder::TestFolder::canonical("agent-files-as-is");
    let (code, notes, hidden) = (
        base.join("shop"),
        base.join("notes"),
        base.join(".cache/shop"),
    );
    for folder in [&code, &notes, &hidden] {
        fs::create_dir_all(folder).unwrap();
        put(folder, "AGENTS.md", "# Guide\n");
        put(folder, ".env", SECRET);
    }
    put(&code, "package.json", "{}");
    put(&hidden, "package.json", "{}");
    let scan = |folder: &Path| scan_repository(&folder.to_string_lossy(), None, |_| {});
    let nothing_to_read = "harness-no-opened-project";
    let _scope = EnforcedScope::granting(std::slice::from_ref(&base));

    let read = scan(&code).unwrap();
    let paths: Vec<_> = read.files.iter().map(|file| file.path.as_str()).collect();
    assert_eq!(paths, ["AGENTS.md"]);
    assert!(!serde_json::to_string(&read).unwrap().contains(SECRET));
    assert!(
        !code.join(".ontology-atlas").exists(),
        "nothing is recorded"
    );

    assert_eq!(scan(&notes).unwrap_err(), nothing_to_read, "notes alone");
    assert_eq!(
        scan(&hidden).unwrap_err(),
        nothing_to_read,
        "below a hidden folder"
    );
    put(&code, ".ontology-atlas/project-sources.json", "damaged");
    assert_eq!(
        scan(&code).unwrap_err(),
        nothing_to_read,
        "a record says which"
    );
}

/// The agent files Atlas puts in a folder it makes, read with no code folder recorded.
#[test]
fn a_map_with_no_code_folder_reads_the_agent_files_of_its_own_folder_alone() {
    let base = crate::test_folder::TestFolder::canonical("agent-files-own");
    let project = base.join("shop");
    let map = project.join("atlas");
    put(&project, "AGENTS.md", "# The code around it\n");
    put(&map, "AGENTS.md", "# The map\n");
    put(&map, ".claude/skills/atlas-review/SKILL.md", "# Review\n");
    put(
        &map,
        ".mcp.json",
        &json!({"mcpServers":{"ontology-atlas":{"command":"atlas","env":{"TOKEN":SECRET}}}})
            .to_string(),
    );
    put(&map, ".env", SECRET);
    put(&map, ".claude/skills/atlas-review/credentials.json", SECRET);
    put(&map, "capabilities/pay.md", SECRET);
    let outside = base.join("elsewhere");
    put(&outside, "guide.md", SECRET);
    put(&outside, "rules/a.md", SECRET);
    crate::test_folder::link(outside.join("guide.md"), &map.join("CLAUDE.md"));
    crate::test_folder::link(outside.join("rules"), &map.join(".claude/rules"));
    let scan = || scan_own_folder(&map.to_string_lossy(), |_| {});
    let _whole = EnforcedScope::granting(std::slice::from_ref(&project));

    let read = scan().unwrap();
    let paths: Vec<_> = read.files.iter().map(|file| file.path.as_str()).collect();
    assert_eq!(
        paths,
        [
            "AGENTS.md",
            ".mcp.json",
            ".claude/skills/atlas-review/SKILL.md"
        ]
    );
    assert_eq!(read.files[0].text, "# The map\n");
    assert!(!serde_json::to_string(&read).unwrap().contains(SECRET));
    assert!(!map.join(".ontology-atlas").exists(), "nothing is recorded");

    for record in [r#"{"contractVersion":1,"bindings":[]}"#, "damaged"] {
        put(&map, ".ontology-atlas/project-sources.json", record);
        assert_eq!(scan().unwrap_err(), "harness-no-opened-project", "{record}");
    }
}

#[test]
fn a_folder_with_no_agent_file_answers_with_none_and_one_not_opened_is_refused() {
    let base = crate::test_folder::TestFolder::canonical("agent-files-own-none");
    let map = base.join("notes");
    put(&map, "project.md", "# Notes\n");
    let scan = || scan_own_folder(&map.to_string_lossy(), |_| {});
    {
        let _other = EnforcedScope::granting(&[base.join("other")]);
        assert_eq!(scan().unwrap_err(), "vault-root-not-granted");
    }
    let _scope = EnforcedScope::granting(std::slice::from_ref(&map));
    let read = scan().unwrap();
    assert!(read.files.is_empty() && read.skipped.is_empty());
}

/// One entry more than the scan of the other tabs lists in a folder: Experiments keeps the 2,000
/// greatest names and says how many more records there are, and that scan still reads, since the
/// two passes list apart. Most entries are folders, which both passes count and none reads.
// Twenty thousand new folders take a Windows machine minutes, and the limit is the same there.
#[cfg(unix)]
#[test]
fn a_crowded_experiments_folder_fails_nothing_else() {
    /// `LISTING_MAX_ENTRIES` of `harness_source`.
    const LISTED_AT_MOST: usize = 20_000;
    let base = crate::test_folder::TestFolder::canonical("agent-files-experiments");
    let (repo, vault) = repository(&base);
    let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
    grant_source_root(&repo);
    put(&repo, "AGENTS.md", "# Guide\n");
    put(&repo, ".claude/rules/a.md", "rule\n");
    put(
        &repo,
        "package.json",
        r#"{"scripts":{"test":"vitest run"}}"#,
    );
    let folder = repo.join("docs/experiments");
    fs::create_dir_all(&folder).unwrap();
    for index in 0..2_100 {
        let text = format!("---\ndoc_type: experiment\ndate: 2026-01-01\n---\n{index}\n");
        fs::write(folder.join(format!("2026-01-01-{index:05}.md")), text).unwrap();
    }
    for index in 2_100..=LISTED_AT_MOST {
        fs::create_dir(folder.join(index.to_string())).unwrap();
    }

    let scan = scan_repository(&vault.to_string_lossy(), Some("shop"), |_| {}).unwrap();
    let paths: Vec<_> = scan.files.iter().map(|file| file.path.as_str()).collect();
    assert_eq!(paths, ["AGENTS.md", ".claude/rules/a.md"]);
    assert_eq!(scan.check_scripts.len(), 1);
    assert!(scan.skipped.is_empty());

    let answer =
        super::read_harness_experiments(vault.to_string_lossy().into_owned(), "shop".into())
            .unwrap();
    assert_eq!(answer.more_not_read, 100);
    assert_eq!(answer.records.len(), 2_000);
    assert_eq!(answer.records[0].file, "2026-01-01-02099.md");
    assert_eq!(answer.records[1_999].file, "2026-01-01-00100.md");
}

#[test]
fn a_long_step_is_told_again_while_the_disk_answers() {
    let base = crate::test_folder::TestFolder::canonical("agent-files-told-again");
    put(&base, "AGENTS.md", "# Guide\n");
    let mut told = Vec::new();
    {
        let mut report = |step: ScanProgress| told.push(step.done);
        let repository = Repository {
            folder: connected_code::harness_source::CodeFolder::open(&base).unwrap(),
            told: RefCell::new((None, Instant::now())),
            report: RefCell::new(&mut report),
        };
        repository.tell(ScanProgress {
            stage: ScanStage::Roots,
            done: 1,
            total: None,
        });
        repository.read("AGENTS.md").unwrap();
        let long_ago = Instant::now().checked_sub(TOLD_AGAIN_AFTER * 2).unwrap();
        repository.told.borrow_mut().1 = long_ago;
        repository.list("").unwrap();
        repository.exists("AGENTS.md");
    }
    assert_eq!(told, [1, 1]);
}
