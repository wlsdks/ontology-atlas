//! A repository's files of a newer Atlas: kept with everything beside them, and said on the screen.

use super::*;
use std::collections::BTreeMap;

fn files_of(folder: &Path) -> BTreeMap<PathBuf, Vec<u8>> {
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

/// Everything a person or the background look can do to a repository changes none of its files
/// once one of them, `name`, is a newer Atlas's.
fn assert_history_is_kept(name: &str, newer: &[u8]) {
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
    let _ = actions::set_enabled(&runtime, false);
    let _ = actions::set_enabled(&runtime, true);
    let _ = actions::delete_history(&runtime);
    let _ = world.store().forget(&world.repo);

    assert_eq!(files_of(&history), before, "{name}");
    let state = world.state();
    assert_eq!(state.status.kind, Status::Off);
    assert_eq!(state.status.off_reason, Some(OffReason::NewerHistory));
    assert!(state.proposals.is_empty() && state.kept.is_empty());
}

#[test]
fn a_newer_improve_ledger_is_kept_as_it_is() {
    assert_history_is_kept(
        "ledger.json",
        include_bytes!("../../../../tests/fixtures/format-plus-one/harness-improve/ledger.json"),
    );
}

#[test]
fn a_newer_improve_dismissed_file_is_kept_as_it_is() {
    assert_history_is_kept(
        "dismissed.json",
        include_bytes!("../../../../tests/fixtures/format-plus-one/harness-improve/dismissed.json"),
    );
}

#[test]
fn a_newer_improve_findings_file_is_kept_as_it_is() {
    assert_history_is_kept(
        "findings.json",
        include_bytes!("../../../../tests/fixtures/format-plus-one/harness-improve/findings.json"),
    );
}

#[test]
fn a_newer_improve_state_file_is_kept_as_it_is() {
    assert_history_is_kept(
        "state.json",
        include_bytes!("../../../../tests/fixtures/format-plus-one/harness-improve/state.json"),
    );
}
