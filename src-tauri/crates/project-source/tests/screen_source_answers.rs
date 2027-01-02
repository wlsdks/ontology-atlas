//! The screens' answers against what the app's TypeScript said for the same folders, files and
//! probes, recorded before it was deleted (`tests/fixtures/screen-source-*.json`).
//!
//! `SCREEN_SOURCE_CORPUS=<file>` names a larger recording of the same shape to compare as well.
#![expect(
    clippy::disallowed_methods,
    reason = "a test writes its folders and reads its fixtures with the standard library"
)]
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "a test file: a bad case should fail the test loudly"
)]

use std::cell::Cell;
use std::collections::BTreeMap;
use std::path::Path;

use confined_files::VaultRoot;
use project_source::{
    DeclaredGraph, MintInput, ProjectSourceMeasurement, ProjectSourceScope,
    SOURCE_STATE_RELATIVE_PATH, SourceFolderStanding, SourceKind, SourceProbe, declared_source,
    measure_project_source, mint_source_receipt, propose_project_source, read_project_source,
    read_project_source_bindings,
};
use serde::Deserialize;
use serde_json::{Value, json};

type Notes = BTreeMap<String, String>;

fn readable(_: &Path) -> SourceFolderStanding {
    SourceFolderStanding::Readable
}

fn fixture<T: for<'de> Deserialize<'de>>(name: &str) -> T {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures")
        .join(name);
    read_json(&path)
}

fn read_json<T: for<'de> Deserialize<'de>>(path: &Path) -> T {
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

struct Vault {
    folder: tempfile::TempDir,
    root: VaultRoot,
}

impl Vault {
    fn holding(notes: &Notes) -> Self {
        let folder = tempfile::tempdir().unwrap();
        for (path, text) in notes {
            let file = folder.path().join(path);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(file, text).unwrap();
        }
        let root = VaultRoot::open(folder.path()).unwrap();
        Self { folder, root }
    }

    fn write_state(&self, text: Option<&str>) {
        let file = self.folder.path().join(SOURCE_STATE_RELATIVE_PATH);
        let _ = std::fs::remove_file(&file);
        if let Some(text) = text {
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(file, text).unwrap();
        }
    }

    fn state(&self) -> Option<String> {
        std::fs::read_to_string(self.folder.path().join(SOURCE_STATE_RELATIVE_PATH)).ok()
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProjectCase {
    project_slug: String,
    scope: ProjectSourceScope,
    graph_hash: String,
    claims: Value,
}

#[derive(Deserialize)]
struct VaultCase {
    name: String,
    notes: Notes,
    projects: Vec<ProjectCase>,
}

fn check_declared(cases: &[VaultCase]) {
    for case in cases {
        let vault = Vault::holding(&case.notes);
        for project in &case.projects {
            let declared = declared_source(&vault.root, &project.project_slug, &project.scope);
            let at = format!("{} {}", case.name, project.project_slug);
            let hash = DeclaredGraph::Hashed(project.graph_hash.clone());
            assert_eq!(declared.graph, hash, "{at}");
            assert_eq!(json!(declared.claims), project.claims, "{at}");
        }
    }
}

#[test]
fn a_project_declares_the_hash_and_the_claims_the_screens_computed() {
    let cases: Vec<VaultCase> = fixture("screen-source-vaults.json");
    assert!(cases.iter().map(|case| case.projects.len()).sum::<usize>() >= 6);
    check_declared(&cases);
    if let Some(corpus) = std::env::var_os("SCREEN_SOURCE_CORPUS") {
        check_declared(&read_json::<Vec<VaultCase>>(Path::new(&corpus)));
    }
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Inspection {
    root_path: String,
    source_id: String,
    kind: String,
    revision: String,
    fingerprint: String,
    dirty: Option<bool>,
    truncated: bool,
    files: Vec<String>,
}

impl Inspection {
    fn probe(&self) -> SourceProbe {
        SourceProbe {
            root_path: self.root_path.clone(),
            source_id: self.source_id.clone(),
            kind: SourceKind::from_word(&self.kind).unwrap(),
            revision: self.revision.clone(),
            fingerprint: self.fingerprint.clone(),
            dirty: self.dirty,
            truncated: self.truncated,
            files: self.files.clone(),
            vault_excluded: None,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Answer {
    sidecar: String,
    probe: String,
    asked: bool,
    read_status: String,
    view: Value,
    repair: Value,
    repair_unavailable: bool,
    handoff: String,
}

#[derive(Deserialize)]
struct Proposal {
    name: String,
    claims: bool,
    inspection: Option<Inspection>,
    answer: Value,
}

#[derive(Deserialize)]
struct Measured {
    sidecar: String,
    before: Option<String>,
    probe: String,
    status: String,
    written: Option<String>,
    view: Value,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct States {
    notes: Notes,
    project_slug: String,
    graph_hash: String,
    measured_at: String,
    files: BTreeMap<String, Option<String>>,
    probes: BTreeMap<String, Option<Inspection>>,
    answers: Vec<Answer>,
    proposals: Vec<Proposal>,
    measured: Vec<Measured>,
    receipts: Vec<Value>,
}

fn states() -> (States, Vault, ProjectSourceScope) {
    let states: States = fixture("screen-source-states.json");
    let vaults: Vec<VaultCase> = fixture("screen-source-vaults.json");
    let scope = vaults
        .into_iter()
        .find(|case| case.name == "edge")
        .and_then(|case| {
            case.projects
                .into_iter()
                .find(|project| project.project_slug == states.project_slug)
        })
        .unwrap()
        .scope;
    let vault = Vault::holding(&states.notes);
    (states, vault, scope)
}

/// A recorded view as the screens now receive it: the receipt gives its source kind alone.
fn recorded_view(view: &Value, receipts: &[Value], handoff: &str) -> Value {
    let mut view = view.clone();
    let receipt = view.as_object_mut().unwrap().remove("receipt").unwrap();
    let place = receipt.as_u64().map(|at| usize::try_from(at).unwrap());
    view["sourceKind"] = place.map_or(Value::Null, |at| receipts[at]["sourceKind"].clone());
    view["handoff"] = json!(handoff);
    view
}

/// Fields the receipt's contract does not name; the screens never read one.
fn known_fields(receipt: &Value) -> Value {
    let mut receipt = receipt.clone();
    receipt.as_object_mut().unwrap().remove("secret");
    receipt
}

#[test]
fn every_stored_file_reads_as_the_screens_read_it_and_walks_the_folder_only_when_it_decides() {
    let (states, vault, scope) = states();
    assert!(states.answers.len() > 80, "the recording holds every case");
    for answer in &states.answers {
        let at = format!("{} with {}", answer.sidecar, answer.probe);
        vault.write_state(states.files[&answer.sidecar].as_deref());
        let asked = Cell::new(0);
        let reading = read_project_source(
            &vault.root,
            &states.project_slug,
            &scope,
            readable,
            |folder| {
                asked.set(asked.get() + 1);
                assert_eq!(folder, Path::new("/work/shop"), "{at}");
                states.probes[&answer.probe].as_ref().map(Inspection::probe)
            },
        );
        assert_eq!(asked.get(), i32::from(answer.asked), "{at}");
        let answered = json!(reading);
        assert_eq!(answered["readStatus"], json!(answer.read_status), "{at}");
        assert_eq!(
            answered["view"],
            recorded_view(&answer.view, &states.receipts, &answer.handoff),
            "{at}"
        );
        assert_eq!(answered["repair"], answer.repair, "{at}");
        assert_eq!(
            reading.repair_unavailable, answer.repair_unavailable,
            "{at}"
        );
        let recorded = answer.view["receipt"]
            .as_u64()
            .map(|place| known_fields(&states.receipts[usize::try_from(place).unwrap()]));
        assert_eq!(
            reading.receipt.map(|receipt| json!(receipt)),
            recorded,
            "{at}"
        );
    }
}

#[test]
fn the_repository_around_the_vault_is_proposed_with_the_confidence_the_screens_gave_it() {
    let (states, vault, scope) = states();
    for case in &states.proposals {
        let mut declared = declared_source(&vault.root, &states.project_slug, &scope);
        if !case.claims {
            declared.claims.clear();
        }
        let proposed = case.inspection.as_ref().and_then(|inspection| {
            propose_project_source(&declared, &states.project_slug, &inspection.probe())
        });
        let mut recorded = case.answer.clone();
        if let Some(answer) = recorded.as_object_mut() {
            // The one marker the app could ever propose, so the answer no longer names it.
            assert_eq!(
                answer.remove("marker"),
                Some(json!("enclosing_git_repository"))
            );
        }
        assert_eq!(
            json!(proposed),
            recorded,
            "{} claims {}",
            case.name,
            case.claims
        );
    }
}

#[test]
fn a_press_writes_the_bytes_the_screens_wrote_and_nothing_into_a_damaged_file() {
    let (states, vault, scope) = states();
    for case in &states.measured {
        let at = format!("{} with {}", case.sidecar, case.probe);
        vault.write_state(case.before.as_deref());
        let inspection = match case.probe.as_str() {
            "good" => states.probes["same-complete"].clone(),
            "truncated" => states.probes["same"].clone().map(|partial| Inspection {
                truncated: true,
                ..partial
            }),
            _ => states.probes["same"].clone(),
        }
        .unwrap();
        let chosen = Path::new("/work/shop");
        let measured = measure_project_source(
            &vault.root,
            &states.project_slug,
            &scope,
            Some(chosen),
            &states.measured_at,
            readable,
            |_| Some(inspection.probe()),
        );
        match measured {
            ProjectSourceMeasurement::Measured { reading } => {
                assert_eq!(case.status, "replaced", "{at}");
                let receipt = case.view["receipt"].as_u64().unwrap();
                let receipt = &states.receipts[usize::try_from(receipt).unwrap()];
                assert_eq!(&json!(reading.receipt), receipt, "{at}");
                assert_eq!(vault.state(), case.written, "{at}");
            }
            ProjectSourceMeasurement::Failed { failure, .. } => {
                assert_eq!(format!("blocked_{}", "malformed"), case.status, "{at}");
                assert_eq!(json!(failure), json!("sidecar_malformed"), "{at}");
                assert_eq!(vault.state(), case.before, "{at}");
            }
        }
    }
}

#[test]
fn measuring_again_walks_the_one_bound_folder_and_an_unread_folder_writes_nothing() {
    let (states, vault, scope) = states();
    let measure = |probe: Option<SourceProbe>| {
        measure_project_source(
            &vault.root,
            &states.project_slug,
            &scope,
            None,
            &states.measured_at,
            readable,
            |folder| {
                assert_eq!(folder, Path::new("/work/shop"));
                probe
            },
        )
    };
    let failed = json!({"kind": "failed", "failure": "measurement_failed"});
    vault.write_state(states.files["two-bindings"].as_deref());
    assert_eq!(json!(measure(None)), failed);
    vault.write_state(states.files["no-receipt"].as_deref());
    let unwalked = json!(measure(None));
    assert_eq!(unwalked["failure"], failed["failure"]);
    assert_eq!(
        unwalked["reading"]["view"]["topGap"]["id"],
        "source_unreadable"
    );
    assert_eq!(vault.state(), states.files["no-receipt"]);
    let probe = states.probes["same-complete"].as_ref().unwrap().probe();
    let declared = declared_source(&vault.root, &states.project_slug, &scope);
    let minted = mint_source_receipt(&MintInput {
        project_slug: &states.project_slug,
        graph_hash: &states.graph_hash,
        probe: &probe,
        claims: &declared.claims,
        measured_at: &states.measured_at,
    });
    let ProjectSourceMeasurement::Measured { reading } = measure(Some(probe)) else {
        panic!("the bound folder was measured");
    };
    assert_eq!(reading.receipt, Some(minted));
    vault.write_state(Some(""));
    let probe = states.probes["same"].as_ref().unwrap().probe();
    let into_an_empty_file = measure_project_source(
        &vault.root,
        &states.project_slug,
        &scope,
        Some(Path::new("/work/shop")),
        &states.measured_at,
        readable,
        |_| Some(probe),
    );
    assert!(matches!(
        into_an_empty_file,
        ProjectSourceMeasurement::Measured { .. }
    ));
}

#[test]
fn a_path_is_repaired_only_where_one_concept_on_the_map_opens_its_note() {
    let (states, vault, scope) = states();
    vault.write_state(states.files["missing-path"].as_deref());
    for (concepts, repairs) in [(1, true), (0, false), (2, false)] {
        let mut scope = scope.clone();
        for document in &mut scope.documents {
            if document.slug == "elements/card" {
                document.nodes = concepts;
            }
        }
        let reading =
            read_project_source(&vault.root, &states.project_slug, &scope, readable, |_| {
                None
            });
        assert_eq!(reading.repair.is_some(), repairs, "{concepts}");
        assert_eq!(reading.repair_unavailable, !repairs, "{concepts}");
    }
}

#[test]
fn a_recorded_folder_that_is_gone_or_unread_asks_for_a_folder_whatever_its_receipt_says() {
    use SourceFolderStanding::{Gone, Readable, Unreadable};
    let (states, vault, scope) = states();
    for file in ["no-receipt", "missing-path", "two-bindings"] {
        let stored = states.files[file].as_deref();
        vault.write_state(stored);
        let read = |standing| {
            json!(read_project_source(
                &vault.root,
                &states.project_slug,
                &scope,
                |folder| {
                    assert_eq!(folder, Path::new("/work/shop"));
                    standing
                },
                |_| None,
            ))
        };
        if file == "two-bindings" {
            assert_eq!(read(Gone), read(Readable), "which folder is meant is open");
            continue;
        }
        for (standing, gap, cardinality) in [
            (Gone, "source_gone", 0),
            (Unreadable, "source_unreadable", 1),
        ] {
            let answered = read(standing);
            assert_eq!(answered["view"]["topGap"], json!({"id": gap}), "{file}");
            assert_eq!(
                answered["view"]["nextAction"],
                json!({"id": "connect_source"}),
                "{file}"
            );
            assert_eq!(answered["view"]["bindingCardinality"], cardinality);
            assert_eq!(answered["view"]["currentness"], "unavailable");
            assert_eq!(answered["unreadFolder"], "/work/shop");
            assert!(!answered["view"].to_string().contains("/work/shop"));
        }
        assert_eq!(read(Readable)["unreadFolder"], Value::Null);
        assert_eq!(vault.state().as_deref(), stored, "a read keeps the record");
    }
}

#[test]
fn a_gone_folder_is_listed_apart_and_is_only_replaced_by_the_folder_a_press_connects() {
    let (states, vault, scope) = states();
    let stored = states.files["no-receipt"].as_deref();
    vault.write_state(stored);
    let gone = json!(read_project_source_bindings(
        vault.root.path(),
        |_| true,
        |_| true
    ));
    assert_eq!(gone["status"], "ok");
    assert_eq!(gone["bindings"], json!([]));
    assert_eq!(
        gone["gone"],
        json!([{"projectSlug": states.project_slug, "rootPath": "/work/shop"}])
    );
    let press = |chosen: Option<&Path>, probe: Option<SourceProbe>| {
        measure_project_source(
            &vault.root,
            &states.project_slug,
            &scope,
            chosen,
            &states.measured_at,
            |_| SourceFolderStanding::Gone,
            |_| probe,
        )
    };
    let again = json!(press(None, None));
    assert_eq!(again["reading"]["view"]["topGap"]["id"], "source_gone");
    let elsewhere = Path::new("/work/renamed");
    let refused = json!(press(Some(elsewhere), None));
    assert_eq!(
        refused["reading"],
        Value::Null,
        "the screen keeps its answer"
    );
    assert_eq!(vault.state().as_deref(), stored);
    let there = json!(read_project_source_bindings(
        vault.root.path(),
        |_| true,
        |_| false
    ));
    assert_eq!(there["bindings"][0]["rootPath"], "/work/shop");
    assert_eq!(there["gone"], json!([]));

    let renamed = SourceProbe {
        root_path: elsewhere.to_string_lossy().into_owned(),
        source_id: project_source::source_digest(&[b"folder", b"/work/renamed"]),
        ..states.probes["same-complete"].as_ref().unwrap().probe()
    };
    let ProjectSourceMeasurement::Measured { reading } = press(Some(elsewhere), Some(renamed))
    else {
        panic!("the chosen folder was measured");
    };
    assert_eq!(reading.unread_folder, None);
    assert!(!vault.state().unwrap().contains("/work/shop"));
}

#[cfg(unix)]
#[test]
fn a_note_that_cannot_be_read_leaves_what_the_receipt_says_open_and_stores_none() {
    let (states, vault, scope) = states();
    let probe = || states.probes["same-complete"].as_ref().unwrap().probe();
    let read = || {
        json!(read_project_source(
            &vault.root,
            &states.project_slug,
            &scope,
            readable,
            |_| Some(probe()),
        ))
    };
    let note = vault.folder.path().join("elements/card.md");
    std::fs::remove_file(&note).unwrap();
    // A link to itself is there and unreadable even for root, which no permission stops.
    std::os::unix::fs::symlink(&note, &note).unwrap();

    vault.write_state(states.files["verified"].as_deref());
    let verified = read();
    assert_eq!(verified["view"]["currentness"], "unavailable");
    assert_eq!(verified["view"]["status"], "verified_current");
    assert_eq!(verified["view"]["topGap"], Value::Null);

    vault.write_state(states.files["missing-path"].as_deref());
    let missing_path = read();
    assert_eq!(missing_path["view"]["currentness"], "unavailable");
    assert_eq!(missing_path["repair"]["nodeSlug"], "elements/card");
    assert_eq!(missing_path["repairUnavailable"], false);

    for (file, chosen) in [
        ("no-file", Some(Path::new("/work/shop"))),
        ("verified", None),
    ] {
        let stored = states.files[file].as_deref();
        vault.write_state(stored);
        let measured = measure_project_source(
            &vault.root,
            &states.project_slug,
            &scope,
            chosen,
            &states.measured_at,
            readable,
            |_| Some(probe()),
        );
        assert_eq!(
            json!(measured),
            json!({"kind": "failed", "failure": "measurement_failed"}),
            "{file}"
        );
        assert_eq!(vault.state().as_deref(), stored, "{file}");
    }
    let declared = declared_source(&vault.root, &states.project_slug, &scope);
    let proposed = propose_project_source(&declared, &states.project_slug, &probe());
    assert_eq!(proposed, None, "how many paths it holds is not known");

    std::fs::remove_file(&note).unwrap();
    vault.write_state(states.files["verified"].as_deref());
    assert_eq!(read()["view"]["topGap"]["id"], "ontology_changed");
}

#[test]
fn a_connected_folder_says_whether_the_open_folders_repository_holds_it() {
    let (states, vault, _) = states();
    let own = vault.root.path();
    let elsewhere = tempfile::tempdir().unwrap();
    for top in [own, elsewhere.path()] {
        for made in ["objects", "refs"] {
            std::fs::create_dir_all(top.join(".git").join(made)).unwrap();
        }
        std::fs::write(top.join(".git/HEAD"), "ref: refs/heads/main\n").unwrap();
    }
    std::fs::create_dir(own.join("code")).unwrap();
    let stored = states.files["no-receipt"].as_deref().unwrap();
    for (folder, is_same) in [
        (own.join("code"), true),
        (elsewhere.path().to_path_buf(), false),
        (own.join("not-there"), false),
    ] {
        let named = json!(folder.to_string_lossy()).to_string();
        vault.write_state(Some(&stored.replace("\"/work/shop\"", &named)));
        let read = json!(read_project_source_bindings(own, |_| true, |_| false));
        assert_eq!(
            read["bindings"][0]["isOfOpenRepository"], is_same,
            "{named}"
        );
        let read = json!(read_project_source_bindings(own, |_| false, |_| false));
        assert_eq!(
            read["bindings"][0]["isOfOpenRepository"], false,
            "{named} was not asked after"
        );
    }
}
