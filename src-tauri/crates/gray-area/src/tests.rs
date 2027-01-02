use super::*;
use crate::operations::asked_tests::{evidence, evidence_while, scope, standing};
use crate::scope::observe_source;
use std::fs;
use std::path::PathBuf;

#[test]
fn oversized_scopes_can_be_recovered_with_a_narrower_selection() {
    let mut nodes = vec![json!({"uid":"project-id","slug":"project","kind":"project"})];
    let mut edges = Vec::new();
    for index in 0..40 {
        let slug = format!("elements/member-{index}");
        nodes.push(json!({"uid":format!("member-{index}"),"slug":slug,"kind":"element"}));
        edges.push(json!({"from":"project","to":slug,"via":"contains"}));
    }
    assert_eq!(
        selected_scope(&nodes, &edges, "project", &["project-id".into()]).unwrap_err(),
        Stop::ScopeLimit
    );
    let oversized: Vec<_> = (0..13).map(|index| format!("member-{index}")).collect();
    assert_eq!(
        selected_scope(&nodes, &edges, "project", &oversized).unwrap_err(),
        Stop::ScopeLimit
    );
    let (scope, _) = selected_scope(&nodes, &edges, "project", &["member-0".into()]).unwrap();
    assert_eq!(scope, vec!["elements/member-0"]);
}

/// A store as most folders write it: the capability says what is done and its element where.
fn store() -> (Vec<Value>, Vec<Value>) {
    let node = |slug: &str, kind: &str, path: Option<&str>| json!({"uid":format!("uid-{slug}"),"slug":slug,"kind":kind,"path":path});
    let edge = |from: &str, via: &str, to: &str| json!({"from":from,"to":to,"via":via});
    let nodes = vec![
        node("store", "project", None),
        node("marketing", "domain", None),
        node("redeem", "capability", None),
        node("issue", "capability", Some("src/issue.ts")),
        node("review", "capability", None),
        node("wallet", "element", Some("src/wallet/wallet.ts")),
        node("page", "element", Some("../page.ts")),
        node("elsewhere", "element", Some("src/elsewhere.ts")),
    ];
    let edges = vec![
        edge("store", "domains", "marketing"),
        edge("redeem", "domain", "marketing"),
        edge("issue", "domain", "marketing"),
        edge("review", "domain", "marketing"),
        edge("redeem", "elements", "wallet"),
        edge("issue", "elements", "wallet"),
        edge("review", "elements", "page"),
    ];
    (nodes, edges)
}
fn chosen(slugs: &[&str]) -> Vec<String> {
    slugs.iter().map(|slug| format!("uid-{slug}")).collect()
}

#[test]
fn a_capability_is_checked_with_the_elements_it_contains() {
    let (nodes, edges) = store();
    let (scope, _) = selected_scope(&nodes, &edges, "store", &chosen(&["redeem"])).unwrap();
    assert_eq!(scope, ["redeem", "wallet"]);
    assert_eq!(source_folders(&nodes, &scope).unwrap(), ["src/wallet"]);
    let (scope, _) = selected_scope(&nodes, &edges, "store", &chosen(&["marketing"])).unwrap();
    assert_eq!(
        scope,
        ["issue", "marketing", "page", "redeem", "review", "wallet"]
    );
    let outside = selected_scope(&nodes, &edges, "store", &chosen(&["elsewhere"]));
    assert_eq!(outside.unwrap_err(), Stop::ScopeInvalid);
}

#[test]
fn an_elements_capabilities_are_read_beside_it_and_their_code_is_not_checked() {
    let (nodes, edges) = store();
    let (scope, _) = selected_scope(&nodes, &edges, "store", &chosen(&["wallet"])).unwrap();
    assert_eq!(scope, ["wallet"]);
    assert_eq!(
        capabilities_around(&nodes, &edges, &scope),
        ["issue", "redeem"]
    );
    assert_eq!(source_folders(&nodes, &scope).unwrap(), ["src/wallet"]);
    let mut full = scope;
    full.extend((2..MOST_DOCUMENTS).map(|n| format!("other-{n}")));
    assert_eq!(capabilities_around(&nodes, &edges, &full), ["issue"]);
}

/// A folder to compare that is missing is not one too many, and a path out of the code folder is none.
#[test]
fn a_scope_without_code_is_told_from_one_that_is_too_large() {
    let (mut nodes, edges) = store();
    let (scope, _) = selected_scope(&nodes, &edges, "store", &chosen(&["review"])).unwrap();
    assert_eq!(scope, ["page", "review"]);
    assert_eq!(
        source_folders(&nodes, &scope).unwrap_err(),
        Stop::ScopeNoCode
    );
    let many =
        (0..=MOST_FOLDERS).map(|n| json!({"slug":format!("n{n}"),"path":format!("src/{n}/a.ts")}));
    nodes.extend(many);
    let scope: Vec<String> = (0..=MOST_FOLDERS).map(|n| format!("n{n}")).collect();
    assert_eq!(
        source_folders(&nodes, &scope).unwrap_err(),
        Stop::ScopeLimit
    );
}

fn minutes(count: u64) -> Budget {
    Budget::of(Duration::from_mins(count))
}

struct Fixture {
    root: test_folder::TestFolder,
    vault: PathBuf,
    code: PathBuf,
    basis: EvidenceBasis,
    /// The vault granted as a vault and the code only as a source, as the app holds them.
    _grants: granted_vault::EnforcedScope,
}
impl Fixture {
    fn new() -> Self {
        let root = test_folder::TestFolder::new("gray");
        let vault = root.join("vault");
        let code = root.join("code");
        fs::create_dir_all(vault.join(".ontology-atlas")).unwrap();
        fs::create_dir_all(code.join("src")).unwrap();
        fs::write(
            vault.join("project.md"),
            "---\nkind: project\nslug: project\n---\n## Uncertainty\nnot read\n",
        )
        .unwrap();
        fs::write(code.join("src/a.ts"), "export const value = true;\n").unwrap();
        let code = confined_files::verbatim::canonicalize(&code).unwrap();
        let vault = confined_files::verbatim::canonicalize(&vault).unwrap();
        let source_id =
            project_source::source_digest(&[b"folder", code.to_string_lossy().as_bytes()]);
        let binding = json!({"projectSlug":"project","sourceId":source_id,"rootPath":code.to_string_lossy(),"kind":"folder","boundAt":"2026-09-28","receipt":{"projectSlug":"project","sourceId":source_id,"sourceKind":"folder"}});
        fs::write(
            vault.join(".ontology-atlas/project-sources.json"),
            json!({"contractVersion":1,"bindings":[binding]}).to_string(),
        )
        .unwrap();
        let grants = granted_vault::EnforcedScope::as_the_app(&vault, &[&code]);
        let granted = granted_vault::GrantedVault::at(&vault);
        let bound = resolve_binding(&granted, "project").unwrap();
        let basis = EvidenceBasis {
            project_slug: "project".into(),
            selected_uids: vec!["node".into()],
            source_id: SourceId(source_id),
            source_fingerprint: observe_source(&code).unwrap().fingerprint,
            source_roots: vec![".".into()],
            graph_digest: "unchanged-graph".into(),
            body_digest: vault_digest(&granted).unwrap(),
            binding_digest: bound.binding_digest,
        };
        Self {
            root,
            vault,
            code,
            basis,
            _grants: grants,
        }
    }
    /// A read that failed is no change, though the page hears the same of both.
    fn current(&self) -> bool {
        let vault = granted_vault::GrantedVault::at(&self.vault);
        let stands = still_stands(&vault, &self.basis, &[], &minutes(1)).expect("read whole");
        assert_eq!(standing(&self.vault, &self.basis, &[]), json!(stands));
        stands
    }
    /// A check that found nothing but what the fixture holds.
    fn found(&self) -> CheckEvidence {
        CheckEvidence {
            snapshot_id: SnapshotId("sha256:found".into()),
            measured_at: Moment::parse("2026-12-26T00:00:00Z").unwrap(),
            basis: self.basis.clone(),
            nodes: Vec::new(),
            edges: Vec::new(),
            imports: Vec::new(),
            drift: Vec::new(),
            recorded_reads: Vec::new(),
            witnesses: Vec::new(),
            left_out: Vec::new(),
            coverage: GrayAreaCoverage {
                files_scanned: Count::of(0),
                inventory_files: Count::of(0),
                source_folders: Vec::new(),
                max_files: Count::of(0),
                imports_available: true,
                imports_limited: false,
                unresolved_imports: Count::of(0),
                unsupported: Vec::new(),
                reads_limited: false,
                recorded_reads_total: Count::of(0),
                dates: evidence::DatesRead::Compared,
                undated: Count::of(0),
                limits: Vec::new(),
            },
        }
    }
}
#[test]
fn a_body_only_same_size_same_mtime_edit_invalidates_the_snapshot() {
    let f = Fixture::new();
    assert!(f.current());
    let path = f.vault.join("project.md");
    let time = fs::metadata(&path).unwrap().modified().unwrap();
    let text = fs::read_to_string(&path)
        .unwrap()
        .replace("not read", "now read");
    fs::write(&path, text).unwrap();
    fs::File::open(path)
        .unwrap()
        .set_times(fs::FileTimes::new().set_modified(time))
        .unwrap();
    assert!(!f.current());
}
#[test]
fn a_grant_taken_back_while_a_check_reads_ends_it() {
    let f = shop();
    let vault = granted_vault::GrantedVault::at(&f.vault);
    let basis = EvidenceBasis {
        body_digest: vault_digest(&vault).unwrap(),
        ..f.basis.clone()
    };
    let asked = |revoked: bool| {
        evidence_while(&f.vault, &[UID_COUPON], &f.basis.binding_digest, || {
            if revoked {
                std::mem::forget(granted_vault::EnforcedScope::granting(&[]));
            }
            CheckEvidence {
                basis: basis.clone(),
                ..f.found()
            }
        })
    };
    assert_eq!(asked(false)["kind"], "read");
    assert_eq!(asked(true), json!({"refused": "vault-root-not-granted"}));
}
#[test]
fn the_files_a_check_showed_are_read_again_only_inside_the_code_folder() {
    let f = Fixture::new();
    let digest_of = |at: &Path| sha256_of(&fs::read_to_string(at).unwrap());
    let stands = |path: &str, sha: &str| standing(&f.vault, &f.basis, &[(path, sha)]);
    let shown = digest_of(&f.code.join("src/a.ts"));
    assert_eq!(stands("src/a.ts", &shown), json!(true));
    assert_eq!(stands("src/a.ts", "another"), json!(false));

    let outside = f.root.join("outside.ts");
    fs::write(&outside, "export const outside = 1;\n").unwrap();
    let digest = digest_of(&outside);
    for path in [
        "../outside.ts",
        "src/../../outside.ts",
        outside.to_str().unwrap(),
    ] {
        assert_eq!(stands(path, &digest), json!(false), "{path}");
    }
}
#[test]
fn source_content_and_new_scan_limit_invalidate_without_a_git_timestamp() {
    let f = Fixture::new();
    let path = f.code.join("src/a.ts");
    let time = fs::metadata(&path).unwrap().modified().unwrap();
    fs::write(&path, "export const value = null;\n").unwrap();
    fs::File::open(path)
        .unwrap()
        .set_times(fs::FileTimes::new().set_modified(time))
        .unwrap();
    assert!(!f.current());
    let g = Fixture::new();
    fs::write(g.code.join("src/large.ts"), vec![b'x'; 512 * 1024 + 1]).unwrap();
    assert!(!g.current());
}
#[test]
fn resolver_only_edits_and_negative_candidate_additions_invalidate_currentness() {
    let mut f = Fixture::new();
    let config = f.code.join("tsconfig.json");
    fs::write(
        &config,
        r#"{"compilerOptions":{"paths":{"policy":["src/old.ts"]}}}"#,
    )
    .unwrap();
    f.basis.source_fingerprint = observe_source(&f.code).unwrap().fingerprint;
    let time = fs::metadata(&config).unwrap().modified().unwrap();
    fs::write(
        &config,
        r#"{"compilerOptions":{"paths":{"policy":["src/new.ts"]}}}"#,
    )
    .unwrap();
    fs::File::open(config)
        .unwrap()
        .set_times(fs::FileTimes::new().set_modified(time))
        .unwrap();
    assert!(!f.current());
    let g = Fixture::new();
    fs::write(g.code.join("src/policy.ts"), "export const policy=true;").unwrap();
    assert!(!g.current());
}
#[test]
fn replacing_a_directory_with_identical_names_and_bytes_invalidates_its_identity() {
    let f = Fixture::new();
    let original = f.code.join("src");
    let moved = f.code.join("previous");
    fs::rename(&original, &moved).unwrap();
    fs::create_dir(&original).unwrap();
    fs::copy(moved.join("a.ts"), original.join("a.ts")).unwrap();
    fs::remove_dir_all(moved).unwrap();
    assert!(!f.current());
}
#[test]
fn a_rebound_root_is_not_the_same_evidence_even_with_identical_code() {
    let f = Fixture::new();
    let path = f.vault.join(".ontology-atlas/project-sources.json");
    let mut data: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
    data["bindings"][0]["boundAt"] = json!("2026-09-29");
    fs::write(path, data.to_string()).unwrap();
    assert!(!f.current());
}
#[test]
fn a_picker_rejected_root_never_offers_source_recovery() {
    let f = Fixture::new();
    let sidecar = f.vault.join(".ontology-atlas/project-sources.json");
    let mut data: Value = serde_json::from_slice(&fs::read(&sidecar).unwrap()).unwrap();
    let source_id = project_source::source_digest(&[b"folder", b"/"]);
    data["bindings"][0]["rootPath"] = json!("/");
    data["bindings"][0]["sourceId"] = json!(source_id);
    data["bindings"][0]["receipt"]["sourceId"] = json!(source_id);
    fs::write(sidecar, data.to_string()).unwrap();
    let _scope = granted_vault::EnforcedScope::granting(std::slice::from_ref(&f.vault));
    assert_eq!(
        scope(&f.vault, "project", None),
        json!({"kind":"stopped","why":"source-rejected"})
    );
}
/// Each reason a check stops for is told apart, so the page never blames a folder that is fine.
#[test]
fn a_connection_that_cannot_be_used_says_which_part_of_it_is_wrong() {
    let f = Fixture::new();
    let record = f.vault.join(".ontology-atlas/project-sources.json");
    let sound: Value = serde_json::from_slice(&fs::read(&record).unwrap()).unwrap();
    let asked = |project: &str| {
        let read = scope(&f.vault, project, None);
        assert_eq!(read["kind"], "stopped", "{read}");
        read["why"].clone()
    };
    assert_eq!(asked("another"), "binding-missing");

    let mut twice = sound.clone();
    let binding = sound["bindings"][0].clone();
    twice["bindings"].as_array_mut().unwrap().push(binding);
    fs::write(&record, twice.to_string()).unwrap();
    assert_eq!(asked("project"), "binding-ambiguous");

    fs::write(&record, "{").unwrap();
    assert_eq!(asked("project"), "binding-record-invalid");
    fs::write(&record, r#"{"contractVersion":2,"bindings":[]}"#).unwrap();
    assert_eq!(asked("project"), "binding-record-newer");

    fs::write(&record, sound.to_string()).unwrap();
    fs::rename(&f.code, f.root.join("moved")).unwrap();
    assert_eq!(asked("project"), "source-missing");

    fs::remove_file(&record).unwrap();
    assert_eq!(asked("project"), "binding-missing");
}
#[test]
fn an_ontology_that_cannot_be_hashed_never_blames_the_code_folder() {
    let f = Fixture::new();
    let read = || {
        let read = evidence(&f.vault, &["node"], &f.basis.binding_digest);
        assert_eq!(read["kind"], "stopped", "{read}");
        read["why"].clone()
    };
    std::os::unix::fs::symlink(f.vault.join("project.md"), f.vault.join("linked.md")).unwrap();
    assert_eq!(read(), "vault-link");
    fs::remove_file(f.vault.join("linked.md")).unwrap();
    git(&f.vault, &["init", "-q"], "2026-12-01T00:00:00Z");
    assert_eq!(read(), "git-unavailable", "a repository without a commit");
    fs::remove_dir_all(f.vault.join(".git")).unwrap();
    fs::write(f.vault.join("binary.md"), [0xff, 0xfe]).unwrap();
    assert_eq!(read(), "vault-unavailable");
}
#[test]
fn source_recovery_preserves_the_content_grant_and_binding() {
    let f = Fixture::new();
    let before = fs::read(f.vault.join(".ontology-atlas/project-sources.json")).unwrap();
    {
        let _scope = granted_vault::EnforcedScope::granting(std::slice::from_ref(&f.vault));
        assert_eq!(
            scope(&f.vault, "project", None),
            json!({
                "kind": "needs-access",
                "sourcePath": f.code.to_string_lossy(),
                "bindingDigest": f.basis.binding_digest,
                "isUntilQuit": false,
            })
        );
        assert_eq!(
            evidence(&f.vault, &[], &f.basis.binding_digest)["why"],
            "source-not-granted"
        );
    }
    {
        let _scope = granted_vault::EnforcedScope::beside_newer_sources(&f.root, &[&f.vault]);
        let read = scope(&f.vault, "project", None);
        assert_eq!(read["kind"], "needs-access");
        assert_eq!(read["isUntilQuit"], true);
    }
    {
        let _scope = granted_vault::EnforcedScope::granting(std::slice::from_ref(&f.code));
        assert_eq!(
            scope(&f.vault, "project", None),
            json!({"refused":"vault-root-not-granted"})
        );
    }
    {
        let _scope =
            granted_vault::EnforcedScope::granting(&[confined_files::verbatim::canonicalize(
                &f.root,
            )
            .unwrap()]);
        for other in [&f.root, &f.vault, &f.code.join("src")] {
            assert_eq!(
                scope(&f.vault, "project", Some((other, &f.basis.binding_digest)))["why"],
                "source-selection-mismatch"
            );
        }
        let selected = f.code.join(".");
        let picked = |digest| scope(&f.vault, "project", Some((&selected, digest)));
        assert_eq!(picked(&f.basis.binding_digest)["kind"], "ready");
        assert_eq!(picked("old-binding")["why"], "binding-changed");
    }
    assert_eq!(
        fs::read(f.vault.join(".ontology-atlas/project-sources.json")).unwrap(),
        before
    );
}

#[test]
fn source_only_selection_recovers_preview_without_granting_code_writes() {
    let f = Fixture::new();
    let _scope = granted_vault::EnforcedScope::granting(std::slice::from_ref(&f.vault));
    granted_vault::grant_source_root(&f.code);
    let picked = (f.code.as_path(), f.basis.binding_digest.as_str());
    assert_eq!(scope(&f.vault, "project", Some(picked))["kind"], "ready");
    assert!(resolve_binding(&granted_vault::GrantedVault::at(&f.vault), "project").is_ok());
    assert_eq!(
        granted_vault::GrantedVault::named(f.code.to_str().unwrap()).unwrap_err(),
        "vault-root-not-granted"
    );
}
#[test]
fn preview_does_not_scan_and_a_changed_approval_is_refused_before_spawning() {
    let f = Fixture::new();
    fs::write(f.code.join("src/large.ts"), vec![b'x'; 512 * 1024 + 1]).unwrap();
    assert_eq!(scope(&f.vault, "project", None)["kind"], "ready");
    assert_eq!(
        evidence(&f.vault, &["node"], "other-binding")["why"],
        "binding-changed"
    );
}
#[test]
fn credential_names_are_excluded_from_hashing_and_passed_to_the_import_ignore_list() {
    let f = Fixture::new();
    fs::write(f.code.join("src/secrets.ts"), "private value").unwrap();
    let before = observe_source(&f.code).unwrap();
    fs::write(f.code.join("src/secrets.ts"), "changed private value").unwrap();
    let after = observe_source(&f.code).unwrap();
    assert_eq!(before.fingerprint, after.fingerprint);
    assert!(after.ignored_names.contains(&"secrets.ts".into()));
    assert!(!after.files.iter().any(|p| p.contains("secrets")));
}
#[test]
fn unavailable_import_scan_does_not_capture_or_publish_sensitive_authored_paths() {
    let f = Fixture::new();
    fs::create_dir(f.code.join("certs")).unwrap();
    fs::write(f.code.join("src/large.ts"), vec![b'x'; 512 * 1024 + 1]).unwrap();
    for path in [
        "certs/private.PEM",
        "src/privatekey.ts",
        "src/PRIVATEKEY.ts",
    ] {
        fs::write(f.code.join(path), "sensitive sentinel").unwrap();
    }
    let source = observe_source(&f.code).unwrap();
    assert!(source.limited);
    assert!(
        !source
            .entries
            .iter()
            .any(|entry| entry.text.as_deref() == Some("sensitive sentinel"))
    );
    for path in [
        "certs/private.PEM",
        "src/privatekey.ts",
        "src/PRIVATEKEY.ts",
    ] {
        let witness = source_witness(&granted_vault::GrantedSource::at(&f.code), &source, path);
        assert!(
            matches!(witness, GrayAreaWitness::Refused { .. }),
            "{path}: {witness:?}"
        );
    }
    let code = granted_vault::GrantedSource::at(&f.code);
    assert!(matches!(
        source_witness(&code, &source, "src/a.ts"),
        GrayAreaWitness::Read { .. }
    ));
}
#[test]
fn source_witnesses_refuse_ambiguous_paths_unsupported_types_and_binary_bytes() {
    tempfile::allow_names_windows_cannot_have();
    let f = Fixture::new();
    let paths = [
        "src/a#note.ts",
        "src/a:note.ts",
        "src/a\\note.ts",
        "src/a\n.ts",
        "src/data.json",
        "src/a.exe",
        "src/binary.ts",
        "src/invalid.ts",
    ];
    for path in paths {
        fs::write(f.code.join(path), b"ordinary text").unwrap();
    }
    fs::write(f.code.join("src/binary.ts"), b"sentinel\0binary").unwrap();
    fs::write(f.code.join("src/invalid.ts"), [0xff, 0xff]).unwrap();
    let source = observe_source(&f.code).unwrap();
    for path in paths
        .into_iter()
        .chain(["src//a.ts", "src/./a.ts", "src/../src/a.ts"])
    {
        let witness = source_witness(&granted_vault::GrantedSource::at(&f.code), &source, path);
        assert!(
            matches!(witness, GrayAreaWitness::Refused { .. }),
            "{path}: {witness:?}"
        );
    }
    assert!(
        source
            .entries
            .iter()
            .all(|e| e.text.as_ref().is_none_or(|t| !t.contains('\0')))
    );
}
#[cfg(unix)]
#[test]
fn symlinked_source_files_and_sidecars_do_not_grant_reads() {
    let f = Fixture::new();
    let outside = f.root.join("outside");
    fs::write(&outside, "private").unwrap();
    std::os::unix::fs::symlink(&outside, f.code.join("src/link.ts")).unwrap();
    assert!(!f.current());
    assert!(
        observe_source(&f.code)
            .unwrap()
            .entries
            .iter()
            .any(|e| e.path == "src/link.ts" && e.kind == "symlink" && e.text.is_none())
    );
    let sidecar = f.vault.join(".ontology-atlas/project-sources.json");
    fs::remove_file(&sidecar).unwrap();
    std::os::unix::fs::symlink(outside, sidecar).unwrap();
    assert!(resolve_binding(&granted_vault::GrantedVault::at(&f.vault), "project").is_err());
}
#[test]
fn a_census_of_a_split_tsconfig_layout_resolves_alias_imports_through_the_base_config() {
    let f = Fixture::new();
    for (name, text) in [
        (
            "tsconfig.json",
            r#"{"files":[],"references":[{"path":"./tsconfig.app.json"},{"path":"./tsconfig.base.json"}]}"#,
        ),
        (
            "tsconfig.app.json",
            r#"{"extends":"./tsconfig.base.json","include":["src"]}"#,
        ),
        (
            "tsconfig.base.json",
            r#"{"compilerOptions":{"paths":{"@/app-providers/*":["./src/app/*"],"@/shared/*":["./src/shared/*"]}}}"#,
        ),
        ("src/app/providers.tsx", "export const Providers = 1;\n"),
        ("src/shared/ui.ts", "export const ui = 1;\n"),
        (
            "src/views/home.tsx",
            "import { Providers } from '@/app-providers/providers';\nimport { ui } from '@/shared/ui';\n",
        ),
    ] {
        let path = f.code.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }
    let observed = observe_source(&f.code).unwrap();
    let census = json!({"contract":"confinedSourceSnapshot:v1","rootPath":f.code.to_string_lossy(),"truncated":observed.limited,"entries":observed.entries,"excluded":observed.excluded});
    let snapshot = confined_files::SourceSnapshot::from_json(&census.to_string()).unwrap();
    let run = snapshot.source_for(&f.code).unwrap();
    let scan = source_scan::scan_imports(&run, "code", &source_scan::ImportScanOptions::default());
    let targets: Vec<&str> = scan
        .edges
        .iter()
        .filter(|edge| edge.from == "src/views/home.tsx")
        .map(|edge| edge.to.as_str())
        .collect();
    assert_eq!(targets, ["src/app/providers.tsx", "src/shared/ui.ts"]);
    assert!(scan.unresolved.is_empty(), "{:?}", scan.unresolved);
    // No read the census could not answer: the run stands.
    run.finish().unwrap();
}

#[test]
fn a_repository_of_exactly_the_cap_scanned_whole_is_not_limited() {
    assert!(!imports_limited(MAX_FILES as u64, MAX_FILES));
    assert!(imports_limited(MAX_FILES as u64, MAX_FILES + 1));
    assert!(!imports_limited(10, 10));
}

const UID_PROJECT: &str = "11111111-1111-4111-8111-111111111111";
const UID_COUPON: &str = "22222222-2222-4222-8222-222222222222";

fn shop() -> Fixture {
    let f = Fixture::new();
    for (file, text) in [
        (
            "project.md",
            format!("---\nkind: project\nuid: {UID_PROJECT}\n---\n# Shop\n"),
        ),
        (
            "capabilities/coupon.md",
            format!("---\nkind: capability\nuid: {UID_COUPON}\n---\n# Coupon\n"),
        ),
    ] {
        let at = f.vault.join(file);
        fs::create_dir_all(at.parent().unwrap()).unwrap();
        fs::write(at, text).unwrap();
    }
    f
}

/// What the MCP program does first with the folder it is started on.
fn compiles(folder: &Path) -> bool {
    let folder = confined_files::verbatim::canonicalize(folder).unwrap();
    let root = ::confined_files::VaultRoot::open(&folder).unwrap();
    let loaded =
        vault_document::LoadedVault::load(&root, &vault_document::DocumentCache::new()).unwrap();
    ontology_graph::compile(loaded.documents()).is_ok()
}

#[test]
fn a_sound_folder_is_read_where_it_is() {
    let f = shop();
    let vault = granted_vault::GrantedVault::at(&f.vault);
    let checked = CheckedVault::of(&vault).unwrap();
    assert_eq!(checked.folder(), f.vault);
    assert!(checked.left_out().is_empty());
}

#[test]
fn a_document_without_its_uid_is_left_out_and_named_while_the_folder_keeps_it() {
    let f = shop();
    let broken = "---\nkind: capability\ntitle: [unclosed\n---\n# Broken\n";
    fs::write(f.vault.join("capabilities/broken.md"), broken).unwrap();
    fs::write(
        f.vault.join("capabilities/twin.md"),
        format!("---\nkind: capability\nuid: {UID_COUPON}\n---\n# Twin\n"),
    )
    .unwrap();
    assert!(!compiles(&f.vault));

    let vault = granted_vault::GrantedVault::at(&f.vault);
    let checked = CheckedVault::of(&vault).unwrap();
    assert_eq!(
        serde_json::to_value(checked.left_out()).unwrap(),
        json!([
            {"slug":"capabilities/broken","reason":"missing-uid"},
            {"slug":"capabilities/coupon","reason":"duplicate-uid"},
            {"slug":"capabilities/twin","reason":"duplicate-uid"},
        ])
    );
    let copy = checked.folder().to_path_buf();
    assert_ne!(copy, f.vault);
    assert!(compiles(&copy));
    assert_eq!(
        fs::read(copy.join("project.md")).unwrap(),
        fs::read(f.vault.join("project.md")).unwrap()
    );
    drop(checked);
    assert!(!copy.exists());
    assert_eq!(
        fs::read_to_string(f.vault.join("capabilities/broken.md")).unwrap(),
        broken
    );
}

#[test]
fn a_refusal_beside_a_left_out_document_names_it() {
    let f = shop();
    fs::write(
        f.vault.join("capabilities/broken.md"),
        "---\nkind: capability\n---\n# Broken\n",
    )
    .unwrap();
    // The bundled program is not beside a test's executable, so the reader itself is refused.
    let refusal = evidence(&f.vault, &[UID_COUPON], &f.basis.binding_digest);
    assert_eq!(refusal["why"], "reader-unavailable");
    assert_eq!(
        refusal["leftOut"],
        json!([{"slug":"capabilities/broken","reason":"missing-uid"}])
    );
}

/// The answer's own shape: a list beside a count of all of them. Read as another shape it was empty
/// for every folder, and called cut for every folder too.
#[test]
fn what_the_documents_call_unknown_is_read_as_the_program_sends_it() {
    let read = |slug: &str| json!({"slug":slug,"kind":"uncertainty","statement":"not read","paths":[],"ranges":[]});
    let growth =
        |total: usize| json!({"summary":{"nextReads":total},"nextReads":[read("a"), read("b")]});
    let scope = ["a".to_string()];
    let (rows, total, is_cut) = recorded_reads(&growth(2), &scope).unwrap();
    assert_eq!((rows, total, is_cut), (vec![read("a")], 2, false));
    assert!(recorded_reads(&growth(3), &scope).unwrap().2);
    let other = json!({"summary":{"nextReads":2},"nextReads":{"rows":[read("a")]}});
    assert_eq!(
        recorded_reads(&other, &scope).unwrap_err(),
        Stop::ReaderUnavailable
    );
}

/// A shop kept in Git whose person picked only `shop/atlas`: the note is a month older than the
/// code it cites.
struct PickedNotes {
    _folder: tempfile::TempDir,
    _scope: granted_vault::EnforcedScope,
    vault: PathBuf,
    shop: BoundSource,
    documents: Vec<ReadDocument>,
}

impl PickedNotes {
    fn new() -> Self {
        let folder = tempfile::tempdir().unwrap();
        let shop = confined_files::verbatim::canonicalize(folder.path())
            .unwrap()
            .join("shop");
        let vault = shop.join("atlas");
        fs::create_dir_all(&vault).unwrap();
        fs::create_dir_all(shop.join("src")).unwrap();
        fs::write(vault.join("pay.md"), "# Pay\n").unwrap();
        fs::write(shop.join("src/pay.ts"), "export const pay = 1;\n").unwrap();
        git(&shop, &["init", "-q"], "2026-01-01T00:00:00Z");
        git(&shop, &["add", "."], "2026-01-01T00:00:00Z");
        git(&shop, &["commit", "-qm", "first"], "2026-01-01T00:00:00Z");
        fs::write(shop.join("src/pay.ts"), "export const pay = 2;\n").unwrap();
        git(&shop, &["commit", "-qam", "second"], "2026-02-01T00:00:00Z");
        let scope = granted_vault::EnforcedScope::granting(std::slice::from_ref(&vault));
        granted_vault::grant_source_root(&shop);
        let document = json!({"slug":"pay","body":"# Pay\n","frontmatter":{"path":"src/pay.ts"}});
        Self {
            _scope: scope,
            _folder: folder,
            vault,
            shop: BoundSource::at(&shop),
            documents: vec![ReadDocument::of(&document, None).unwrap()],
        }
    }

    fn drift(&self) -> changed_code::Drift {
        self.drift_within(&minutes(1))
    }

    fn drift_within(&self, budget: &Budget) -> changed_code::Drift {
        read_drift(
            &self.vault.to_string_lossy(),
            &self.shop,
            &self.documents,
            budget,
        )
    }
}

fn git(folder: &Path, args: &[&str], at: &str) {
    let ran = std::process::Command::new("git")
        .args(["-c", "user.name=Shop", "-c", "user.email=shop@example.com"])
        .args(args)
        .current_dir(folder)
        .env("GIT_AUTHOR_DATE", at)
        .env("GIT_COMMITTER_DATE", at)
        .status()
        .unwrap();
    assert!(ran.success(), "git {args:?}");
}

#[test]
fn code_newer_than_its_note_is_found_for_a_person_who_picked_only_the_notes() {
    let picked = PickedNotes::new();
    let drift = picked.drift();
    assert_eq!(drift.dates, evidence::DatesRead::Compared);
    assert_eq!(drift.rows.len(), 1, "{:?}", drift.rows);
    assert_eq!(drift.rows[0].slug, "pay");
    assert_eq!(drift.rows[0].path, "src/pay.ts");
}

#[test]
fn dates_that_cannot_be_read_are_said_to_be_unread() {
    let mut picked = PickedNotes::new();
    let not_granted = tempfile::tempdir().unwrap();
    let shop = std::mem::replace(&mut picked.shop, BoundSource::at(not_granted.path()));
    assert_eq!(picked.drift().dates, evidence::DatesRead::Unread);

    fs::write(Path::new(&shop.path_text()).join(".git/config"), "[core\n").unwrap();
    assert_eq!(picked.drift().dates, evidence::DatesRead::Unread);
    let refused = document_recheck::code_dates(&shop, &[], &minutes(1));
    assert!(refused.is_err_and(|why| why.starts_with("git-repo-missing: fatal: ")));
}

#[test]
fn dates_later_than_their_share_are_unread_and_a_late_reader_is_not_started() {
    let spent = Budget::of(Duration::ZERO);
    let late = PickedNotes::new().drift_within(&spent);
    assert_eq!(late.dates, evidence::DatesRead::Unread);
    let nothing = scope::SourceObservation::empty();
    let started = EvidenceReader::start(Path::new("/"), &nothing, &spent);
    assert_eq!(started.err(), Some(Stop::ReaderTimeout));
}

#[test]
fn a_folder_without_git_is_said_to_have_no_history() {
    let picked = PickedNotes::new();
    fs::remove_dir_all(Path::new(&picked.shop.path_text()).join(".git")).unwrap();
    let drift = picked.drift();
    assert_eq!(drift.dates, evidence::DatesRead::DocumentsWithoutHistory);
    assert!(drift.rows.is_empty());
}
