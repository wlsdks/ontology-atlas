use super::*;
use crate::library::fixture_folder::{fixture_with_vault, offer_as_picked, plant_file};
use crate::library::source_import::import_offered_sources;
use std::fs;
use std::path::PathBuf;

/// The Stop pressed at the first progress: the page knows the import by the id it gave it.
#[test]
fn stop_reaches_an_import_while_it_runs_and_not_after() {
    let (fixture, vault) = fixture_with_vault("stop-running");
    let keys = (0..5).map(|index| {
        let file = fixture.join(format!("note-{index}.txt"));
        plant_file(&file, 100 + index);
        offer_as_picked(&file)
    });
    let id = format!("stop-running-{}", fixture.display());
    let stopped = Arc::new(AtomicBool::new(false));
    let progress = tauri::ipc::Channel::new({
        let (id, stopped) = (id.clone(), Arc::clone(&stopped));
        move |_| {
            stopped.fetch_or(stop_source_import(id.clone()), Ordering::SeqCst);
            Ok(())
        }
    });
    assert!(!stop_source_import(id.clone()), "not started");
    let landed =
        import_offered_sources(vault.clone(), keys.collect(), id.clone(), progress).unwrap();
    assert!(stopped.load(Ordering::SeqCst), "Stop found no import");
    assert_eq!(landed.len(), 1);
    assert_eq!(
        fs::read_dir(PathBuf::from(&vault).join("sources"))
            .unwrap()
            .count(),
        1
    );
    assert!(!stop_source_import(id), "over");
}

#[test]
fn a_second_copy_into_the_same_folder_waits_for_the_first() {
    let (fixture, vault) = fixture_with_vault("one-copy");
    let first = ImportingFolder::claim(PathBuf::from(&vault)).unwrap();
    assert!(ImportingFolder::claim(PathBuf::from(&vault)).is_none());
    drop(first);
    assert!(ImportingFolder::claim(PathBuf::from(&vault)).is_some());
    fs::remove_dir_all(fixture).unwrap();
}
