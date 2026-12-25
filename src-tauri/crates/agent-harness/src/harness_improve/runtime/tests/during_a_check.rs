//! Commands that land while a check reads: each one's effect outlasts the check.

use super::*;

fn during_next_read(world: &World, during: impl Fn() + Send + Sync + 'static) {
    *world.parts.during_read.lock().unwrap() = Some(Box::new(during));
}

#[test]
fn delete_during_a_check_stays_deleted() {
    let (world, runtime) = checked_world("race-delete");
    let during = Arc::clone(&runtime);
    during_next_read(&world, move || {
        actions::delete_history(&during).expect("Delete");
    });
    assert_eq!(
        check_now_ends(&world, &runtime),
        vec![(world.key(), CheckEnd::Skipped)]
    );
    assert_eq!(world.rows(), 0);
    assert_eq!(world.state().status.kind, Status::Never);
    assert!(
        world
            .store()
            .findings(&world.key())
            .expect("read")
            .is_none()
    );
}

#[test]
fn forget_during_a_check_stays_forgotten() {
    let (world, runtime) = checked_world("race-forget");
    let during = Arc::clone(&runtime);
    let repo = world.repo.clone();
    during_next_read(&world, move || {
        crate::harness_improve::runtime::forget_with(&during, &repo).expect("forget");
    });
    assert_eq!(
        check_now_ends(&world, &runtime),
        vec![(world.key(), CheckEnd::Skipped)]
    );
    assert!(!world.data.join(FOLDER).join(world.key()).exists());
}

#[test]
fn retention_set_during_a_check_discards_the_check() {
    let (world, runtime) = checked_world("race-retention");
    let during = Arc::clone(&runtime);
    during_next_read(&world, move || {
        actions::set_retention(&during, Retention::Off).expect("Off");
    });
    assert_eq!(
        check_now_ends(&world, &runtime),
        vec![(world.key(), CheckEnd::Skipped)]
    );
    assert_eq!(world.rows(), 2, "the check's third row is not kept");
    assert_eq!(actions::settings(&runtime).retention, Retention::Off);
}

#[test]
fn switching_off_during_a_check_keeps_nothing_it_read() {
    let (world, runtime) = checked_world("race-off");
    let before = world
        .store()
        .state(&world.key())
        .expect("read")
        .expect("state");
    // After the last session file: the memory folders, index and managed reads follow.
    let during = Arc::clone(&runtime);
    *world.parts.during_discover.lock().unwrap() = Some(Box::new(move || {
        actions::set_enabled(&during, false).expect("Off");
    }));
    *world.parts.index_sha.lock().unwrap() = Some("cd".repeat(32));
    let ended = check_now_ends(&world, &runtime);
    assert!(!started(&ended), "{ended:?}");
    let ledger = world.store().ledger(&world.key()).expect("read");
    assert_eq!(ledger.sessions.len(), 2, "the third row is not kept");
    assert_eq!(ledger.checks.len(), 1, "nor the check");
    let after = world
        .store()
        .state(&world.key())
        .expect("read")
        .expect("state");
    assert_eq!(after.checked_at_ms, before.checked_at_ms);
    assert_eq!(after.folder_indexes, before.folder_indexes);
}

#[test]
fn keep_and_undo_during_a_check_both_persist() {
    let (world, runtime) = checked_world("race-keep");
    let during = Arc::clone(&runtime);
    let repo = world.repo.clone();
    during_next_read(&world, move || {
        actions::keep(&during, &repo, Kind::BigOutput, "en").expect("keep");
    });
    assert!(started(&check_now_ends(&world, &runtime)));
    let ledger = world.store().ledger(&world.key()).expect("read");
    assert_eq!(ledger.keeps.len(), 1, "the Keep survives the check's end");
    assert_eq!(
        ledger.keeps[0].wait_rule, WAIT_RULE,
        "a Keep made now is judged under today's waiting rule"
    );
    assert_eq!(ledger.sessions.len(), 3, "and so does the check's read");
    assert_eq!(ledger.checks.len(), 2);

    let keep_id = ledger.keeps[0].keep_id.clone();
    world.clock.advance(HOUR_MS);
    world.session(&id(4), world.clock.now_ms() - HOUR_MS);
    let during = Arc::clone(&runtime);
    let repo = world.repo.clone();
    during_next_read(&world, move || {
        actions::undo(&during, &repo, &keep_id).expect("undo");
    });
    assert!(started(&check_now_ends(&world, &runtime)));
    let ledger = world.store().ledger(&world.key()).expect("read");
    assert!(ledger.keeps[0].undone_at_ms.is_some(), "the Undo survives");
    assert_eq!(ledger.sessions.len(), 4);
}

#[test]
fn concurrent_commands_draw_one_salt() {
    let world = World::new("one-salt");
    let runtime = Arc::new(world.runtime());
    let salts: Vec<String> = (0..8)
        .map(|n| {
            let runtime = Arc::clone(&runtime);
            std::thread::spawn(move || {
                let interval = CheckInterval::ALL[n % CheckInterval::ALL.len()];
                actions::set_interval(&runtime, interval).expect("interval");
                runtime
                    .store
                    .settings_or_create()
                    .expect("settings")
                    .salt
                    .clone()
            })
        })
        .collect::<Vec<_>>()
        .into_iter()
        .map(|thread| thread.join().expect("thread"))
        .collect();
    assert_eq!(salts[0].len(), 64);
    assert!(salts.iter().all(|salt| salt == &salts[0]), "{salts:?}");
}

#[test]
fn a_read_the_gate_cut_is_never_kept_even_when_the_reader_returns_ok() {
    let world = World::new("cut-ok");
    world.parts.swallow_refusal.store(true, Ordering::SeqCst);
    let body = "x".repeat(160);
    let first = world.session_of(&world.repo.clone(), &id(1), &body, T0 - HOUR_MS);
    world.session_of(&world.repo.clone(), &id(2), &body, T0 - 2 * HOUR_MS);
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    world.clock.set(T0 + 3 * MINUTE_MS);
    let size = std::fs::metadata(&first).expect("size").len();
    let busy_at = T0 + 3 * MINUTE_MS + (size.div_ceil(8) + 1) * SECOND + 7 * SECOND;
    world
        .gauge
        .at(busy_at, (Some(Pressure::Normal), Some((12.0, 1.0))));
    world.gauge.at(busy_at + 60 * SECOND, QUIET);
    assert!(started(&runtime.look()));
    assert!(paused_at(&world).is_some());
    let ledger = world.store().ledger(&world.key()).expect("read");
    assert_eq!(ledger.sessions.len(), 2);
    for row in &ledger.sessions {
        assert_eq!(
            row.figures[0].figure,
            Some(answer_format::number::nearest(size)),
            "a whole file, never the part before the pause"
        );
    }
}
