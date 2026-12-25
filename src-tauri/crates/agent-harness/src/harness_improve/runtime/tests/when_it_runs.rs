//! Criterion 2: a check runs only when it should, pauses on load and pressure, and runs in the
//! background class.

use super::*;
use crate::harness_improve::runtime::commands::repository;

#[test]
fn no_config_home_file_opens_before_the_notice_renders() {
    let world = World::new("before-notice");
    // Connected from the agent panel's connectSource: a granted source and nothing else.
    world.session("0000000a-0000-4000-8000-000000000000", T0 - 2 * HOUR_MS);
    // Connected before this update: granted, with a store that never saw its notice.
    let earlier = world.base.join("earlier-repo");
    std::fs::create_dir_all(&earlier).expect("earlier repo");
    world.granted.lock().unwrap().insert(earlier.clone());
    world.session_of(&earlier, &id(2), "{}\n", T0 - 3 * HOUR_MS);
    let store = world.store();
    let key = repo_key(&earlier);
    let mut state = store.state_or_new(&key, &earlier).expect("none yet");
    store.save_state(&key, &mut state).expect("earlier state");

    let runtime = world.runtime();
    for day in 0..3 {
        world.clock.set(T0 + day * DAY + 5 * MINUTE_MS);
        assert!(runtime.look().is_empty());
        assert!(!actions::check_now(&runtime, &world.repo).expect("asked"));
        assert!(!actions::check_now(&runtime, &earlier).expect("asked"));
        assert!(runtime.run_pending().is_empty());
        let _ = view::build(&store, &world.repo, true).expect("state read");
        let _ = view::build(&store, &earlier, true).expect("state read");
    }
    assert_eq!(world.fs.calls(), Vec::new(), "nothing under a config home");
    assert_eq!(world.state().status.kind, Status::Never);
    assert!(!world.state().notice_shown);

    actions::notice_shown(&runtime, &world.repo).expect("notice");
    assert!(started(&runtime.look()));
    assert!(world.fs.touched_below(&world.home));
    let earlier_folder = world.project_folder(&earlier);
    assert!(
        !world
            .fs
            .opened()
            .iter()
            .any(|path| path.starts_with(&earlier_folder)),
        "the repository whose notice never rendered stays unopened"
    );
}

#[test]
fn a_check_starts_only_when_every_condition_holds() {
    let world = World::new("conditions");
    world.session(&id(1), T0 - 2 * HOUR_MS);
    world.session(&id(2), T0 - 3 * HOUR_MS);
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");

    world.clock.set(T0 + MINUTE_MS);
    assert!(runtime.look().is_empty(), "the app is open under 2 minutes");
    assert_eq!(world.fs.calls(), Vec::new());

    world.clock.set(T0 + 2 * MINUTE_MS);
    world.gauge.set((Some(Pressure::Warning), Some((1.0, 1.0))));
    assert!(runtime.look().is_empty(), "pressure Warning");
    assert_eq!(world.state().status.kind, Status::Due);
    assert!(world.fs.opened().is_empty());
    world.gauge.set((Some(Pressure::Normal), Some((9.0, 1.0))));
    assert!(runtime.look().is_empty(), "1-minute load at half the cores");
    world.gauge.set((Some(Pressure::Normal), Some((1.0, 9.0))));
    assert!(runtime.look().is_empty(), "5-minute load at half the cores");
    world.gauge.set(QUIET);
    let check_start = world.clock.now_ms();
    assert!(started(&runtime.look()));
    assert_eq!(world.rows(), 2);
    assert_eq!(world.state().status.kind, Status::Checked);

    world.clock.set(check_start + 5 * HOUR_MS);
    assert!(runtime.look().is_empty(), "within the 6-hour default");
    world.clock.set(check_start + 6 * HOUR_MS);
    let opened = world.fs.opened().len();
    assert!(runtime.look().is_empty(), "nothing new");
    assert_eq!(world.fs.opened().len(), opened, "the look opened no file");

    let now = world.clock.now_ms();
    world.session(&id(3), now - 10 * MINUTE_MS);
    assert!(
        runtime.look().is_empty(),
        "the new session is still being written"
    );

    world.clock.advance(25 * MINUTE_MS);
    let due_at = world.clock.now_ms();
    world
        .gauge
        .set((Some(Pressure::Normal), Some((12.0, 27.0))));
    assert!(runtime.look().is_empty(), "busy before the deadline");
    assert_eq!(world.state().status.kind, Status::Due);
    world.clock.set(due_at + 24 * HOUR_MS - MINUTE_MS);
    assert!(
        runtime.look().is_empty(),
        "still under 24 hours since it first became due"
    );
    world.clock.set(due_at + 24 * HOUR_MS);
    world
        .gauge
        .set((Some(Pressure::Warning), Some((12.0, 27.0))));
    assert!(runtime.look().is_empty(), "pressure holds even overdue");
    world
        .gauge
        .set((Some(Pressure::Normal), Some((12.0, 27.0))));
    assert!(
        started(&runtime.look()),
        "24 hours overdue, load no longer holds it"
    );
    assert_eq!(world.rows(), 3);
}

#[test]
fn a_repository_the_person_no_longer_grants_is_never_read() {
    let world = World::new("grant-gone");
    world.session(&id(1), T0 - 2 * HOUR_MS);
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    world.clock.set(T0 + 3 * MINUTE_MS);
    let repo_root = world.repo.to_string_lossy();
    assert!(repository(&runtime, &repo_root).is_ok());

    let granted = std::mem::take(&mut *world.granted.lock().unwrap());
    assert_eq!(
        repository(&runtime, &repo_root),
        Err("harness-improve-not-granted".into())
    );
    assert_eq!(runtime.look(), Vec::new(), "a check is due");
    assert_eq!(
        check_now_ends(&world, &runtime),
        [(world.key(), CheckEnd::Skipped)]
    );
    assert_eq!(world.fs.calls(), Vec::new(), "nothing under a config home");
    assert_eq!(world.rows(), 0);

    *world.granted.lock().unwrap() = granted;
    assert!(started(&runtime.look()), "only the grant held it");
}

#[test]
fn each_interval_holds_the_next_check_for_its_hours() {
    for interval in CheckInterval::ALL {
        let world = World::new(&format!("interval-{}", interval.hours()));
        world.session(&id(1), T0 - 2 * HOUR_MS);
        let runtime = world.runtime();
        actions::set_interval(&runtime, interval).expect("interval");
        assert_eq!(actions::settings(&runtime).interval, interval);
        actions::notice_shown(&runtime, &world.repo).expect("notice");
        world.clock.set(T0 + 3 * MINUTE_MS);
        let check_start = world.clock.now_ms();
        assert!(started(&runtime.look()));
        assert_eq!(world.state().read.interval, interval);

        let wait = u64::from(interval.hours()) * HOUR_MS;
        world.session(&id(2), check_start + MINUTE_MS);
        world.clock.set(check_start + wait - MINUTE_MS);
        assert!(runtime.look().is_empty(), "{interval:?} not yet");
        world.clock.set(check_start + wait);
        assert!(started(&runtime.look()), "{interval:?} passed");
        assert_eq!(world.rows(), 2);
    }
}

#[test]
fn switching_from_a_day_to_an_hour_lets_the_next_look_start_a_due_check() {
    let world = World::new("interval-switch");
    world.session(&id(1), T0 - 2 * HOUR_MS);
    let runtime = world.runtime();
    actions::set_interval(&runtime, CheckInterval::H24).expect("a day");
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    world.clock.set(T0 + 3 * MINUTE_MS);
    let check_start = world.clock.now_ms();
    assert!(started(&runtime.look()));
    world.session(&id(2), check_start + MINUTE_MS);
    world.clock.set(check_start + 2 * HOUR_MS);
    assert!(runtime.look().is_empty(), "a day has not passed");
    actions::set_interval(&runtime, CheckInterval::H1).expect("an hour");
    assert!(started(&runtime.look()), "the next look applies the hour");
    assert_eq!(world.rows(), 2);
    let settings: serde_json::Value = serde_json::from_slice(
        &std::fs::read(world.data.join(FOLDER).join("settings.json")).expect("settings"),
    )
    .expect("json");
    assert_eq!(settings["interval"], "h1");
}

#[test]
fn a_check_pauses_within_five_seconds_of_load_and_resumes_at_the_next_file() {
    let world = World::new("pause-load");
    let body = "x".repeat(160);
    let newest = world.session_of(&world.repo.clone(), &id(1), &body, T0 - HOUR_MS);
    let middle = world.session_of(&world.repo.clone(), &id(2), &body, T0 - 2 * HOUR_MS);
    let oldest = world.session_of(&world.repo.clone(), &id(3), &body, T0 - 3 * HOUR_MS);
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    world.clock.set(T0 + 3 * MINUTE_MS);
    // A file takes one second of the fake clock per 8 bytes and one for its end; the load
    // rises 7 s into the second file.
    let size = std::fs::metadata(&newest).expect("size").len();
    let per_file = (size.div_ceil(8) + 1) * SECOND;
    let busy_at = T0 + 3 * MINUTE_MS + per_file + 7 * SECOND;
    world
        .gauge
        .at(busy_at, (Some(Pressure::Normal), Some((12.0, 1.0))));
    world.gauge.at(busy_at + 60 * SECOND, QUIET);

    assert!(started(&runtime.look()));
    let paused = paused_at(&world).expect("the check paused");
    assert!(
        paused >= busy_at && paused - busy_at <= 5 * SECOND,
        "{}",
        paused - busy_at
    );
    assert_eq!(
        world.fs.opened(),
        vec![
            newest.clone(),
            middle.clone(),
            oldest.clone(),
            newest,
            middle.clone(),
            middle,
            oldest
        ],
        "each first cwd, then newest first; the file the pause cut is read again"
    );
    assert_eq!(world.rows(), 3);
    assert!(progress(&world.key()).is_none());
}

#[test]
fn an_overdue_check_pauses_on_pressure_but_not_on_load() {
    let world = World::new("pause-overdue");
    let body = "x".repeat(160);
    world.session_of(&world.repo.clone(), &id(1), &body, T0 - HOUR_MS);
    world.session_of(&world.repo.clone(), &id(2), &body, T0 - 2 * HOUR_MS);
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    world.clock.set(T0 + 3 * MINUTE_MS);
    world
        .gauge
        .set((Some(Pressure::Normal), Some((12.0, 27.0))));
    assert!(runtime.look().is_empty(), "first due, held by load");
    world.clock.set(T0 + 3 * MINUTE_MS + 24 * HOUR_MS);
    let busy_at = world.clock.now_ms() + 7 * SECOND;
    world
        .gauge
        .at(busy_at, (Some(Pressure::Warning), Some((12.0, 27.0))));
    world.gauge.at(
        busy_at + 30 * SECOND,
        (Some(Pressure::Normal), Some((12.0, 27.0))),
    );

    assert!(
        started(&runtime.look()),
        "a day overdue, load does not hold it"
    );
    let paused = paused_at(&world).expect("pressure paused it");
    assert!(paused >= busy_at && paused - busy_at <= 5 * SECOND);
    assert_eq!(world.rows(), 2);
}

#[test]
fn switched_off_nothing_under_a_config_home_is_touched() {
    let world = World::new("switched-off");
    world.session(&id(1), T0 - 2 * HOUR_MS);
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    actions::set_enabled(&runtime, false).expect("off");
    for day in 0..3 {
        world.clock.set(T0 + day * DAY + 5 * MINUTE_MS);
        assert!(runtime.look().is_empty());
        assert!(!actions::check_now(&runtime, &world.repo).expect("asked"));
        assert!(runtime.run_pending().is_empty());
    }
    assert_eq!(world.fs.calls(), Vec::new());
    assert_eq!(world.state().status.kind, Status::Off);
    assert!(!world.state().read.enabled);

    // Switched off while a check waits out memory pressure: it stops and keeps nothing.
    actions::set_enabled(&runtime, true).expect("on");
    world.gauge.set((Some(Pressure::Warning), None));
    let data = world.data.clone();
    *world.clock.1.lock().unwrap() = Some(Box::new(move || {
        let store = Store::new(&data);
        let mut settings = store.settings_or_create().expect("settings");
        settings.enabled = false;
        store.save_settings(&mut settings).expect("off");
    }));
    assert!(actions::check_now(&runtime, &world.repo).expect("asked"));
    let ended = runtime.run_pending();
    assert_eq!(ended, vec![(world.key(), CheckEnd::Off)]);
    assert_eq!(world.rows(), 0);
    assert_eq!(world.state().status.kind, Status::Off);
}

#[cfg(target_os = "macos")]
#[test]
fn the_check_thread_runs_in_the_background_class() {
    let entered = std::thread::spawn(|| {
        let moved = crate::harness_improve::runtime::enter_background();
        (
            moved,
            crate::system_calls::macos::current_thread_is_background(),
        )
    })
    .join()
    .expect("thread");
    assert_eq!(entered, (true, true));
    assert!(!crate::system_calls::macos::current_thread_is_background());
}

#[test]
fn due_clears_when_switched_off_and_when_nothing_is_new() {
    let world = World::new("due-clears");
    world.session(&id(1), T0 - 2 * HOUR_MS);
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    world.clock.set(T0 + 3 * MINUTE_MS);
    world
        .gauge
        .set((Some(Pressure::Normal), Some((12.0, 12.0))));
    let due = || {
        world
            .store()
            .state(&world.key())
            .expect("read")
            .and_then(|state| state.due_at_ms)
    };
    assert!(runtime.look().is_empty());
    assert!(due().is_some());
    actions::set_enabled(&runtime, false).expect("off");
    assert_eq!(due(), None);
    actions::set_enabled(&runtime, true).expect("on");

    world.gauge.set(QUIET);
    assert!(started(&runtime.look()));
    world.clock.advance(7 * HOUR_MS);
    let late = world.session(&id(2), world.clock.now_ms() - HOUR_MS);
    world
        .gauge
        .set((Some(Pressure::Normal), Some((12.0, 12.0))));
    assert!(runtime.look().is_empty());
    assert!(due().is_some());
    std::fs::remove_file(late).expect("the new session goes");
    assert!(runtime.look().is_empty());
    assert_eq!(due(), None, "nothing new is not due");
}
