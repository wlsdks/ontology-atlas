//! Keep and Undo through the runtime: the index the check read, managed settings, a second
//! Keep, a Keep the app ended inside, and a held kind.

use super::*;

#[test]
fn keep_writes_over_the_index_the_check_read_in_a_catalogue_language_only() {
    let world = World::new("keep-wiring");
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
    *world.parts.index_sha.lock().unwrap() = Some("ab".repeat(32));
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    check(&world, &runtime);

    assert_eq!(
        actions::keep(&runtime, &world.repo, Kind::BigOutput, "fr"),
        Err(WriteError::WriteFailed)
    );
    assert!(world.parts.kept_over.lock().unwrap().is_empty());
    actions::keep(&runtime, &world.repo, Kind::BigOutput, "ja").expect("keep");
    assert_eq!(
        *world.parts.kept_over.lock().unwrap(),
        vec![Some("ab".repeat(32))]
    );
}

#[test]
fn keep_refuses_under_managed_settings_that_arrived_after_the_check() {
    let (world, runtime) = checked_world("managed-late");
    assert!(!world.state().managed);
    world.parts.managed.store(true, Ordering::SeqCst);
    assert_eq!(
        actions::keep(&runtime, &world.repo, Kind::BigOutput, "en"),
        Err(WriteError::Managed)
    );
    assert!(world.parts.kept_over.lock().unwrap().is_empty());
    assert!(world.state().managed, "the page offers Copy from now on");
}

/// Two proposals, checked, over a real memory folder whose index the person wrote.
fn real_write_world(name: &str) -> (World, Arc<Runtime>, Arc<RealWrites>, PathBuf) {
    let world = World::new(name);
    for n in 1..=2 {
        world.session(&id(n), T0 - u64::from(n) * HOUR_MS);
    }
    let memory = world.base.join("memory");
    std::fs::create_dir_all(&memory).expect("memory");
    std::fs::write(
        memory.join("MEMORY.md"),
        "- [Mine](mine.md) — the person's\n",
    )
    .expect("index");
    *world.parts.folders.lock().unwrap() = vec![MemoryFolder {
        id: "m1".into(),
        path: memory.to_string_lossy().into_owned(),
        ..MemoryFolder::default()
    }];
    let parts = Arc::new(RealWrites {
        step: Arc::clone(&world.parts),
        during_hold: Mutex::new(None),
        crash: Mutex::new(None),
    });
    let runtime = Arc::new(world.runtime_with(Arc::clone(&parts) as Arc<dyn Parts>));
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    check(&world, &runtime);
    assert_eq!(world.state().badge_count, 2);
    (world, runtime, parts, memory)
}

#[test]
fn a_second_keep_writes_over_the_index_atlass_first_left() {
    let (world, runtime, _, _) = real_write_world("keep-twice");
    let first = actions::keep(&runtime, &world.repo, Kind::BigOutput, "en").expect("A");
    actions::keep(&runtime, &world.repo, Kind::LongCall, "en").expect("B over A's index");
    actions::undo(&runtime, &world.repo, &first.keep_id).expect("undo A");
    actions::keep(&runtime, &world.repo, Kind::BigOutput, "en").expect("A over Undo's index");
}

#[test]
fn a_person_s_edit_between_two_keeps_still_refuses_the_second() {
    let (world, runtime, _, memory) = real_write_world("keep-edit-between");
    actions::keep(&runtime, &world.repo, Kind::BigOutput, "en").expect("A");
    let index = memory.join("MEMORY.md");
    let mut text = std::fs::read_to_string(&index).expect("index");
    text.push_str("- [Later](later.md) — written by hand\n");
    std::fs::write(&index, text).expect("edit");
    assert_eq!(
        actions::keep(&runtime, &world.repo, Kind::LongCall, "en"),
        Err(WriteError::ChangedSince)
    );
}

#[test]
fn a_check_that_read_the_index_before_a_keep_does_not_put_its_hash_back() {
    let (world, runtime, parts, _) = real_write_world("keep-during-hash");
    world.clock.advance(HOUR_MS);
    world.session(&id(3), world.clock.now_ms() - HOUR_MS);
    let during = Arc::clone(&runtime);
    let repo = world.repo.clone();
    *parts.during_hold.lock().unwrap() = Some(Box::new(move || {
        actions::keep(&during, &repo, Kind::BigOutput, "en").expect("A");
    }));
    assert!(started(&check_now_ends(&world, &runtime)));
    actions::keep(&runtime, &world.repo, Kind::LongCall, "en").expect("B after the check");
}

/// A Keep the app ends inside at `crash`.
fn keep_ending_at(world: &World, runtime: &Runtime, parts: &RealWrites, crash: Crash) {
    *parts.crash.lock().unwrap() = Some(crash);
    let ended = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        actions::keep(runtime, &world.repo, Kind::BigOutput, "en")
    }));
    assert!(ended.is_err(), "the app ended inside the Keep");
}

const PERSONS_INDEX: &str = "- [Mine](mine.md) — the person's\n";

#[test]
fn a_keep_the_app_ended_before_its_index_line_leaves_no_note_behind() {
    let (world, runtime, parts, memory) = real_write_world("crash-after-note");
    keep_ending_at(&world, &runtime, &parts, Crash::AfterNote);
    let note = memory.join(Kind::BigOutput.note_file());
    assert!(note.exists(), "the note was written");
    assert!(
        world
            .store()
            .ledger(&world.key())
            .expect("read")
            .keeps
            .is_empty()
    );

    world.clock.advance(MINUTE_MS);
    runtime.look();
    assert!(!note.exists(), "the next look takes the note away");
    assert_eq!(
        std::fs::read_to_string(memory.join("MEMORY.md")).expect("index"),
        PERSONS_INDEX
    );
    let state = world
        .store()
        .state(&world.key())
        .expect("read")
        .expect("state");
    assert!(state.pending_keep.is_none());
    assert!(
        world
            .store()
            .ledger(&world.key())
            .expect("read")
            .keeps
            .is_empty()
    );
    actions::keep(&runtime, &world.repo, Kind::BigOutput, "en").expect("Keep again");
}

#[test]
fn a_keep_the_app_ended_before_its_ledger_row_can_still_be_undone() {
    let (world, runtime, parts, memory) = real_write_world("crash-after-index");
    keep_ending_at(&world, &runtime, &parts, Crash::AfterIndex);
    let note = memory.join(Kind::BigOutput.note_file());
    assert!(note.exists());
    assert!(
        world
            .store()
            .ledger(&world.key())
            .expect("read")
            .keeps
            .is_empty()
    );

    check_now_ends(&world, &runtime);
    let ledger = world.store().ledger(&world.key()).expect("read");
    assert_eq!(ledger.keeps.len(), 1, "the next check completes the row");
    assert_eq!(ledger.keeps[0].kind, Kind::BigOutput);
    assert!(
        world
            .store()
            .state(&world.key())
            .expect("read")
            .is_some_and(|state| state.pending_keep.is_none())
    );
    actions::undo(&runtime, &world.repo, &ledger.keeps[0].keep_id).expect("undo");
    assert!(!note.exists());
    assert_eq!(
        std::fs::read_to_string(memory.join("MEMORY.md")).expect("index"),
        PERSONS_INDEX
    );
}

#[test]
fn deleting_history_after_an_ended_keep_leaves_no_note_behind() {
    let (world, runtime, parts, memory) = real_write_world("crash-then-delete");
    keep_ending_at(&world, &runtime, &parts, Crash::AfterNote);
    let note = memory.join(Kind::BigOutput.note_file());
    assert!(note.exists(), "the note was written");

    actions::delete_history(&runtime).expect("Delete");
    assert!(!note.exists(), "Delete settles the ended Keep first");
    assert_eq!(
        std::fs::read_to_string(memory.join("MEMORY.md")).expect("index"),
        PERSONS_INDEX
    );
    let state = world
        .store()
        .state(&world.key())
        .expect("read")
        .expect("state");
    assert!(state.pending_keep.is_none());
}

#[test]
fn forgetting_a_folder_after_an_ended_keep_leaves_no_note_behind() {
    let (world, runtime, parts, memory) = real_write_world("crash-then-forget");
    keep_ending_at(&world, &runtime, &parts, Crash::AfterNote);
    let note = memory.join(Kind::BigOutput.note_file());
    assert!(note.exists(), "the note was written");

    crate::harness_improve::runtime::forget_with(&runtime, &world.repo).expect("forget");
    assert!(!note.exists(), "forgetting settles the ended Keep first");
    assert_eq!(
        std::fs::read_to_string(memory.join("MEMORY.md")).expect("index"),
        PERSONS_INDEX
    );
    assert!(world.store().state(&world.key()).expect("read").is_none());
}

#[test]
fn a_held_kind_neither_shows_nor_keeps() {
    let world = World::new("held");
    for n in 1..=2 {
        world.session(&id(n), T0 - u64::from(n) * HOUR_MS);
    }
    *world.parts.folders.lock().unwrap() = vec![MemoryFolder {
        id: "m1".into(),
        path: world.base.join("memory").to_string_lossy().into_owned(),
        ..MemoryFolder::default()
    }];
    *world.parts.held.lock().unwrap() = vec![Kind::BigOutput];
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    check(&world, &runtime);
    assert_eq!(world.state().badge_count, 0);
    assert_eq!(
        actions::keep(&runtime, &world.repo, Kind::BigOutput, "en"),
        Err(WriteError::Held)
    );
}

#[test]
fn a_repository_with_no_memory_folder_says_so_and_writes_nothing() {
    let world = World::new("memory-none");
    for n in 1..=4 {
        world.session(&id(n), T0 - u64::from(n) * HOUR_MS);
    }
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    check(&world, &runtime);
    assert_eq!(
        actions::keep(&runtime, &world.repo, Kind::BigOutput, "en"),
        Err(WriteError::NoMemoryFolder)
    );
    assert!(world.parts.kept_over.lock().unwrap().is_empty());
}

/// Two checked sessions with a proposal, in a repository with the memory folders `ids`.
fn world_with_folders(name: &str, ids: &[&str], looked: Looked) -> (World, Runtime) {
    let world = World::new(name);
    for n in 1..=2 {
        world.session(&id(n), T0 - u64::from(n) * HOUR_MS);
    }
    has_folders(&world, ids);
    *world.parts.looked.lock().unwrap() = looked;
    let runtime = world.runtime();
    actions::notice_shown(&runtime, &world.repo).expect("notice");
    check(&world, &runtime);
    (world, runtime)
}

fn has_folders(world: &World, ids: &[&str]) {
    let folders = ids.iter().map(|id| MemoryFolder {
        id: (*id).into(),
        path: world.base.join(id).to_string_lossy().into_owned(),
        ..MemoryFolder::default()
    });
    *world.parts.folders.lock().unwrap() = folders.collect();
}

/// Presses Keep and says what it answered; nothing may be written.
#[track_caller]
fn refused(world: &World, runtime: &Runtime) -> WriteError {
    let answer = actions::keep(runtime, &world.repo, Kind::BigOutput, "en");
    assert!(
        world.parts.kept_over.lock().unwrap().is_empty(),
        "a folder the person was not shown got a note"
    );
    answer.expect_err("nothing was written")
}

#[test]
fn a_memory_folder_this_press_found_is_shown_and_written_on_the_next() {
    let (world, runtime) = world_with_folders("memory-made-later", &[], Looked::Everywhere);
    assert_eq!(refused(&world, &runtime), WriteError::NoMemoryFolder);

    has_folders(&world, &["m1"]);
    *world.parts.index_sha.lock().unwrap() = Some("ab".repeat(32));
    assert_eq!(refused(&world, &runtime), WriteError::MemoryFolderFound);
    let path = world.base.join("m1").to_string_lossy().into_owned();
    assert_eq!(world.state().read.memory_path, Some(path), "it is shown");

    actions::keep(&runtime, &world.repo, Kind::BigOutput, "en").expect("keep");
    assert_eq!(
        *world.parts.kept_over.lock().unwrap(),
        vec![Some("ab".repeat(32))]
    );
}

#[test]
fn another_folder_never_stands_in_for_the_one_the_person_chose() {
    let (world, runtime) = world_with_folders("memory-other", &["a", "b"], Looked::Everywhere);
    assert!(actions::choose_memory_folder(&runtime, &world.repo, "a"));
    has_folders(&world, &[]);
    check(&world, &runtime);
    has_folders(&world, &["b"]);
    for after in ["the press", "the next press"] {
        assert_eq!(refused(&world, &runtime), WriteError::Held, "{after}");
    }
    check(&world, &runtime);
    assert_eq!(refused(&world, &runtime), WriteError::Held, "a check");
    let state = world.state();
    assert_eq!(
        state.folder_question,
        Some(FolderQuestion::ChosenNotFound),
        "the person is asked"
    );
    assert_eq!(state.read.memory_path, None);

    assert!(actions::choose_memory_folder(&runtime, &world.repo, "b"));
    assert_eq!(world.state().folder_question, None);
    actions::keep(&runtime, &world.repo, Kind::BigOutput, "en").expect("keep");
}

#[test]
fn the_only_folder_found_waits_for_the_person_where_another_may_be() {
    for made in ["before the check", "after the check"] {
        let ids: &[&str] = if made == "before the check" {
            &["m1"]
        } else {
            &[]
        };
        let (world, runtime) = world_with_folders("memory-unread", ids, Looked::NotEverywhere);
        has_folders(&world, &["m1"]);
        assert_eq!(refused(&world, &runtime), WriteError::Held, "{made}");
        let question = world.state().folder_question;
        assert_eq!(question, Some(FolderQuestion::OthersUnread), "{made}");
        assert!(actions::choose_memory_folder(&runtime, &world.repo, "m1"));
        actions::keep(&runtime, &world.repo, Kind::BigOutput, "en").expect("keep");
    }
}

#[test]
fn several_folders_made_after_the_check_wait_for_the_person_s_choice() {
    let (world, runtime) = world_with_folders("memory-several-later", &[], Looked::Everywhere);
    has_folders(&world, &["m1", "m2"]);
    assert_eq!(refused(&world, &runtime), WriteError::Held);
    assert_eq!(world.state().memory_folders.len(), 2);
    assert_eq!(world.state().folder_question, Some(FolderQuestion::Several));
}

#[test]
fn the_only_folder_an_older_atlas_marked_in_place_of_the_chosen_one_gets_no_note() {
    let (world, runtime) = world_with_folders("memory-older-mark", &["b"], Looked::Everywhere);
    let store = world.store();
    let mut state = store.state(&world.key()).expect("read").expect("state");
    assert!(state.memory_folders[0].chosen);
    state.chosen_folder = Some("a".into());
    store.save_state(&world.key(), &mut state).expect("saved");
    assert_eq!(refused(&world, &runtime), WriteError::Held);
    let question = world.state().folder_question;
    assert_eq!(question, Some(FolderQuestion::ChosenNotFound));
}
