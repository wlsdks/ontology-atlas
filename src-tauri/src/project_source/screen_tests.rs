//! The commands behind the screens, over real folders.

use std::fs;
use std::path::Path;

use serde_json::json;
use tempfile::TempDir;

use super::*;
use crate::vault::EnforcedScope;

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
    let again = measure_project_source(folders.vault, "shop".into(), scope(), None);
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
        json!(read_project_source(folders.code, "shop".into(), scope()))["readStatus"],
        "unavailable",
        "a folder that was never granted is not opened as a vault"
    );
}

const RECORD: &str = ".ontology-atlas/project-sources.json";

fn connect(vault: &str, folder: &str) -> serde_json::Value {
    json!(measure_project_source(
        vault.into(),
        "shop".into(),
        scope(),
        Some(folder.into())
    ))
}

fn record(vault: &str) -> String {
    fs::read_to_string(Path::new(vault).join(RECORD)).unwrap()
}

#[test]
fn a_recorded_folder_that_left_the_disk_reads_as_not_connected_until_it_is_back() {
    let folders = folders();
    let _scope = EnforcedScope::granting(&[(&folders.vault).into(), (&folders.code).into()]);
    assert_eq!(connect(&folders.vault, &folders.code)["kind"], "measured");
    let (connected, stored) = (read(&folders), record(&folders.vault));
    let recorded =
        json!(read_project_source_bindings(folders.vault.clone()))["bindings"][0]["rootPath"]
            .clone();

    let away = Path::new(&folders.code).with_file_name("moved");
    fs::rename(&folders.code, &away).unwrap();
    let gone = read(&folders);
    assert_eq!(gone["view"]["nextAction"]["id"], "connect_source");
    assert_eq!(gone["view"]["topGap"]["id"], "source_gone");
    assert_eq!(gone["view"]["bindingCardinality"], 0);
    assert_eq!(gone["unreadFolder"], recorded);
    assert!(
        !gone["view"].to_string().contains(&folders.code),
        "the view goes into a handoff, so it never holds the private folder"
    );
    let bindings = json!(read_project_source_bindings(folders.vault.clone()));
    assert_eq!(bindings["bindings"], json!([]));
    assert_eq!(
        bindings["gone"],
        json!([{"projectSlug": "shop", "rootPath": recorded}])
    );
    let pressed = measure_project_source(folders.vault.clone(), "shop".into(), scope(), None);
    assert_eq!(json!(pressed)["reading"], gone);
    assert_eq!(
        record(&folders.vault),
        stored,
        "the record is left as it was"
    );

    fs::rename(&away, &folders.code).unwrap();
    assert_eq!(read(&folders), connected);
}

#[test]
fn a_recorded_folder_not_granted_here_is_named_with_a_way_to_choose_one() {
    let folders = folders();
    {
        let _scope = EnforcedScope::granting(&[(&folders.vault).into(), (&folders.code).into()]);
        connect(&folders.vault, &folders.code);
    }
    let _scope = EnforcedScope::granting(&[(&folders.vault).into()]);
    let stored = record(&folders.vault);
    let unread = read(&folders);
    assert_eq!(unread["view"]["nextAction"]["id"], "connect_source");
    assert_eq!(unread["view"]["topGap"]["id"], "source_unreadable");
    assert_eq!(unread["view"]["bindingCardinality"], 1);
    let bindings = json!(read_project_source_bindings(folders.vault.clone()));
    assert_eq!(unread["unreadFolder"], bindings["bindings"][0]["rootPath"]);
    assert_eq!(bindings["gone"], json!([]));
    let pressed = measure_project_source(folders.vault.clone(), "shop".into(), scope(), None);
    assert_eq!(json!(pressed)["reading"], unread);
    assert_eq!(record(&folders.vault), stored);

    crate::vault::grant_source_root(Path::new(&folders.code));
    assert_eq!(read(&folders)["view"]["currentness"], "current");
}

#[test]
fn a_recorded_path_that_names_no_place_on_this_computer_is_not_looked_at() {
    let folders = folders();
    let _scope = EnforcedScope::granting(&[(&folders.vault).into(), (&folders.code).into()]);
    connect(&folders.vault, &folders.code);
    let recorded = record(&folders.vault);
    let bindings = json!(read_project_source_bindings(folders.vault.clone()));
    let spelled = bindings["bindings"][0]["rootPath"].to_string();
    for planted in [r"\\host\share\code", "code"] {
        let text = recorded.replace(&spelled, &json!(planted).to_string());
        assert_ne!(text, recorded);
        fs::write(Path::new(&folders.vault).join(RECORD), text).unwrap();
        let bindings = json!(read_project_source_bindings(folders.vault.clone()));
        assert_eq!(bindings["gone"], json!([]), "{planted} was asked about");
        assert_eq!(
            read(&folders)["view"]["topGap"]["id"],
            "source_unreadable",
            "{planted}"
        );
    }
}

/// The whole fault: a project that holds its own map in `atlas/`, connected, then renamed.
#[cfg(unix)]
#[test]
fn a_renamed_project_is_offered_where_it_is_now_and_one_press_moves_every_screen_there() {
    let temp = tempfile::tempdir().unwrap();
    let base = crate::verbatim::canonicalize(temp.path()).unwrap();
    let project = base.join("todo-shop");
    fs::create_dir_all(project.join("atlas")).unwrap();
    fs::create_dir_all(project.join("src")).unwrap();
    fs::write(project.join("src/pay.ts"), "export {};\n").unwrap();
    fs::write(
        project.join("atlas/shop.md"),
        "---\nkind: project\ntitle: Shop\npath: src/pay.ts\n---\n",
    )
    .unwrap();
    for args in [
        &["init", "-q", "-b", "main"][..],
        &["add", "src"],
        &[
            "-c",
            "user.name=probe",
            "-c",
            "user.email=probe@example.invalid",
            "-c",
            "commit.gpgsign=false",
            "commit",
            "-qm",
            "first",
        ],
    ] {
        let git = std::process::Command::new("git")
            .args(args)
            .current_dir(&project)
            .status();
        assert!(git.unwrap().success(), "git {args:?}");
    }
    let text = |path: &Path| path.to_string_lossy().into_owned();
    {
        let _scope = EnforcedScope::granting(&[project.join("atlas")]);
        crate::vault::grant_source_root(&project);
        connect(&text(&project.join("atlas")), &text(&project));
    }

    let renamed = base.join("shop");
    fs::rename(&project, &renamed).unwrap();
    let vault = text(&renamed.join("atlas"));
    let _scope = EnforcedScope::granting(&[renamed.join("atlas")]);
    crate::vault::grant_source_root(&renamed);
    let harness = || crate::harness_source::authorized_source_root(&vault, "shop");
    // Where the merged view reads its commits, by `git`'s own tests.
    let merged = || {
        let bound = crate::vault::resolve_binding(
            &crate::vault::GrantedVault::at(Path::new(&vault)),
            "shop",
        );
        bound
            .and_then(|bound| bound.granted())
            .map(crate::vault::GrantedSource::into_path)
    };
    let running = || json!(read_project_source_bindings(vault.clone()));
    let map = json!(read_project_source(vault.clone(), "shop".into(), scope()));
    assert_eq!(map["view"]["nextAction"]["id"], "connect_source");
    assert_eq!(map["unreadFolder"], text(&project));
    assert_eq!(harness(), Err("harness-source-missing".into()));
    assert_eq!(merged(), Err("source_unavailable".into()));
    assert_eq!(running()["bindings"], json!([]));

    let offered = propose_project_source(vault.clone(), "shop".into(), scope()).unwrap();
    assert_eq!(offered.root_path, text(&renamed));
    let pressed = connect(&vault, &offered.root_path);
    assert_eq!(pressed["reading"]["view"]["currentness"], "current");
    assert_eq!(harness(), Ok(renamed.clone()));
    assert_eq!(merged(), Ok(renamed.clone()));
    assert_eq!(running()["bindings"][0]["rootPath"], text(&renamed));
    assert!(!record(&vault).contains(&text(&project)));
}
