use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::{Receiver as Inbox, RecvTimeoutError, channel};
use std::time::Duration;

use confined_files::VaultRoot;
use open_folder::{Cancellation, FolderEvent, FolderMessage, PathBatch};

use super::changes::join;
use super::pool::{Pool, while_every_thread_is_busy};
use super::protocol::{OpenVaultError, OpenVaultIdentity};
use super::session::HeldFolders;

const WAIT: Duration = Duration::from_secs(20);

fn folder(notes: usize) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    fs::create_dir(dir.path().join("domains")).unwrap();
    for note in 0..notes {
        let text = format!(
            "---\nuid: 00000000-0000-4000-8000-{note:012}\nkind: domain\ntitle: Domain {note}\n---\n\nIt holds {note}.\n"
        );
        fs::write(dir.path().join(format!("domains/d{note}.md")), text).unwrap();
    }
    dir
}

fn root_of(dir: &Path) -> VaultRoot {
    granted_vault::GrantedVault::at(&confined_files::verbatim::canonicalize(dir).unwrap())
        .open()
        .unwrap()
}

fn start(folders: &HeldFolders, window: &str, dir: &Path, open_id: u32) -> Inbox<FolderMessage> {
    let (sender, inbox) = channel();
    let receiver = move |message: FolderMessage| {
        let _ = sender.send(message);
    };
    let identity = folders
        .start(
            window,
            root_of(dir),
            open_id,
            Arc::new(Cancellation::default()),
            Box::new(receiver),
        )
        .unwrap();
    assert_eq!((identity.open_id, identity.revision), (open_id, 1));
    inbox
}

/// Every message up to and including the first that `is_last` accepts.
fn until(
    inbox: &Inbox<FolderMessage>,
    is_last: impl Fn(&FolderEvent) -> bool,
) -> Vec<FolderMessage> {
    let mut messages = Vec::new();
    loop {
        let message = inbox.recv_timeout(WAIT).expect("a message");
        let is_done = is_last(&message.event);
        messages.push(message);
        if is_done {
            return messages;
        }
    }
}

fn is_ready(event: &FolderEvent) -> bool {
    matches!(event, FolderEvent::Ready)
}

fn is_changed(event: &FolderEvent) -> bool {
    matches!(event, FolderEvent::Changed(_))
}

fn is_silent(inbox: &Inbox<FolderMessage>) -> bool {
    matches!(
        inbox.recv_timeout(Duration::from_millis(300)),
        Err(RecvTimeoutError::Timeout | RecvTimeoutError::Disconnected)
    )
}

#[test]
fn a_batch_joined_to_one_waiting_keeps_both_and_past_the_cap_reads_the_folder_again() {
    let mut waiting = PathBatch {
        paths: vec!["a.md".into()],
        rescan: false,
        ..PathBatch::default()
    };
    join(
        &mut waiting,
        PathBatch {
            paths: vec!["b.md".into()],
            rescan: false,
            ..PathBatch::default()
        },
    );
    assert_eq!(waiting.paths, ["a.md", "b.md"]);
    assert!(!waiting.rescan);

    join(
        &mut waiting,
        PathBatch {
            paths: (0..10_000).map(|at| format!("n{at}.md")).collect(),
            rescan: false,
            ..PathBatch::default()
        },
    );
    assert!(waiting.rescan && waiting.paths.is_empty());

    let mut rescanned = PathBatch {
        paths: Vec::new(),
        rescan: true,
        ..PathBatch::default()
    };
    join(
        &mut rescanned,
        PathBatch {
            paths: vec!["c.md".into()],
            rescan: false,
            ..PathBatch::default()
        },
    );
    assert!(rescanned.rescan && rescanned.paths.is_empty());
}

#[test]
fn an_open_sends_its_rows_then_ready_and_a_save_after_it_moves_one_revision() {
    let dir = folder(3);
    let folders = HeldFolders::default();
    let inbox = start(&folders, "main", dir.path(), 7);
    let opened = until(&inbox, is_ready);
    assert!(
        opened
            .iter()
            .all(|message| (message.open_id, message.revision) == (7, 1))
    );
    assert!(
        opened
            .iter()
            .any(|message| matches!(message.event, FolderEvent::Rows(_)))
    );

    fs::write(
        dir.path().join("domains/d1.md"),
        "---\nkind: domain\ntitle: Renamed\n---\n\nIt holds 1.\n",
    )
    .unwrap();
    let root = confined_files::verbatim::canonicalize(dir.path()).unwrap();
    folders.tell(
        &root,
        &PathBatch {
            paths: vec!["domains/d1.md".into()],
            rescan: false,
            ..PathBatch::default()
        },
    );
    let changed = until(&inbox, is_changed);
    assert_eq!(changed.len(), 1, "{changed:?}");
    assert_eq!((changed[0].open_id, changed[0].revision), (7, 2));
}

#[test]
fn a_batch_told_while_the_open_still_runs_comes_after_ready_under_the_next_revision() {
    let dir = folder(2);
    let folders = HeldFolders::default();
    let (sender, inbox) = channel();
    let (release, gate) = channel::<()>();
    // The open is held at its last message, so the batch is told while its job runs.
    let receiver = move |message: FolderMessage| {
        let is_last = is_ready(&message.event);
        let _ = sender.send(message);
        if is_last {
            let _ = gate.recv_timeout(WAIT);
        }
    };
    folders
        .start(
            "main",
            root_of(dir.path()),
            3,
            Arc::new(Cancellation::default()),
            Box::new(receiver),
        )
        .unwrap();
    let opened = until(&inbox, is_ready);
    fs::write(
        dir.path().join("domains/d0.md"),
        "---\nkind: domain\ntitle: First\n---\n\nIt holds 0.\n",
    )
    .unwrap();
    folders.tell(
        &confined_files::verbatim::canonicalize(dir.path()).unwrap(),
        &PathBatch {
            paths: vec!["domains/d0.md".into()],
            rescan: false,
            ..PathBatch::default()
        },
    );
    assert!(is_silent(&inbox), "the batch waits for the open");
    release.send(()).unwrap();
    let changed = until(&inbox, is_changed);
    assert!(opened.iter().all(|message| message.revision == 1));
    assert_eq!(changed.len(), 1, "{changed:?}");
    assert_eq!(changed[0].revision, 2);
}

#[test]
fn a_resync_of_another_open_is_refused_and_of_this_one_sends_the_folder_again() {
    let dir = folder(2);
    let folders = HeldFolders::default();
    let inbox = start(&folders, "main", dir.path(), 5);
    until(&inbox, is_ready);

    assert_eq!(folders.resync("main", 4), Err(OpenVaultError::StaleOpen));
    assert_eq!(folders.resync("other", 5), Err(OpenVaultError::StaleOpen));
    assert!(is_silent(&inbox));

    folders.resync("main", 5).unwrap();
    let again = until(&inbox, is_ready);
    assert!(matches!(again[0].event, FolderEvent::Reset));
    assert!(again.iter().all(|message| message.revision == 2));
}

#[test]
fn a_window_that_opens_another_folder_or_goes_hears_nothing_more_of_the_one_before() {
    let (first, second) = (folder(2), folder(2));
    let folders = HeldFolders::default();
    let before = start(&folders, "main", first.path(), 1);
    until(&before, is_ready);
    let after = start(&folders, "main", second.path(), 2);
    until(&after, is_ready);

    let batch = PathBatch {
        paths: vec!["domains/d0.md".into()],
        rescan: false,
        ..PathBatch::default()
    };
    fs::write(
        first.path().join("domains/d0.md"),
        "---\nkind: domain\ntitle: X\n---\n",
    )
    .unwrap();
    folders.tell(
        &confined_files::verbatim::canonicalize(first.path()).unwrap(),
        &batch,
    );
    assert!(is_silent(&before));
    assert!(is_silent(&after));

    folders.forget_window("main");
    fs::write(
        second.path().join("domains/d0.md"),
        "---\nkind: domain\ntitle: Y\n---\n",
    )
    .unwrap();
    folders.tell(
        &confined_files::verbatim::canonicalize(second.path()).unwrap(),
        &batch,
    );
    assert!(is_silent(&after));
    assert_eq!(folders.resync("main", 2), Err(OpenVaultError::StaleOpen));
}

#[test]
fn a_save_reaches_every_window_that_holds_its_folder_and_no_other() {
    let (shared, other) = (folder(2), folder(2));
    let folders = HeldFolders::default();
    let one = start(&folders, "one", shared.path(), 1);
    let two = start(&folders, "two", shared.path(), 2);
    let three = start(&folders, "three", other.path(), 3);
    for inbox in [&one, &two, &three] {
        until(inbox, is_ready);
    }
    fs::write(
        shared.path().join("domains/d0.md"),
        "---\nkind: domain\ntitle: Z\n---\n",
    )
    .unwrap();
    folders.tell(
        &confined_files::verbatim::canonicalize(shared.path()).unwrap(),
        &PathBatch {
            paths: vec!["domains/d0.md".into()],
            rescan: false,
            ..PathBatch::default()
        },
    );
    assert_eq!(until(&one, is_changed).last().map(|m| m.open_id), Some(1));
    assert_eq!(until(&two, is_changed).last().map(|m| m.open_id), Some(2));
    assert!(is_silent(&three));
}

fn identity(open_id: u32, revision: u32) -> OpenVaultIdentity {
    OpenVaultIdentity { open_id, revision }
}

/// The held graph's hash, which only a folder read to its end has.
fn graph_held(
    folders: &HeldFolders,
    window: &str,
    at: OpenVaultIdentity,
) -> Result<String, OpenVaultError> {
    tauri::async_runtime::block_on(folders.ask(window, at, |folder| {
        let graph = folder
            .agent_graph()
            .map_err(|_| OpenVaultError::ReadFailed)?;
        Ok(graph.graph_hash().to_string())
    }))
}

#[test]
fn a_question_is_answered_from_the_revision_it_names_and_refused_for_any_other() {
    let dir = folder(3);
    let folders = HeldFolders::default();
    let inbox = start(&folders, "main", dir.path(), 4);
    // Asked before the read ends, it waits for it.
    let first = graph_held(&folders, "main", identity(4, 1)).unwrap();
    until(&inbox, is_ready);

    assert_eq!(
        graph_held(&folders, "main", identity(3, 1)),
        Err(OpenVaultError::StaleOpen)
    );
    assert_eq!(
        graph_held(&folders, "other", identity(4, 1)),
        Err(OpenVaultError::StaleOpen)
    );
    assert_eq!(
        graph_held(&folders, "main", identity(4, 2)),
        Err(OpenVaultError::StaleRevision)
    );

    fs::write(
        dir.path().join("domains/d2.md"),
        "---\nuid: 00000000-0000-4000-8000-000000000002\nkind: domain\ntitle: Moved on\n---\n",
    )
    .unwrap();
    folders.tell(
        &confined_files::verbatim::canonicalize(dir.path()).unwrap(),
        &PathBatch {
            paths: vec!["domains/d2.md".into()],
            rescan: false,
            ..PathBatch::default()
        },
    );
    // Asked after the batch, it is answered after it: the revision it names has gone.
    assert_eq!(
        graph_held(&folders, "main", identity(4, 1)),
        Err(OpenVaultError::StaleRevision)
    );
    until(&inbox, is_changed);
    assert_ne!(graph_held(&folders, "main", identity(4, 2)).unwrap(), first);
}

#[test]
fn a_question_that_panics_is_read_failed_and_the_folder_stays_held() {
    let dir = folder(2);
    let folders = HeldFolders::default();
    let inbox = start(&folders, "main", dir.path(), 9);
    until(&inbox, is_ready);
    let panicked: Result<(), OpenVaultError> =
        tauri::async_runtime::block_on(
            folders.ask("main", identity(9, 1), |_| panic!("a question that breaks")),
        );
    assert_eq!(panicked, Err(OpenVaultError::ReadFailed));
    assert!(is_silent(&inbox), "the open did not end");
    assert!(graph_held(&folders, "main", identity(9, 1)).is_ok());
}

#[test]
fn a_question_of_an_open_let_go_before_its_turn_is_stale_open() {
    let dir = folder(2);
    let folders = Arc::new(HeldFolders::default());
    let (sender, inbox) = channel();
    let (release, gate) = channel::<()>();
    let receiver = move |message: FolderMessage| {
        let is_last = is_ready(&message.event);
        let _ = sender.send(message);
        if is_last {
            let _ = gate.recv_timeout(WAIT);
        }
    };
    folders
        .start(
            "main",
            root_of(dir.path()),
            2,
            Arc::new(Cancellation::default()),
            Box::new(receiver),
        )
        .unwrap();
    until(&inbox, is_ready);
    let asking = Arc::clone(&folders);
    let asked = std::thread::spawn(move || graph_held(&asking, "main", identity(2, 1)));
    std::thread::sleep(Duration::from_millis(200));
    folders.forget_window("main");
    release.send(()).unwrap();
    assert_eq!(asked.join().unwrap(), Err(OpenVaultError::StaleOpen));
}

/// A save of the app's own moves the revision before `note_written` returns, and the watcher's echo
/// of the same bytes sends nothing.
#[test]
fn a_written_file_moves_the_revision_at_once_and_its_echo_sends_nothing() {
    let dir = folder(3);
    let folders = HeldFolders::default();
    let inbox = start(&folders, "main", dir.path(), 6);
    until(&inbox, is_ready);
    let root = confined_files::verbatim::canonicalize(dir.path()).unwrap();
    fs::write(
        dir.path().join("domains/d1.md"),
        "---\nuid: 00000000-0000-4000-8000-000000000001\nkind: domain\ntitle: Saved\n---\n",
    )
    .unwrap();
    let paths = vec!["domains/d1.md".to_string()];
    tauri::async_runtime::block_on(folders.note_written(&root, &paths));
    let changed = inbox
        .try_recv()
        .expect("the revision was sent before the save returned");
    assert!(is_changed(&changed.event), "{changed:?}");
    assert_eq!((changed.open_id, changed.revision), (6, 2));
    assert_eq!(own_writes(&changed.event), ["domains/d1"]);

    folders.tell(
        &root,
        &PathBatch {
            paths,
            rescan: false,
            ..PathBatch::default()
        },
    );
    assert!(is_silent(&inbox), "the watcher's echo changed nothing");
    assert_eq!(
        graph_held(&folders, "main", identity(6, 2)).map(|_| ()),
        Ok(()),
        "the echo made no revision"
    );
}

#[test]
fn a_write_under_a_folder_no_window_holds_returns_at_once() {
    let dir = folder(1);
    let folders = HeldFolders::default();
    tauri::async_runtime::block_on(folders.note_written(
        &confined_files::verbatim::canonicalize(dir.path()).unwrap(),
        &["domains/d0.md".into()],
    ));
}

/// The bundled example is sent as bytes and held as a folder on disk is: its rows, `ready`, and the
/// names its searches read; it is held in memory and let go with the window's open.
#[test]
fn a_folder_sent_as_bytes_is_held_in_memory_and_let_go_with_its_open() {
    use base64::Engine;
    use base64::engine::general_purpose::STANDARD;
    use open_folder::{SentFile, SentFolder};

    let files: Vec<SentFile> = (0..3)
        .map(|note| SentFile {
            relative_path: format!("domains/d{note}.md"),
            mtime_ms: 1_765_000_000_000,
            bytes: Some(STANDARD.encode(format!(
                "---\nuid: 00000000-0000-4000-8000-{note:012}\nkind: domain\ntitle: Sent {note}\n---\n"
            ))),
        })
        .collect();
    let sent = SentFolder::new(&files).unwrap();
    let held = sent.root().path().to_path_buf();
    assert!(
        held.starts_with(confined_files::MEMORY_ROOT),
        "nothing is written to disk"
    );
    let folders = HeldFolders::default();
    let (sender, inbox) = channel();
    let identity = folders
        .start_sent(
            "main",
            sent,
            8,
            Arc::new(Cancellation::default()),
            Box::new(move |message: FolderMessage| {
                let _ = sender.send(message);
            }),
        )
        .unwrap();
    assert_eq!((identity.open_id, identity.revision), (8, 1));
    let opened = until(&inbox, is_ready);
    assert!(
        opened
            .iter()
            .any(|message| matches!(message.event, FolderEvent::Rows(_)))
    );
    assert!(graph_held(&folders, "main", identity).is_ok());
    assert!(VaultRoot::open(&held).is_ok());

    folders.forget_window("main");
    let gone = (0..100).any(|_| {
        std::thread::sleep(Duration::from_millis(20));
        VaultRoot::open(&held).is_err()
    });
    assert!(gone, "the held folder outlived its open");

    let refused = SentFolder::new(&[SentFile {
        relative_path: "../outside.md".into(),
        mtime_ms: 0,
        bytes: Some(String::new()),
    }]);
    assert!(refused.is_err());
}

/// Opens `dir` keeping rows, waits for ready and answers with every row the folder holds.
fn notes_kept(dir: &Path, open_id: u32) -> Vec<open_folder::DocumentRow> {
    let folders = HeldFolders::default();
    let (sender, inbox) = channel();
    folders
        .start_keeping_rows(
            "main",
            root_of(dir),
            open_id,
            Arc::new(Cancellation::default()),
            Box::new(move |message: FolderMessage| {
                let _ = sender.send(message);
            }),
        )
        .unwrap();
    until(&inbox, is_ready);
    tauri::async_runtime::block_on(folders.ask("main", identity(open_id, 1), |folder| {
        Ok(folder.notes().iter().map(|row| (**row).clone()).collect())
    }))
    .unwrap()
}

#[test]
fn a_reopen_takes_the_rows_the_index_kept_and_holds_what_a_read_holds() {
    let dir = test_folder::TestFolder::indexed("kept-rows");
    let written = folder(4);
    fs::rename(written.path().join("domains"), dir.join("domains")).unwrap();
    for note in 0..4 {
        fs::File::options()
            .write(true)
            .open(dir.join(format!("domains/d{note}.md")))
            .and_then(|file| {
                file.set_modified(std::time::UNIX_EPOCH + Duration::from_secs(1_750_000_000))
            })
            .unwrap();
    }
    let paths: Vec<String> = (0..4).map(|note| format!("domains/d{note}.md")).collect();
    let hits = || {
        vault_index::rows::lookup(&dir, open_folder::ROWS_NAMESPACE, &paths)
            .unwrap()
            .iter()
            .filter(|found| matches!(found, vault_index::rows::Found::Hit(_)))
            .count()
    };
    assert_eq!(hits(), 0);
    let read = notes_kept(&dir, 1);
    assert_eq!(hits(), 4, "the open kept every note's row");
    assert_eq!(notes_kept(&dir, 2), read);
}

/// Every row of the second open is kept already, so it only names the notes still listed; the
/// index is deleted as it reports ready, before that.
#[test]
fn an_index_deleted_during_an_open_stays_deleted() {
    let dir = test_folder::TestFolder::indexed("deleted-during-open");
    let written = folder(4);
    fs::rename(written.path().join("domains"), dir.join("domains")).unwrap();
    for note in 0..4 {
        fs::File::options()
            .write(true)
            .open(dir.join(format!("domains/d{note}.md")))
            .and_then(|file| {
                file.set_modified(std::time::UNIX_EPOCH + Duration::from_secs(1_750_000_000))
            })
            .unwrap();
    }
    notes_kept(&dir, 1);
    let rows_file = vault_index::index_dir(&confined_files::verbatim::canonicalize(&dir).unwrap())
        .unwrap()
        .join("rows.sqlite");
    assert!(rows_file.exists());

    let folders = HeldFolders::default();
    let root = dir.to_path_buf();
    folders
        .start_keeping_rows(
            "main",
            root_of(&dir),
            2,
            Arc::new(Cancellation::default()),
            Box::new(move |message: FolderMessage| {
                if is_ready(&message.event) {
                    vault_index::delete(Some(&root)).unwrap();
                }
            }),
        )
        .unwrap();
    // Asked behind the open, it is answered once the open kept what it keeps.
    graph_held(&folders, "main", identity(2, 1)).unwrap();
    assert!(!rows_file.exists());
}

#[test]
fn a_message_of_an_open_let_go_is_not_sent_even_after_a_wait_for_its_page() {
    use super::parts_in_flight::PartsInFlight;
    use super::session::send_paced;

    let sent = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let counted = Arc::clone(&sent);
    let page = tauri::ipc::Channel::new(move |_| {
        counted.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        Ok(())
    });
    let rows = || FolderMessage {
        open_id: 1,
        revision: 1,
        event: FolderEvent::Rows(open_folder::RowsPart {
            part: 1,
            parts: 1,
            rows: open_folder::RowChanges::default(),
        }),
    };
    let (flight, cancellation) = (PartsInFlight::default(), Arc::new(Cancellation::default()));
    for _ in 0..2 {
        send_paced(&page, &flight, &cancellation, rows());
    }
    assert_eq!(sent.load(std::sync::atomic::Ordering::SeqCst), 2);
    // The third waits for the page, and the open is let go meanwhile.
    let letting_go = Arc::clone(&cancellation);
    let window = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(100));
        letting_go.cancel();
    });
    send_paced(&page, &flight, &cancellation, rows());
    window.join().unwrap();
    send_paced(
        &page,
        &flight,
        &cancellation,
        FolderMessage {
            open_id: 1,
            revision: 1,
            event: FolderEvent::Ready,
        },
    );
    assert_eq!(sent.load(std::sync::atomic::Ordering::SeqCst), 2);
}

/// The window asked for a slow folder, then for another that opened first: the slow one, done
/// later, is refused, and the window keeps the folder it asked for last.
#[test]
fn an_older_open_that_took_longer_never_replaces_a_newer_one() {
    use super::OpenVaults;

    let dir = folder(2);
    let (opens, folders) = (
        Arc::new(OpenVaults::default()),
        Arc::new(HeldFolders::default()),
    );
    let (reading, is_reading) = channel();
    let (slow_done, slow) = channel::<()>();
    let older = {
        let (opens, folders) = (Arc::clone(&opens), Arc::clone(&folders));
        std::thread::spawn(move || {
            tauri::async_runtime::block_on(folders.in_turn(&opens, "main", async move {
                reading.send(()).unwrap();
                let _ = slow.recv_timeout(WAIT);
                Ok(())
            }))
        })
    };
    is_reading.recv_timeout(WAIT).unwrap();
    let (newer, ()) =
        tauri::async_runtime::block_on(folders.in_turn(&opens, "main", async { Ok(()) })).unwrap();
    slow_done.send(()).unwrap();
    let older = older.join().unwrap();
    assert_eq!(older.map(|_| ()), Err(OpenVaultError::StaleOpen));

    let inbox = start(&folders, "main", dir.path(), newer);
    until(&inbox, is_ready);
    let late = folders.start(
        "main",
        root_of(dir.path()),
        newer - 1,
        Arc::new(Cancellation::default()),
        Box::new(|_: FolderMessage| {}),
    );
    assert_eq!(late, Err(OpenVaultError::StaleOpen));
    assert!(graph_held(&folders, "main", identity(newer, 1)).is_ok());
}

/// The notes a change names as the app's own saves.
fn own_writes(event: &FolderEvent) -> Vec<String> {
    match event {
        FolderEvent::Changed(part) => part
            .rows
            .own_writes
            .iter()
            .map(ToString::to_string)
            .collect(),
        _ => panic!("a change, not {event:?}"),
    }
}

fn retitle(dir: &Path, note: usize, title: &str) {
    let text = format!(
        "---\nuid: 00000000-0000-4000-8000-{note:012}\nkind: domain\ntitle: {title}\n---\n"
    );
    fs::write(dir.join(format!("domains/d{note}.md")), text).unwrap();
}

/// A save the watcher told first, then noted as the app's own with another note's change: the
/// revision names no own write, since a mark for it would hide the next change from outside.
#[test]
fn a_revision_names_as_own_only_the_saves_it_brings() {
    let dir = folder(3);
    let folders = HeldFolders::default();
    let inbox = start(&folders, "main", dir.path(), 1);
    until(&inbox, is_ready);
    let root = confined_files::verbatim::canonicalize(dir.path()).unwrap();
    let told = |note: usize| PathBatch {
        paths: vec![format!("domains/d{note}.md")],
        ..PathBatch::default()
    };

    retitle(dir.path(), 0, "Saved here");
    folders.tell(&root, &told(0));
    let first = until(&inbox, is_changed);
    assert!(own_writes(&first[0].event).is_empty());

    retitle(dir.path(), 1, "Saved elsewhere");
    let mut both = told(1);
    join(
        &mut both,
        PathBatch {
            own_writes: told(0).paths,
            ..told(0)
        },
    );
    folders.tell(&root, &both);
    let second = until(&inbox, is_changed);
    assert!(own_writes(&second[0].event).is_empty(), "{second:?}");
}

/// A save in the clock tick of the version before it, which Windows' clock makes common: the time
/// is the same and the note is still named as the app's own.
#[test]
fn a_save_at_the_time_of_the_version_held_is_still_named_as_own() {
    let dir = folder(1);
    let note = dir.path().join("domains/d0.md");
    let held_time = fs::metadata(&note).unwrap().modified().unwrap();
    let folders = HeldFolders::default();
    let inbox = start(&folders, "main", dir.path(), 1);
    until(&inbox, is_ready);
    let root = confined_files::verbatim::canonicalize(dir.path()).unwrap();

    retitle(dir.path(), 0, "Saved in the same tick");
    let file = fs::File::options().write(true).open(&note).unwrap();
    file.set_modified(held_time).unwrap();
    drop(file);
    tauri::async_runtime::block_on(folders.note_written(&root, &["domains/d0.md".into()]));
    assert_eq!(own_writes(&inbox.try_recv().unwrap().event), ["domains/d0"]);
}

/// Questions hold the read pool while they work, however many a screen asks; a save is applied on
/// threads of its own.
#[test]
fn a_save_is_applied_while_questions_hold_every_read_thread() {
    let dir = folder(1);
    let folders = HeldFolders::default();
    let inbox = start(&folders, "main", dir.path(), 1);
    until(&inbox, is_ready);
    let root = confined_files::verbatim::canonicalize(dir.path()).unwrap();
    let changed = while_every_thread_is_busy(Pool::Read, || {
        retitle(dir.path(), 0, "Saved under a long question");
        let batch = PathBatch {
            paths: vec!["domains/d0.md".into()],
            ..PathBatch::default()
        };
        folders.tell(&root, &batch);
        until(&inbox, is_changed)
    });
    assert_eq!(changed.len(), 1);
}

/// No watcher told these: one edit made right after the open, and one in the same minute as a
/// save of the app's own. Each check sends the one change; a check of a folder as held is silent.
#[test]
fn a_check_sends_the_changes_the_watcher_never_told() {
    let dir = folder(3);
    let folders = HeldFolders::default();
    let inbox = start(&folders, "main", dir.path(), 1);
    until(&inbox, is_ready);
    let check = || tauri::async_runtime::block_on(folders.check("main", 1));

    retitle(dir.path(), 2, "Edited at once");
    assert_eq!(check(), Ok(2));
    let changed = inbox.try_recv().expect("sent before the check answered");
    assert!(is_changed(&changed.event), "{changed:?}");
    assert!(own_writes(&changed.event).is_empty());

    retitle(dir.path(), 0, "Saved here");
    let root = confined_files::verbatim::canonicalize(dir.path()).unwrap();
    tauri::async_runtime::block_on(folders.note_written(&root, &["domains/d0.md".into()]));
    assert_eq!(own_writes(&inbox.try_recv().unwrap().event), ["domains/d0"]);
    retitle(dir.path(), 1, "Edited beside the save");
    assert_eq!(check(), Ok(4));
    let changed = inbox.try_recv().expect("the edit beside the save");
    assert!(
        serde_json::to_string(&changed)
            .unwrap()
            .contains("Edited beside the save")
    );

    assert_eq!(check(), Ok(4));
    assert!(is_silent(&inbox), "nothing changed since");
    assert_eq!(
        tauri::async_runtime::block_on(folders.check("main", 7)),
        Err(OpenVaultError::StaleOpen)
    );
}
