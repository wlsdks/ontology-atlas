//! The store's shape, retention (criterion 7) and rebuild (criterion 8).

use super::*;
use confined_files::fault_points::{Fault, FaultRun};

#[cfg(unix)]
#[test]
fn settings_are_private_and_each_repository_folder_is_0700() {
    use std::os::unix::fs::PermissionsExt;
    let world = World::new("modes");
    world.session(&id(1), T0 - 2 * HOUR_MS);
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    actions::check_now(&runtime, &world.repo).expect("asked");
    runtime.run_pending();
    let mode = |path: &Path| std::fs::metadata(path).expect("meta").permissions().mode() & 0o777;
    let store = world.data.join(FOLDER);
    assert_eq!(mode(&store.join("settings.json")), 0o600);
    assert_eq!(mode(&store), 0o700);
    assert_eq!(mode(&store.join(world.key())), 0o700);
    for name in ["ledger.json", "findings.json", "state.json"] {
        assert_eq!(mode(&store.join(world.key()).join(name)), 0o600, "{name}");
    }
    let settings: serde_json::Value =
        serde_json::from_slice(&std::fs::read(store.join("settings.json")).expect("settings"))
            .expect("json");
    assert_eq!(settings["salt"].as_str().map(str::len), Some(64));
    assert_eq!(settings["retention"], "d120");
    assert_eq!(settings["interval"], "h6");
    assert_eq!(settings["schema"], 1);
}

#[test]
fn rows_outlive_their_session_file_for_the_chosen_retention_only() {
    let world = World::new("retention");
    let kept = world.session(&id(1), T0 - 2 * HOUR_MS);
    let deleted = world.session(&id(2), T0 - 2 * HOUR_MS);
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    check(&world, &runtime);
    assert_eq!(world.rows(), 2);
    assert_eq!(world.state().proposals.len(), 1);

    std::fs::remove_file(&deleted).expect("Claude Code deletes a session");
    world.clock.advance(31 * DAY);
    check(&world, &runtime);
    let ledger = world.store().ledger(&world.key()).expect("read");
    assert_eq!(ledger.sessions.len(), 2, "120 days by default keeps it");
    assert_eq!(ledger.sessions.iter().filter(|row| row.gone).count(), 1);

    actions::set_retention(&runtime, Retention::D365).expect("a year");
    assert_eq!(world.rows(), 2);
    actions::set_retention(&runtime, Retention::D30).expect("30 days");
    assert_eq!(world.rows(), 1, "31 days old goes at 30");
    assert!(kept.exists());

    let again = world.session(&id(3), world.clock.now_ms() - HOUR_MS);
    check(&world, &runtime);
    assert_eq!(world.rows(), 2);
    std::fs::remove_file(&again).expect("delete");
    actions::set_retention(&runtime, Retention::D120).expect("120");
    check(&world, &runtime);
    assert_eq!(world.rows(), 2, "a fresh gone row stays");
    actions::set_retention(&runtime, Retention::Off).expect("off");
    assert_eq!(world.rows(), 1, "Off keeps no row once its file is gone");

    let settings = actions::settings(&runtime);
    assert_eq!(settings.retention, Retention::Off);
    assert_eq!(settings.repo_count, 1);
    assert!(settings.total_bytes > 0);

    actions::delete_history(&runtime).expect("Delete");
    let state = world.state();
    assert!(state.kept.is_empty() && state.proposals.is_empty());
    assert_eq!(state.status.kind, Status::Never);
    assert!(state.notice_shown, "the notice flag survives Delete");
    assert_eq!(world.rows(), 0);
    world.session(&id(4), world.clock.now_ms() - HOUR_MS);
    check(&world, &runtime);
    assert_eq!(
        world.rows(),
        2,
        "proposals come back from the files that remain"
    );
    assert_eq!(world.state().proposals.len(), 1);
}

#[test]
fn deleting_the_store_and_checking_again_rebuilds_the_same_proposals() {
    let world = World::new("rebuild");
    for n in 1..=3 {
        world.session(&id(n), T0 - u64::from(n) * HOUR_MS);
    }
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    check(&world, &runtime);
    let first = world.state().proposals;
    assert_eq!(first.len(), 1);

    std::fs::remove_dir_all(world.data.join(FOLDER)).expect("delete the store");
    assert!(world.state().proposals.is_empty());
    actions::notice_shown(&runtime, &world.repo).expect("notice renders again");
    world.clock.advance(MINUTE_MS);
    check(&world, &runtime);
    assert_eq!(world.state().proposals, first);
    for (_, key, _) in world.changed.lock().unwrap().iter() {
        assert_eq!(key, &world.key());
    }
}

/// A session that runs `pnpm build` for 170 s from `offset_s` past 10:00 and then checks
/// `gh run view` eleven times, ten of them only checking again, over 40 minutes of turns.
fn busy_session(id: &str, offset_s: u32) -> String {
    let at = |second: u32| {
        let total = 10 * 3600 + offset_s + second;
        format!(
            "2027-01-14T{:02}:{:02}:{:02}.000Z",
            total / 3600,
            total / 60 % 60,
            total % 60
        )
    };
    let mut lines = vec![format!(
        r#"{{"type":"user","sessionId":"{id}","timestamp":"{}","message":{{"role":"user","content":"Build it"}}}}"#,
        at(0)
    )];
    let mut call = |n: u32, start: u32, end: u32, command: &str| {
        lines.push(format!(
            r#"{{"type":"assistant","sessionId":"{id}","timestamp":"{}","message":{{"id":"m{n}","role":"assistant","usage":{{"input_tokens":1000,"output_tokens":5}},"content":[{{"type":"tool_use","id":"t{n}","name":"Bash","input":{{"command":"{command}"}}}}]}}}}"#,
            at(start)
        ));
        lines.push(format!(
            r#"{{"type":"user","sessionId":"{id}","timestamp":"{}","message":{{"role":"user","content":[{{"type":"tool_result","tool_use_id":"t{n}","content":"ok"}}]}}}}"#,
            at(end)
        ));
    };
    call(1, 1, 171, "pnpm build");
    // Eleven waiting turns: the first status check only waits, the ten after it run again.
    for n in 2..=12 {
        let start = 180 + n * 20;
        call(n, start, start + 1, "gh run view 1");
    }
    lines.push(r#"{"type":"system","subtype":"turn_duration","durationMs":2400000}"#.into());
    lines.join("\n") + "\n"
}

fn figure_of(world: &World, n: u32, kind: Kind) -> Option<f64> {
    let ledger = world.store().ledger(&world.key()).expect("read");
    ledger
        .sessions
        .iter()
        .find(|row| row.session8 == id(n)[..8])
        .and_then(|row| row.figures.iter().find(|figure| figure.kind == kind))
        .and_then(|figure| figure.figure)
}

#[test]
fn a_session_not_read_again_still_overlaps_through_its_kept_times() {
    let world = World::new("kept-times");
    let runtime = world.runtime_with(Arc::new(KeyedContractParts {
        keys: Mutex::new(Vec::new()),
    }));
    world.session_of(
        &world.repo.clone(),
        &id(1),
        &busy_session(&id(1), 0),
        T0 - 2 * HOUR_MS,
    );
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    check(&world, &runtime);
    assert_eq!(figure_of(&world, 1, Kind::Overlap), Some(0.0));
    assert_eq!(figure_of(&world, 1, Kind::WaitTurns), Some(11.0));

    world.session_of(
        &world.repo.clone(),
        &id(2),
        &busy_session(&id(2), 60),
        T0 - HOUR_MS,
    );
    world.clock.advance(MINUTE_MS);
    let opened = world.fs.opened().len();
    check(&world, &runtime);
    let read_again: Vec<PathBuf> = world.fs.opened()[opened..]
        .iter()
        .filter(|path| path.extension().is_some_and(|ext| ext == "jsonl"))
        .cloned()
        .collect();
    assert!(
        read_again
            .iter()
            .all(|path| path.to_string_lossy().contains(&id(2))),
        "only the new session is read: {read_again:?}"
    );
    // 10:00:01 to 10:02:51 against 10:01:01 to 10:03:51: 110 s each.
    let shared = 110.0 / 60.0;
    for n in [1, 2] {
        let minutes = figure_of(&world, n, Kind::Overlap).expect("known");
        assert!((minutes - shared).abs() < 1e-9, "session {n}: {minutes}");
    }
}

#[test]
fn a_row_from_before_the_two_kinds_is_read_once_more() {
    let world = World::new("old-row");
    let runtime = world.runtime_with(Arc::new(KeyedContractParts {
        keys: Mutex::new(Vec::new()),
    }));
    let path = world.session_of(
        &world.repo.clone(),
        &id(1),
        &busy_session(&id(1), 0),
        T0 - HOUR_MS,
    );
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    check(&world, &runtime);
    // The ledger as a check before this change left it: no waiting figure, no long commands.
    let store = world.store();
    let mut ledger = store.ledger(&world.key()).expect("read");
    for row in &mut ledger.sessions {
        row.figures
            .retain(|figure| !matches!(figure.kind, Kind::WaitTurns | Kind::Overlap));
        row.long_commands = None;
        row.wait_rule = 0;
    }
    store
        .save_ledger(&world.key(), &mut ledger)
        .expect("old ledger");

    let opened = |world: &World, from: usize| {
        world.fs.opened()[from..]
            .iter()
            .filter(|opened| **opened == path)
            .count()
    };
    let before = world.fs.opened().len();
    world.clock.advance(MINUTE_MS);
    check(&world, &runtime);
    // Its first line once to place it in this repository, then the whole file.
    assert_eq!(opened(&world, before), 2, "the old row is read again");
    assert_eq!(figure_of(&world, 1, Kind::WaitTurns), Some(11.0));
    assert!(
        world.store().ledger(&world.key()).expect("read").sessions[0]
            .long_commands
            .is_some()
    );

    let before = world.fs.opened().len();
    world.clock.advance(MINUTE_MS);
    check(&world, &runtime);
    assert_eq!(opened(&world, before), 0, "and only once");
}

#[test]
fn a_row_counted_under_the_earlier_waiting_rule_is_counted_again_once() {
    let world = World::new("earlier-rule");
    let runtime = world.runtime_with(Arc::new(KeyedContractParts {
        keys: Mutex::new(Vec::new()),
    }));
    world.session_of(
        &world.repo.clone(),
        &id(1),
        &busy_session(&id(1), 0),
        T0 - HOUR_MS,
    );
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    check(&world, &runtime);
    // The row as the rule before `WAIT_RULE` left it: reruns only, and no rule recorded.
    let store = world.store();
    let mut ledger = store.ledger(&world.key()).expect("read");
    for row in &mut ledger.sessions {
        for figure in &mut row.figures {
            if figure.kind == Kind::WaitTurns {
                figure.figure = Some(10.0);
                figure.count = 10;
            }
        }
        row.wait_rule = 0;
    }
    store
        .save_ledger(&world.key(), &mut ledger)
        .expect("earlier ledger");

    world.clock.advance(MINUTE_MS);
    check(&world, &runtime);
    assert_eq!(figure_of(&world, 1, Kind::WaitTurns), Some(11.0));
    assert_eq!(
        world.store().ledger(&world.key()).expect("read").sessions[0].wait_rule,
        WAIT_RULE
    );
}

#[test]
fn deleting_the_store_rebuilds_the_waiting_and_overlap_proposals() {
    let world = World::new("rebuild-shared");
    let runtime = world.runtime_with(Arc::new(KeyedContractParts {
        keys: Mutex::new(Vec::new()),
    }));
    for n in 1..=2 {
        world.session_of(
            &world.repo.clone(),
            &id(n),
            &busy_session(&id(n), 5 * n),
            T0 - u64::from(n) * HOUR_MS,
        );
    }
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    check(&world, &runtime);
    let first = world.state().proposals;
    let kinds: Vec<Kind> = first.iter().map(|proposal| proposal.kind).collect();
    assert!(kinds.contains(&Kind::WaitTurns), "{kinds:?}");
    assert!(kinds.contains(&Kind::Overlap), "{kinds:?}");

    std::fs::remove_dir_all(world.data.join(FOLDER)).expect("delete the store");
    actions::notice_shown(&runtime, &world.repo).expect("notice renders again");
    check(&world, &runtime);
    assert_eq!(world.state().proposals, first);
}

#[test]
fn keep_freezes_a_short_starting_point_as_not_enough_and_undo_reverses_it() {
    let world = World::new("keep");
    for n in 1..=2 {
        world.session(&id(n), T0 - u64::from(n) * HOUR_MS);
    }
    *world.parts.folders.lock().unwrap() = vec![MemoryFolder {
        id: "m1".into(),
        path: world.base.join("memory").to_string_lossy().into_owned(),
        notes: 2,
        changed_at_ms: Some(T0 - DAY),
        chosen: false,
    }];
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    check(&world, &runtime);
    assert_eq!(world.state().badge_count, 1);
    assert_eq!(
        actions::keep(&runtime, &world.repo, Kind::LongCall, "en"),
        Err(WriteError::Held),
        "a kind not proposed is not written"
    );
    let row = actions::keep(&runtime, &world.repo, Kind::BigOutput, "ko").expect("keep");
    assert_eq!(
        row.verdict.map(|judgment| judgment.kind),
        Some(Verdict::NotEnough)
    );
    let state = world.state();
    assert_eq!(state.badge_count, 0, "a kept kind leaves the count");
    assert_eq!(state.kept.len(), 1);
    actions::undo(&runtime, &world.repo, &row.keep_id).expect("undo");
    assert!(world.state().kept.is_empty());
    assert_eq!(world.state().badge_count, 1);
    assert_eq!(
        actions::undo(&runtime, &world.repo, &row.keep_id),
        Err(WriteError::UndoChanged)
    );
}

#[test]
fn not_now_returns_at_half_again_and_a_second_holds_it_to_four_percent() {
    let world = World::new("dismiss");
    for n in 1..=2 {
        world.session(&id(n), T0 - u64::from(n) * HOUR_MS);
    }
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    check(&world, &runtime);
    actions::dismiss(&runtime, &world.repo, Kind::BigOutput, DismissMode::NotNow).expect("not now");
    let dismissed = world.store().dismissed(&world.key()).expect("read");
    assert!((dismissed.dismissed[0].bar.expect("bar") - 0.075).abs() < 1e-9);
    assert_eq!(world.state().badge_count, 0);
    actions::dismiss(&runtime, &world.repo, Kind::BigOutput, DismissMode::NotNow).expect("again");
    let dismissed = world.store().dismissed(&world.key()).expect("read");
    assert_eq!(dismissed.dismissed.len(), 1);
    assert!((dismissed.dismissed[0].bar.expect("bar") - 0.075).abs() < 1e-9);
    actions::dismiss(&runtime, &world.repo, Kind::BigOutput, DismissMode::Never).expect("never");
    assert_eq!(world.state().read.dismissed[0].bar, None);
    actions::restore(&runtime, &world.repo, Kind::BigOutput).expect("restore");
    assert_eq!(world.state().badge_count, 1);

    let bar = |kind| {
        world
            .store()
            .dismissed(&world.key())
            .expect("read")
            .dismissed
            .iter()
            .find(|entry: &&Dismissed| entry.kind == kind)
            .and_then(|entry| entry.bar)
    };
    actions::dismiss(&runtime, &world.repo, Kind::LongCall, DismissMode::NotNow)
        .expect("a small kind");
    assert_eq!(bar(Kind::LongCall), Some(0.0));
    actions::dismiss(&runtime, &world.repo, Kind::LongCall, DismissMode::NotNow)
        .expect("a second Not now");
    assert_eq!(bar(Kind::LongCall), Some(0.04), "doubles the 2% bar");
}

#[test]
fn a_folder_leaving_the_list_forgets_its_repositories_only() {
    let world = World::new("forget");
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    let other = world.base.join("other");
    std::fs::create_dir_all(&other).expect("other");
    actions::notice_shown(&runtime, &other).expect("other notice");
    super::super::forget_with(&runtime, &world.repo.join("docs").join("vault")).expect("forget");
    assert!(world.store().state(&world.key()).expect("read").is_none());
    assert!(
        world
            .store()
            .state(&repo_key(&other))
            .expect("read")
            .is_some()
    );
}

const NEWER_SETTINGS: &[u8] = include_bytes!(
    "../../../../../../tests/fixtures/format-plus-one/harness-improve/settings.json"
);

#[test]
fn a_newer_settings_file_is_kept_as_it_is() {
    let world = World::new("newer-settings");
    world.session(&id(1), T0 - 2 * HOUR_MS);
    let path = world.data.join(FOLDER).join("settings.json");
    std::fs::create_dir_all(path.parent().expect("store")).expect("store");
    std::fs::write(&path, NEWER_SETTINGS).expect("newer settings");
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("the notice is recorded");
    assert!(!actions::check_now(&runtime, &world.repo).expect("asked"));
    world.clock.set(T0 + 5 * MINUTE_MS);
    assert!(runtime.look().is_empty());
    assert!(runtime.run_pending().is_empty());
    assert!(actions::set_interval(&runtime, CheckInterval::H24).is_err());
    assert!(actions::set_retention(&runtime, Retention::D30).is_err());
    assert!(actions::set_enabled(&runtime, true).is_err());
    assert_eq!(
        std::fs::read(&path).expect("kept"),
        NEWER_SETTINGS,
        "[R-CFG-7] a settings file of a newer build was rewritten"
    );
    assert_eq!(world.state().status.kind, Status::Off);
    assert_eq!(
        world.state().status.off_reason,
        Some(OffReason::NewerSettings)
    );
    assert!(!actions::settings(&runtime).enabled);
    assert_eq!(world.rows(), 0);
}

#[test]
fn a_settings_key_this_build_does_not_know_is_kept_on_rewrite() {
    let world = World::new("settings-kept-key");
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    let path = world.data.join(FOLDER).join("settings.json");
    let mut written: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&path).expect("consent wrote it")).expect("json");
    written["someNewerKey"] = serde_json::json!(3);
    std::fs::write(&path, written.to_string()).expect("a newer build's key");
    actions::set_interval(&runtime, CheckInterval::H24).expect("rewrite");
    let rewritten: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&path).expect("settings")).expect("json");
    assert_eq!(rewritten["someNewerKey"], 3, "[R-CFG-6] kept on rewrite");
    assert_eq!(rewritten["interval"], "h24");
}

#[test]
fn nothing_starts_before_the_notice_and_the_notice_is_the_consent() {
    let world = World::new("consent");
    world.session(&id(1), T0 - 2 * HOUR_MS);
    let runtime = world.runtime();
    let path = world.data.join(FOLDER).join("settings.json");
    assert!(
        !world.store().settings().checks_run(),
        "[R-CFG-3] off by default"
    );
    actions::set_interval(&runtime, CheckInterval::H3).expect("a setting before the notice");
    let before: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&path).expect("settings")).expect("json");
    assert_eq!(
        before["notAsked"], true,
        "no choice is written for the person"
    );
    assert!(
        actions::settings(&runtime).enabled,
        "the switch reads as it always did"
    );
    world.clock.set(T0 + 5 * MINUTE_MS);
    assert!(runtime.look().is_empty());
    assert_eq!(world.state().status.kind, Status::Never);

    actions::notice_shown(&runtime, &world.repo).expect("notice");
    let after: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&path).expect("settings")).expect("json");
    assert_eq!(after["enabled"], true);
    world.gauge.set((Some(Pressure::Warning), None));
    assert!(runtime.look().is_empty());
    assert_eq!(world.state().status.kind, Status::Due);
}

#[test]
fn a_switch_turned_off_stays_off_when_another_notice_renders() {
    let world = World::new("consent-off");
    let runtime = world.runtime();
    actions::set_enabled(&runtime, false).expect("off before any notice");
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    assert!(!world.store().settings().checks_run());
    assert_eq!(world.state().status.kind, Status::Off);
    assert_eq!(world.state().status.off_reason, None);
}

/// `settings.json` as the build before the choice was kept parses it: every key required but
/// `interval`, unknown keys passed over.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct EarlierBuildSettings {
    schema: u32,
    enabled: bool,
    retention: Retention,
    #[serde(default)]
    interval: CheckInterval,
    salt: String,
}

#[test]
fn settings_written_before_anyone_chose_read_whole_in_the_build_before() {
    let world = World::new("settings-earlier-build");
    let runtime = world.runtime();
    let path = world.data.join(FOLDER).join("settings.json");
    let earlier = || -> EarlierBuildSettings {
        serde_json::from_slice(&std::fs::read(&path).expect("settings")).expect("it parses whole")
    };
    actions::set_interval(&runtime, CheckInterval::H3).expect("a setting before the notice");
    let read = earlier();
    assert_eq!(read.schema, 1);
    assert!(
        read.enabled,
        "its own default, so it writes nothing over the file"
    );
    assert_eq!(read.interval, CheckInterval::H3);
    assert_eq!(read.retention, Retention::default());
    assert_eq!(read.salt.len(), 64);

    actions::set_enabled(&runtime, false).expect("off");
    assert!(!earlier().enabled);
    assert!(!world.store().settings().checks_run());
}

#[test]
fn a_notice_an_earlier_build_showed_is_the_consent() {
    let world = World::new("consent-earlier-notice");
    world.session(&id(1), T0 - 2 * HOUR_MS);
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    std::fs::remove_file(world.data.join(FOLDER).join("settings.json"))
        .expect("the build before wrote no settings at the notice");

    assert!(actions::settings(&runtime).enabled);
    assert_ne!(world.state().status.kind, Status::Off);
    assert!(
        actions::check_now(&runtime, &world.repo).expect("asked"),
        "what shows on runs"
    );
    runtime.run_pending();
    assert_eq!(world.rows(), 1);
    let written: serde_json::Value = serde_json::from_slice(
        &std::fs::read(world.data.join(FOLDER).join("settings.json")).expect("settings"),
    )
    .expect("json");
    assert_eq!(written["enabled"], true);
    assert_eq!(written.get("notAsked"), None);
}

#[test]
fn a_consent_that_could_not_be_written_shows_off_and_the_next_notice_writes_it() {
    let world = World::new("consent-not-saved");
    world.session(&id(1), T0 - 2 * HOUR_MS);
    let runtime = world.runtime();
    let path = world.data.join(FOLDER).join("settings.json");
    std::fs::create_dir_all(world.data.join(FOLDER)).expect("store");
    let full = FaultRun::under(&world.data.join(FOLDER), 0, Fault::Fails);
    let shown = || view::build(&runtime.store, &world.repo, true).expect("state read");

    assert!(actions::notice_shown(&runtime, &world.repo).is_err());
    assert_eq!(shown().status.kind, Status::Off);
    assert_eq!(shown().status.off_reason, Some(OffReason::ConsentNotSaved));
    assert!(!shown().notice_shown, "the notice shows again");
    assert!(!actions::settings(&runtime).enabled);
    assert!(!actions::check_now(&runtime, &world.repo).expect("asked"));

    drop(full);
    assert!(!path.exists());
    actions::notice_shown(&runtime, &world.repo).expect("the next notice");
    assert_eq!(shown().status.off_reason, None);
    assert!(actions::check_now(&runtime, &world.repo).expect("asked"));
    runtime.run_pending();
    assert_eq!(world.rows(), 1);
}

#[test]
fn damaged_settings_never_read_as_the_notices_consent() {
    let world = World::new("damaged-not-consent");
    world.session(&id(1), T0 - 2 * HOUR_MS);
    let runtime = world.runtime();
    actions::set_enabled(&runtime, false).expect("the person turned checks off");
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    let path = world.data.join(FOLDER).join("settings.json");
    std::fs::write(&path, b"{ cut short").expect("damaged settings");

    let off = |world: &World| {
        assert!(!world.store().settings().checks_run());
        assert!(!actions::settings(&runtime).enabled);
        assert_eq!(world.state().status.kind, Status::Off);
        assert_eq!(
            world.state().status.off_reason,
            Some(OffReason::DamagedSettings)
        );
    };
    off(&world);
    actions::set_interval(&runtime, CheckInterval::H24).expect("a rewrite sets it aside");
    off(&world);
    actions::notice_shown(&runtime, &world.repo).expect("another notice");
    off(&world);
    assert!(!actions::check_now(&runtime, &world.repo).expect("asked"));
    let written: serde_json::Value =
        serde_json::from_slice(&std::fs::read(&path).expect("settings")).expect("json");
    assert_eq!(written["enabled"], false);

    actions::set_enabled(&runtime, true).expect("the person turns them on");
    assert!(world.store().settings().checks_run());
    assert_eq!(world.state().status.off_reason, None);
}
