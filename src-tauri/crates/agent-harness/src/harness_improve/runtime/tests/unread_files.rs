//! A store file the system does not hand over: another program holds it, as a sync client or a
//! scanner does. The read fails in the reader itself, so the tests hold for every account and
//! system.

use super::newer_history::files_of;
use super::*;
use confined_files::fault_points::FaultRun;

#[test]
fn settings_that_cannot_be_read_keep_checks_off_and_are_not_written_over() {
    let world = World::new("unread-settings");
    world.session(&id(1), T0 - 2 * HOUR_MS);
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    actions::set_enabled(&runtime, false).expect("the person turned checks off");
    let path = world.data.join(FOLDER).join("settings.json");
    let chosen = std::fs::read(&path).expect("settings");

    let held = FaultRun::unreadable(&path);
    let _ = actions::notice_shown(&runtime, &world.repo);
    let _ = actions::check_now(&runtime, &world.repo);
    world.clock.set(T0 + 5 * MINUTE_MS);
    assert!(runtime.look().is_empty());
    assert!(runtime.run_pending().is_empty());
    assert!(actions::set_interval(&runtime, CheckInterval::H24).is_err());
    assert!(actions::set_retention(&runtime, Retention::D30).is_err());
    assert!(actions::set_enabled(&runtime, true).is_err());
    drop(held);

    assert_eq!(std::fs::read(&path).expect("kept"), chosen);
    assert_eq!(world.state().status.off_reason, None);
    assert_eq!(world.state().status.kind, Status::Off);
    assert_eq!(world.rows(), 0);

    let _held = FaultRun::unreadable(&path);
    assert_eq!(world.state().status.kind, Status::Off);
    assert_eq!(
        world.state().status.off_reason,
        Some(OffReason::UnreadSettings)
    );
}

#[test]
fn whether_a_newer_atlas_wrote_a_ledger_is_read_once_for_each_version_of_it() {
    let (world, runtime) = checked_world("asked-once");
    let store = &runtime.store;
    let key = world.key();
    let ledger = store.repo_dir(&key).join("ledger.json");
    let bytes = std::fs::read(&ledger).expect("a ledger");
    assert!(!store.keeps_for_newer_atlas(&key).expect("read"));

    // Only the kept answer can say so of this version.
    store.asked_if_newer().get_mut(&ledger).expect("kept").1 = true;
    assert!(store.keeps_for_newer_atlas(&key).expect("known"));
    std::fs::write(&ledger, [&bytes[..], b"\n"].concat()).expect("another version");
    assert!(!store.keeps_for_newer_atlas(&key).expect("read again"));
    std::fs::write(&ledger, "{\"schema\": 999}").expect("a newer ledger");
    assert!(store.keeps_for_newer_atlas(&key).expect("read again"));
}

#[test]
fn a_history_file_that_cannot_be_read_is_not_written_over() {
    for name in [
        "state.json",
        "ledger.json",
        "findings.json",
        "dismissed.json",
    ] {
        let (world, runtime) = checked_world(&format!("unread-{name}"));
        actions::dismiss(&runtime, &world.repo, Kind::LongCall, DismissMode::Never)
            .expect("a dismissal");
        let history = world.store().repo_dir(&world.key());
        let before = files_of(&history);

        let held = FaultRun::unreadable(&history.join(name));
        let _ = actions::notice_shown(&runtime, &world.repo);
        world.clock.advance(DAY);
        let _ = actions::check_now(&runtime, &world.repo);
        let _ = runtime.run_pending();
        assert!(actions::keep(&runtime, &world.repo, Kind::BigOutput, "en").is_err());
        assert!(actions::undo(&runtime, &world.repo, "k-none").is_err());
        assert!(
            actions::dismiss(&runtime, &world.repo, Kind::BigOutput, DismissMode::Never).is_err(),
            "{name}"
        );
        assert!(actions::restore(&runtime, &world.repo, Kind::LongCall).is_err());
        drop(held);

        assert_eq!(files_of(&history), before, "{name}");
        assert_eq!(world.state().badge_count, 1, "{name}: as it was");
    }
}

#[test]
fn a_history_that_cannot_be_read_is_an_error_and_never_an_empty_one() {
    for name in [
        "state.json",
        "ledger.json",
        "findings.json",
        "dismissed.json",
    ] {
        let (world, runtime) = checked_world(&format!("unread-shown-{name}"));
        let history = world.store().repo_dir(&world.key());
        let _held = FaultRun::unreadable(&history.join(name));
        assert!(
            view::build(&runtime.store, &world.repo, true).is_err(),
            "{name}"
        );
    }
}

#[test]
fn settings_delete_takes_what_was_set_aside_and_says_when_it_could_not_tell() {
    let (world, runtime) = checked_world("delete-set-aside");
    let history = world.store().repo_dir(&world.key());
    std::fs::write(history.join("ledger.json"), "{ cut short").expect("a damaged ledger");
    world.clock.advance(DAY);
    check(&world, &runtime);
    let set_aside = || {
        files_of(&history)
            .into_keys()
            .filter(|path| path.to_string_lossy().contains(".damaged-"))
            .count()
    };
    assert_eq!(
        set_aside(),
        1,
        "the check that rebuilt it kept the damaged one"
    );

    let held = FaultRun::unreadable(&history.join("state.json"));
    assert!(actions::delete_history(&runtime).is_err());
    drop(held);
    assert_eq!(set_aside(), 1);

    actions::delete_history(&runtime).expect("Delete");
    assert_eq!(set_aside(), 0);
}

#[test]
fn settings_delete_takes_every_other_history_and_shows_it_when_one_cannot_be_read() {
    let (world, runtime) = checked_world("delete-past-unread");
    let store = world.store();
    let checked = store.repo_dir(&world.key());
    let others = ["0".repeat(64), "f".repeat(64)];
    for key in &others {
        std::fs::create_dir_all(store.repo_dir(key)).expect("another repository");
        for name in ["state.json", "ledger.json"] {
            std::fs::copy(checked.join(name), store.repo_dir(key).join(name)).expect("its files");
        }
    }
    let shown = world.changed.lock().unwrap().len();
    let ledger = |key: &str| store.repo_dir(key).join("ledger.json");

    let held = FaultRun::unreadable(&store.repo_dir(&others[0]).join("state.json"));
    actions::delete_history(&runtime).expect_err("one was not read");
    drop(held);

    assert!(ledger(&others[0]).exists(), "kept until it can be read");
    assert!(!checked.join("ledger.json").exists());
    assert!(!ledger(&others[1]).exists());
    let told = world.changed.lock().unwrap().len() - shown;
    assert_eq!(told, 3, "the page reads each again");
}

/// Whether the folder holds the repository is in the file that cannot be read.
#[test]
fn a_folder_off_the_list_over_a_history_that_cannot_be_read_is_refused_and_keeps_it() {
    let (world, runtime) = checked_world("forget-unread");
    let history = world.store().repo_dir(&world.key());
    let held = FaultRun::unreadable(&history.join("state.json"));
    assert!(super::super::forget_with(&runtime, &world.base).is_err());
    drop(held);
    assert!(history.exists());
    super::super::forget_with(&runtime, &world.base).expect("forget");
    assert!(!history.exists());
}
