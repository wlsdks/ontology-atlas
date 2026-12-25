//! A repository's files of a newer Atlas: kept with everything beside them, said on the screen, and
//! gone only when the person asks for it.

use super::*;
use crate::harness_improve::runtime::store::STATE;
use serde_json::json;
use std::collections::BTreeMap;

const NEWER_LEDGER: (&str, &[u8]) = (
    "ledger.json",
    include_bytes!("../../../../../../tests/fixtures/format-plus-one/harness-improve/ledger.json"),
);
const NEWER_DISMISSED: (&str, &[u8]) = (
    "dismissed.json",
    include_bytes!(
        "../../../../../../tests/fixtures/format-plus-one/harness-improve/dismissed.json"
    ),
);
const NEWER_FINDINGS: (&str, &[u8]) = (
    "findings.json",
    include_bytes!(
        "../../../../../../tests/fixtures/format-plus-one/harness-improve/findings.json"
    ),
);
const NEWER_STATE: (&str, &[u8]) = (
    "state.json",
    include_bytes!("../../../../../../tests/fixtures/format-plus-one/harness-improve/state.json"),
);
const NEWER_SETTINGS: &[u8] = include_bytes!(
    "../../../../../../tests/fixtures/format-plus-one/harness-improve/settings.json"
);
const NEWER_FILES: [(&str, &[u8]); 4] =
    [NEWER_LEDGER, NEWER_DISMISSED, NEWER_FINDINGS, NEWER_STATE];

pub(super) fn files_of(folder: &Path) -> BTreeMap<PathBuf, Vec<u8>> {
    let mut files = BTreeMap::new();
    let mut folders = vec![folder.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in std::fs::read_dir(&folder).expect("folder").flatten() {
            let path = entry.path();
            if path.is_dir() {
                folders.push(path);
            } else {
                files.insert(path.clone(), std::fs::read(&path).expect("file"));
            }
        }
    }
    files
}

/// Everything but a delete changes none of a repository's files once one of them, `name`, is a newer Atlas's.
fn assert_history_is_kept((name, newer): (&str, &[u8])) {
    let (world, runtime) = checked_world(&format!("newer-{name}"));
    assert_eq!(world.state().badge_count, 1, "a proposal to press");
    let history = world.store().repo_dir(&world.key());
    std::fs::write(history.join(name), newer).expect("a newer build's file");
    let before = files_of(&history);

    let _ = actions::notice_shown(&runtime, &world.repo);
    world.clock.advance(DAY);
    let _ = actions::check_now(&runtime, &world.repo);
    let _ = runtime.run_pending();
    let _ = runtime.look();
    assert!(actions::keep(&runtime, &world.repo, Kind::BigOutput, "en").is_err());
    assert!(actions::undo(&runtime, &world.repo, "k-newer").is_err());
    assert!(actions::dismiss(&runtime, &world.repo, Kind::BigOutput, DismissMode::Never).is_err());
    assert!(actions::restore(&runtime, &world.repo, Kind::BigOutput).is_err());
    assert!(!actions::choose_memory_folder(&runtime, &world.repo, "m1"));
    let _ = actions::set_retention(&runtime, Retention::D30);
    let said = || world.state().status.off_reason;
    let _ = actions::set_enabled(&runtime, false);
    assert_eq!(said(), Some(OffReason::NewerHistory), "{name}: checks off");
    let _ = actions::set_enabled(&runtime, true);

    assert_eq!(files_of(&history), before, "{name}");
    let state = world.state();
    assert_eq!(state.status.kind, Status::Off);
    assert_eq!(state.status.off_reason, Some(OffReason::NewerHistory));
    assert!(state.proposals.is_empty() && state.kept.is_empty());
}

/// The newer Atlas that kept checking this repository also kept its own settings.
#[test]
fn a_newer_history_is_said_beside_newer_settings_too() {
    let (world, _runtime) = checked_world("newer-both");
    let history = world.store().repo_dir(&world.key());
    std::fs::write(history.join(NEWER_LEDGER.0), NEWER_LEDGER.1).expect("a newer build's ledger");
    std::fs::write(
        world.data.join(FOLDER).join("settings.json"),
        NEWER_SETTINGS,
    )
    .expect("a newer build's settings");
    let status = world.state().status;
    assert_eq!(status.kind, Status::Off);
    assert_eq!(status.off_reason, Some(OffReason::NewerHistory));
}

#[test]
fn a_newer_improve_ledger_is_kept_as_it_is() {
    assert_history_is_kept(NEWER_LEDGER);
}

#[test]
fn a_newer_improve_dismissed_file_is_kept_as_it_is() {
    assert_history_is_kept(NEWER_DISMISSED);
}

#[test]
fn a_newer_improve_findings_file_is_kept_as_it_is() {
    assert_history_is_kept(NEWER_FINDINGS);
}

#[test]
fn a_newer_improve_state_file_is_kept_as_it_is() {
    assert_history_is_kept(NEWER_STATE);
}

#[test]
fn settings_delete_removes_the_history_a_newer_atlas_wrote() {
    for (name, newer) in NEWER_FILES {
        let (world, runtime) = checked_world(&format!("delete-newer-{name}"));
        let history = world.store().repo_dir(&world.key());
        std::fs::write(history.join(name), newer).expect("a newer build's file");
        let (deleted, changed) = (
            runtime.generation(&world.key()),
            world.changed.lock().unwrap().len(),
        );

        actions::delete_history(&runtime).expect("Delete");

        assert!(!history.exists(), "{name}");
        assert_eq!(world.store().size().1, 0, "{name}");
        assert!(runtime.generation(&world.key()) > deleted, "{name}");
        assert!(
            world.changed.lock().unwrap().len() > changed,
            "the screen reads again: {name}"
        );
    }
}

#[test]
fn settings_delete_removes_a_history_no_build_can_read() {
    let (world, runtime) = checked_world("delete-damaged");
    let history = world.store().repo_dir(&world.key());
    std::fs::write(history.join(STATE), "{").expect("a cut-short state");
    actions::delete_history(&runtime).expect("Delete");
    assert!(!history.exists());
}

#[test]
fn a_folder_off_the_list_takes_the_history_a_newer_atlas_wrote() {
    for (name, newer) in NEWER_FILES {
        let (world, runtime) = checked_world(&format!("forget-newer-{name}"));
        let history = world.store().repo_dir(&world.key());
        std::fs::write(history.join(name), newer).expect("a newer build's file");
        crate::harness_improve::runtime::forget_with(&runtime, &world.repo.join("inside"))
            .expect("forget");
        assert!(!history.exists(), "{name}");
    }
}

#[test]
fn a_folder_off_the_list_takes_only_the_repositories_it_holds() {
    let (world, runtime) = checked_world("forget-newer-inside");
    let store = world.store();
    let newer_at = |root: &Path| {
        let folder = store.ensure_repo(&repo_key(root)).expect("a folder");
        let state = json!({ "schema": SCHEMA + 1, "root": root, "kept": "by a newer Atlas" });
        std::fs::write(folder.join(STATE), state.to_string()).expect("a newer build's state");
        folder
    };
    let inside = newer_at(&world.repo.join("inside"));
    let beside = newer_at(&world.base.join("beside"));
    crate::harness_improve::runtime::forget_with(&runtime, &world.repo).expect("forget");
    assert!(!inside.exists());
    assert!(beside.exists());
}
