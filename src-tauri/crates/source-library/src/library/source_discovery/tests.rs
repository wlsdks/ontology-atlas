use super::*;
use crate::library::discovery_rules::SkipReason;
use crate::library::fixture_folder::{
    PLAN_PDF_BYTES, discovery_cases, fixture_with_vault, plant_file,
};
use crate::library::source_import::{ImportControl, import_source_files, import_sources};
use std::fs;
use std::path::PathBuf;

/// Plants each row as a file of its size and returns what the real walk offers from the open
/// folder; a bound code root refuses more, which has its own test below.
fn offered_by_the_walk(label: &str, rows: &[serde_json::Value]) -> Vec<String> {
    let (fixture, vault) = fixture_with_vault(label);
    let project = fixture.join("project");
    for row in rows {
        let file = row["path"]
            .as_str()
            .unwrap()
            .split('/')
            .fold(project.clone(), |path, segment| path.join(segment));
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        let bytes = usize::try_from(row["bytes"].as_u64().unwrap()).unwrap();
        fs::write(&file, vec![b'x'; bytes]).unwrap();
    }
    let project = confined_files::verbatim::canonicalize(&project).unwrap();
    let _scope = granted_vault::EnforcedScope::granting(&[PathBuf::from(&vault), project.clone()]);
    let report = walk_roots(&[DiscoveryRoot {
        root_path: project.to_string_lossy().into_owned(),
        label: "project".into(),
        skip_relative: Vec::new(),
        open_folder: true,
    }]);
    fs::remove_dir_all(fixture).unwrap();
    let mut offered: Vec<String> = report
        .candidates
        .into_iter()
        .map(|candidate| candidate.relative_path)
        .collect();
    offered.sort();
    offered
}

#[test]
fn the_owners_three_junk_files_yield_no_suggestion() {
    let cases = discovery_cases();
    let offered = offered_by_the_walk("owner-report", cases["ownerReport"].as_array().unwrap());
    assert_eq!(offered, Vec::<String>::new());
}

#[test]
fn the_shared_discovery_table_holds_for_the_native_walk() {
    let cases = discovery_cases();
    let rows = cases["files"].as_array().unwrap();
    let mut expected: Vec<String> = rows
        .iter()
        .filter(|row| row["offered"].as_bool().unwrap())
        .map(|row| row["path"].as_str().unwrap().to_string())
        .collect();
    expected.sort();
    assert_eq!(offered_by_the_walk("discovery-table", rows), expected);
}

#[test]
fn a_discovered_candidate_imports_through_the_string_the_page_builds() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-disc");
    let vault = base.join("vault");
    let project = base.join("project");
    fs::create_dir_all(&vault).unwrap();
    fs::create_dir_all(&project).unwrap();
    fs::write(project.join("plan.pdf"), PLAN_PDF_BYTES).unwrap();
    let root_path = format!("{}/", project.to_string_lossy());
    let vault = confined_files::verbatim::canonicalize(&vault).unwrap();
    let project = confined_files::verbatim::canonicalize(&project).unwrap();

    let _scope = granted_vault::EnforcedScope::granting(&[vault.clone(), project]);

    let report = walk_roots(&[DiscoveryRoot {
        root_path: root_path.clone(),
        label: "project".into(),
        skip_relative: Vec::new(),
        open_folder: false,
    }]);
    assert_eq!(report.candidates.len(), 1);
    let candidate = &report.candidates[0];
    assert_eq!(candidate.root_path, root_path);
    let page_string = format!("{}/{}", candidate.root_path, candidate.relative_path);

    let results = import_source_files(
        vault.to_string_lossy().to_string(),
        vec![page_string],
        "import".into(),
    )
    .unwrap();
    assert_eq!(results[0].status, "added");
    assert!(vault.join("sources/plan.pdf").is_file());
}

#[test]
fn discovery_refuses_a_source_root_the_vault_gate_forbids() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-badroot");
    let bundle = base.join("thing.app");
    fs::create_dir_all(&bundle).unwrap();
    fs::write(bundle.join("plan.pdf"), b"%PDF-1.7\n").unwrap();
    let bundle = confined_files::verbatim::canonicalize(&bundle).unwrap();

    let _scope = granted_vault::EnforcedScope::granting(std::slice::from_ref(&bundle));

    let report = walk_roots(&[DiscoveryRoot {
        root_path: bundle.to_string_lossy().to_string(),
        label: "bundle".into(),
        skip_relative: Vec::new(),
        open_folder: false,
    }]);
    assert!(report.candidates.is_empty());
    assert_eq!(report.unreadable_roots, vec!["bundle".to_string()]);
}

#[test]
fn found_files_keep_their_folders_and_vault_folders_are_never_walked() {
    let (fixture, vault) = fixture_with_vault("keep-folders");
    let vault_path = PathBuf::from(&vault);
    for name in [
        "meetings/weekly.md",
        "contracts/weekly.md",
        "contracts/sub/weekly.md",
        "tests/plan.md",
        "sources/old.pdf",
        "wiki/page.md",
        "organization/roles/claims-lead.md",
        "README.md",
    ] {
        plant_file(&vault_path.join(name), 200);
    }
    let _scope = granted_vault::EnforcedScope::granting(std::slice::from_ref(&vault_path));
    let report = walk_roots(&[DiscoveryRoot {
        root_path: vault.clone(),
        label: "vault".into(),
        skip_relative: Vec::new(),
        open_folder: true,
    }]);
    let mut found: Vec<String> = report
        .candidates
        .iter()
        .map(|c| c.relative_path.clone())
        .collect();
    found.sort();
    assert_eq!(
        found,
        vec![
            "contracts/sub/weekly.md",
            "contracts/weekly.md",
            "meetings/weekly.md",
            "tests/plan.md"
        ]
    );
    let keys = report
        .candidates
        .iter()
        .map(|c| format!("{}/{}", c.root_path, c.relative_path))
        .collect::<Vec<_>>();
    let results = import_sources(&vault, &keys, &ImportControl::default()).unwrap();
    assert!(
        results.iter().all(|row| row.status == "added"),
        "{results:?}"
    );
    for landed in [
        "sources/meetings/weekly.md",
        "sources/contracts/weekly.md",
        "sources/contracts/sub/weekly.md",
    ] {
        assert!(vault_path.join(landed).is_file(), "{landed}");
    }
    fs::remove_dir_all(fixture).unwrap();
}

/// A bound code root's Markdown is developer documentation, its HTML a served page, its tests'
/// files expected outputs and its program's data what the code reads, never a suggestion.
#[test]
fn pages_tests_and_a_programs_data_are_offered_only_from_the_open_folder() {
    let (fixture, vault) = fixture_with_vault("markdown-roots");
    let project = fixture.join("project");
    plant_file(&project.join("docs/design.md"), 300);
    plant_file(&project.join("docs/design.pdf"), 300);
    plant_file(&project.join("scripts/preview/page.html"), 300);
    plant_file(&project.join("site/index.HTM"), 300);
    plant_file(&project.join("tests/goldens/layout.txt"), 300);
    plant_file(&project.join("src/Test/answers.tsv"), 300);
    plant_file(&project.join("src/__tests__/spec.ts.txt"), 300);
    plant_file(&project.join("crates/keys/src/scan/found.TXT"), 300);
    plant_file(&project.join("Scripts/data/mistakes.tsv"), 300);
    plant_file(&project.join("src/contracts/lease.pdf"), 300);
    plant_file(&project.join("research/answers.csv"), 300);
    plant_file(&project.join("package.json"), 300);
    plant_file(&project.join("crates/server/Cargo.toml"), 300);
    plant_file(&project.join("crates/server/surface/instructions.txt"), 300);
    plant_file(&project.join("crates/server/terms.pdf"), 300);
    plant_file(&project.join("crates/server/docs/meeting-notes.txt"), 300);
    plant_file(&project.join("docs/package.json"), 300);
    plant_file(&project.join("docs/research/interviews.csv"), 300);
    let project = confined_files::verbatim::canonicalize(&project).unwrap();
    let _scope = granted_vault::EnforcedScope::granting(&[PathBuf::from(&vault), project.clone()]);
    let report = walk_roots(&[DiscoveryRoot {
        root_path: project.to_string_lossy().into_owned(),
        label: "project".into(),
        skip_relative: Vec::new(),
        open_folder: false,
    }]);
    let mut found: Vec<&str> = report
        .candidates
        .iter()
        .map(|c| c.relative_path.as_str())
        .collect();
    found.sort_unstable();
    assert_eq!(
        found,
        vec![
            "crates/server/docs/meeting-notes.txt",
            "crates/server/terms.pdf",
            "docs/design.pdf",
            "docs/research/interviews.csv",
            "research/answers.csv",
            "src/contracts/lease.pdf"
        ]
    );
    fs::remove_dir_all(fixture).unwrap();
}

#[test]
fn the_open_folders_own_folders_are_skipped_in_any_letter_case() {
    let (fixture, vault) = fixture_with_vault("owned-case");
    let vault_path = PathBuf::from(&vault);
    for name in ["Sources/old.pdf", "WIKI/page.pdf", "notes/plan.pdf"] {
        plant_file(&vault_path.join(name), 200);
    }
    let _scope = granted_vault::EnforcedScope::granting(std::slice::from_ref(&vault_path));
    let report = walk_roots(&[DiscoveryRoot {
        root_path: vault,
        label: "vault".into(),
        skip_relative: Vec::new(),
        open_folder: true,
    }]);
    let found: Vec<&str> = report
        .candidates
        .iter()
        .map(|c| c.relative_path.as_str())
        .collect();
    assert_eq!(found, vec!["notes/plan.pdf"]);
    fs::remove_dir_all(fixture).unwrap();
}

/// An agent's page of repeated fixes is not a document to import, wherever it was saved.
#[test]
fn a_page_of_repeated_fixes_is_never_offered_as_a_source() {
    let (fixture, vault) = fixture_with_vault("repeated-fixes");
    let vault_path = PathBuf::from(&vault);
    let page = include_str!(
        "../../../../../../tests/fixtures/repeated-fixes/same-count-different-numbers.md"
    );
    fs::create_dir_all(vault_path.join("findings")).unwrap();
    fs::write(vault_path.join("findings/counts.md"), page).unwrap();
    plant_file(&vault_path.join("findings/plan.md"), 300);
    let _scope = granted_vault::EnforcedScope::granting(std::slice::from_ref(&vault_path));
    let offered = discover_source_candidates(vault, "vault".into()).candidates;
    let offered: Vec<&str> = offered.iter().map(|c| c.relative_path.as_str()).collect();
    assert_eq!(offered, ["findings/plan.md"]);
    fs::remove_dir_all(fixture).unwrap();
}

const OFFERED: &str = include_str!("fixtures/offered-sources.json");
const BINDINGS: &str = "src/shared/lib/vault-folder/native-vault/source-discovery-protocol.ts";
const WRITE_ENV: &str = "SOURCE_DISCOVERY_WRITE_BINDINGS";

/// `<root>\0<path>` of every candidate, the open folder spelled `/open` and the code folder `/code`.
fn keys(report: &SourceDiscoveryReport, open: &str, code: &str) -> Vec<String> {
    let mut keys: Vec<String> = report
        .candidates
        .iter()
        .map(|found| {
            let root = match found.root_path.as_str() {
                root if root == open => "/open",
                root if root == code => "/code",
                root => root,
            };
            format!("{root}\0{}", found.relative_path)
        })
        .collect();
    keys.sort();
    keys
}

#[test]
fn the_open_folder_and_its_code_folder_offer_what_the_screen_offered_before() {
    let recorded: serde_json::Value = serde_json::from_str(OFFERED).unwrap();
    let (fixture, open) = fixture_with_vault("offered");
    fs::create_dir_all(fixture.join("code")).unwrap();
    let code = confined_files::verbatim::canonicalize(fixture.join("code")).unwrap();
    let plant = |root: &Path, files: &serde_json::Value| {
        for (path, text) in files.as_object().unwrap() {
            let file = root.join(path);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, text.as_str().unwrap()).unwrap();
        }
    };
    plant(Path::new(&open), &recorded["open"]);
    plant(&code, &recorded["code"]);
    let code = code.to_string_lossy().into_owned();
    // Two projects of one repository: it is walked, and named, once.
    let binding = |project: &str| serde_json::json!({ "projectSlug": project, "sourceId": "s", "rootPath": code, "kind": "folder", "boundAt": "2026-01-01T00:00:00.000Z" });
    plant(
        Path::new(&open),
        &serde_json::json!({ ".ontology-atlas/project-sources.json": serde_json::json!({ "contractVersion": 1, "bindings": [binding("shop"), binding("till")] }).to_string() }),
    );
    let _scope =
        granted_vault::EnforcedScope::granting(&[PathBuf::from(&open), PathBuf::from(&code)]);

    let expected = |name: &str| serde_json::from_value::<Vec<String>>(recorded[name].clone());
    let before = discover_source_candidates(open.clone(), "open".into());
    let mut walked = expected("walked").unwrap();
    walked
        .retain(|key| expected("offered").unwrap().contains(key) || key.ends_with("imported.txt"));
    assert_eq!(
        keys(&before, &open, &code),
        walked,
        "nothing is imported yet"
    );
    assert_eq!(before.walked_roots, ["code"]);

    for name in recorded["imported"].as_array().unwrap() {
        plant_file(
            &Path::new(&open)
                .join("sources/2026")
                .join(name.as_str().unwrap()),
            80,
        );
    }
    let after = discover_source_candidates(open.clone(), "open".into());
    assert_eq!(keys(&after, &open, &code), expected("offered").unwrap());
}

#[test]
fn a_folder_the_person_never_granted_offers_nothing_and_is_named() {
    let (fixture, vault) = fixture_with_vault("ungranted");
    plant_file(&Path::new(&vault).join("plan.pdf"), 80);
    let _scope = granted_vault::EnforcedScope::granting(&[fixture.join("other")]);
    let report = discover_source_candidates(vault, "vault".into());
    assert!(report.candidates.is_empty());
    assert_eq!(report.unreadable_roots, ["vault"]);
}

#[test]
fn the_committed_typescript_bindings_match_the_rust_types() {
    use ts_rs::{Config, TS};
    fn declaration<T: TS>(config: &Config) -> String {
        format!(
            "{}export {}\n",
            T::docs().unwrap_or_default(),
            T::decl(config)
        )
    }
    let config = Config::new();
    let generated: String = [
        format!("// Generated from `src-tauri/crates/source-library/src/library/` by ts-rs; do not edit. Regenerate with\n// `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml -p source-library source_discovery`.\n"),
        declaration::<SkipReason>(&config),
        declaration::<SourceCandidate>(&config),
        declaration::<SourceDiscoveryReport>(&config),
    ]
    .join("\n")
    .lines()
    .map(|line| format!("{}\n", line.trim_end()))
    .collect();
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../..")
        .join(BINDINGS);
    if std::env::var_os(WRITE_ENV).is_some() {
        fs::write(&path, &generated).unwrap();
    }
    let committed = fs::read_to_string(&path)
        .unwrap_or_default()
        .replace("\r\n", "\n");
    assert!(
        committed == generated,
        "{BINDINGS} differs from the Rust types; run `{WRITE_ENV}=1 cargo test --manifest-path src-tauri/Cargo.toml -p source-library source_discovery`"
    );
}

#[test]
fn a_root_nobody_granted_yields_no_candidates() {
    let home = tempfile::tempdir().expect("a temporary folder");
    let _scope = granted_vault::EnforcedScope::granting(&[]);
    let root = home.path().to_string_lossy().to_string();
    let report = discover_source_candidates(root, "home".into());
    assert!(
        report.candidates.is_empty(),
        "an ungranted root yields no candidates"
    );
    assert_eq!(report.unreadable_roots, vec!["home".to_string()]);
}
