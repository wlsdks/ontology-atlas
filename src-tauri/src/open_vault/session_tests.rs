use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::{Receiver as Inbox, RecvTimeoutError, channel};
use std::time::Duration;

use confined_files::VaultRoot;
use open_folder::{Cancellation, FolderEvent, FolderMessage, PathBatch};

use super::changes::join;
use super::protocol::OpenVaultError;
use super::session::HeldFolders;

const WAIT: Duration = Duration::from_secs(20);

fn folder(notes: usize) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    fs::create_dir(dir.path().join("domains")).unwrap();
    for note in 0..notes {
        let text = format!("---\nkind: domain\ntitle: Domain {note}\n---\n\nIt holds {note}.\n");
        fs::write(dir.path().join(format!("domains/d{note}.md")), text).unwrap();
    }
    dir
}

fn root_of(dir: &Path) -> VaultRoot {
    VaultRoot::open(&dir.canonicalize().unwrap()).unwrap()
}

fn start(folders: &HeldFolders, window: &str, dir: &Path, open_id: u32) -> Inbox<FolderMessage> {
    let (sender, inbox) = channel();
    let receiver = move |message: FolderMessage| {
        let _ = sender.send(message);
    };
    let identity = folders.start(
        window,
        root_of(dir),
        open_id,
        Arc::new(Cancellation::default()),
        Box::new(receiver),
    );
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
    };
    join(
        &mut waiting,
        PathBatch {
            paths: vec!["b.md".into()],
            rescan: false,
        },
    );
    assert_eq!(waiting.paths, ["a.md", "b.md"]);
    assert!(!waiting.rescan);

    join(
        &mut waiting,
        PathBatch {
            paths: (0..10_000).map(|at| format!("n{at}.md")).collect(),
            rescan: false,
        },
    );
    assert!(waiting.rescan && waiting.paths.is_empty());

    let mut rescanned = PathBatch {
        paths: Vec::new(),
        rescan: true,
    };
    join(
        &mut rescanned,
        PathBatch {
            paths: vec!["c.md".into()],
            rescan: false,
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
    let root = dir.path().canonicalize().unwrap();
    folders.tell(
        &root,
        &PathBatch {
            paths: vec!["domains/d1.md".into()],
            rescan: false,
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
    folders.start(
        "main",
        root_of(dir.path()),
        3,
        Arc::new(Cancellation::default()),
        Box::new(receiver),
    );
    let opened = until(&inbox, is_ready);
    fs::write(
        dir.path().join("domains/d0.md"),
        "---\nkind: domain\ntitle: First\n---\n\nIt holds 0.\n",
    )
    .unwrap();
    folders.tell(
        &dir.path().canonicalize().unwrap(),
        &PathBatch {
            paths: vec!["domains/d0.md".into()],
            rescan: false,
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
    };
    fs::write(
        first.path().join("domains/d0.md"),
        "---\nkind: domain\ntitle: X\n---\n",
    )
    .unwrap();
    folders.tell(&first.path().canonicalize().unwrap(), &batch);
    assert!(is_silent(&before));
    assert!(is_silent(&after));

    folders.forget_window("main");
    fs::write(
        second.path().join("domains/d0.md"),
        "---\nkind: domain\ntitle: Y\n---\n",
    )
    .unwrap();
    folders.tell(&second.path().canonicalize().unwrap(), &batch);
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
        &shared.path().canonicalize().unwrap(),
        &PathBatch {
            paths: vec!["domains/d0.md".into()],
            rescan: false,
        },
    );
    assert_eq!(until(&one, is_changed).last().map(|m| m.open_id), Some(1));
    assert_eq!(until(&two, is_changed).last().map(|m| m.open_id), Some(2));
    assert!(is_silent(&three));
}
