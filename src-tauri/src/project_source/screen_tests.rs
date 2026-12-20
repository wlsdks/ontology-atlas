//! The commands behind the screens, over real folders.

use std::fs;
use std::path::Path;

use serde_json::json;
use tempfile::TempDir;

use super::*;
use crate::vault::grants::EnforcedScope;

struct Folders {
    _temp: TempDir,
    vault: String,
    code: String,
}

/// A vault of one project that declares `src/pay.ts`, beside a code folder that holds it.
fn folders() -> Folders {
    let temp = tempfile::tempdir().unwrap();
    let (vault, code) = (temp.path().join("vault"), temp.path().join("code"));
    fs::create_dir_all(&vault).unwrap();
    fs::create_dir_all(code.join("src")).unwrap();
    fs::write(
        vault.join("shop.md"),
        "---\nkind: project\ntitle: Shop\npath: src/pay.ts\n---\n",
    )
    .unwrap();
    fs::write(code.join("src/pay.ts"), "export {};\n").unwrap();
    let text = |path: &Path| {
        crate::verbatim::canonicalize(path)
            .unwrap()
            .to_string_lossy()
            .into_owned()
    };
    Folders {
        vault: text(&vault),
        code: text(&code),
        _temp: temp,
    }
}

fn scope() -> ProjectSourceScope {
    serde_json::from_value(json!({"documents": [{"slug": "shop", "nodes": 1}], "loose": []}))
        .unwrap()
}

fn read(folders: &Folders) -> serde_json::Value {
    json!(read_project_source(
        folders.vault.clone(),
        "shop".into(),
        scope()
    ))
}

#[test]
fn a_connected_folder_is_measured_stored_and_read_back_until_its_code_changes() {
    let folders = folders();
    let _scope = EnforcedScope::granting(&[(&folders.vault).into(), (&folders.code).into()]);
    assert_eq!(read(&folders)["view"]["nextAction"]["id"], "connect_source");

    let measured = measure_project_source(
        folders.vault.clone(),
        "shop".into(),
        scope(),
        Some(folders.code.clone()),
    );
    assert_eq!(
        json!(measured)["reading"]["view"]["status"],
        "verified_current"
    );
    assert_eq!(read(&folders)["view"]["currentness"], "current");
    let bindings = read_project_source_bindings(folders.vault.clone());
    // The binding keeps the app's spelling: on Windows, without the `\\?\` prefix `fs::canonicalize` adds.
    let stored = confined_files::real_path(Path::new(&folders.code)).unwrap();
    assert_eq!(bindings.bindings[0].root_path, stored.to_string_lossy());

    fs::write(Path::new(&folders.code).join("src/new.ts"), "export {};\n").unwrap();
    assert_eq!(read(&folders)["view"]["topGap"]["id"], "source_changed");
    let again = measure_project_source(folders.vault.clone(), "shop".into(), scope(), None);
    assert_eq!(json!(again)["reading"]["view"]["currentness"], "current");
}

#[test]
fn a_folder_the_person_never_granted_is_not_measured_and_nothing_is_written() {
    let folders = folders();
    let _scope = EnforcedScope::granting(&[(&folders.vault).into()]);
    let refused = measure_project_source(
        folders.vault.clone(),
        "shop".into(),
        scope(),
        Some(folders.code.clone()),
    );
    assert_eq!(
        json!(refused),
        json!({"kind": "failed", "failure": "measurement_failed"})
    );
    assert!(!Path::new(&folders.vault).join(".ontology-atlas").exists());
    assert!(
        propose_project_source(folders.vault.clone(), "shop".into(), scope()).is_none(),
        "a vault outside a repository has no code to propose"
    );
    assert_eq!(
        json!(read_project_source(
            folders.code.clone(),
            "shop".into(),
            scope()
        ))["readStatus"],
        "unavailable",
        "a folder that was never granted is not opened as a vault"
    );
}
