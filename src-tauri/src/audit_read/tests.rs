use super::*;
#[test]
fn admission_is_atomic_and_retiring_work_keeps_its_slot() {
    let registry = Arc::new(Registry::default());
    let now = Instant::now();
    let ids: Vec<_> = (0..MAX_READERS)
        .map(|i| registry.prepare(&i.to_string(), now).unwrap())
        .collect();
    assert!(registry.prepare("overflow", now).is_err());
    let op = registry.take("0", &ids[0], now).unwrap();
    registry.cancel(Some("0"), Some(&ids[0]));
    assert!(registry.prepare("overflow", now).is_err());
    assert!(op.valid(now).is_err());
    drop(op);
    assert!(registry.prepare("overflow", now).is_ok());
    assert!(registry.take("wrong", &ids[1], now).is_err());
    assert!(registry.take("1", &ids[1], now).is_ok());
}
#[test]
fn idle_and_total_expiry_reclaim_capacity_without_sleep() {
    let registry = Arc::new(Registry::default());
    let now = Instant::now();
    let id = registry.prepare("a", now).unwrap();
    registry.expire(now + IDLE);
    assert!(registry.take("a", &id, now + IDLE).is_err());
    let id = registry.prepare("a", now).unwrap();
    registry
        .0
        .lock()
        .unwrap()
        .entries
        .get_mut(&id)
        .unwrap()
        .touched = (now + LIFETIME)
        .checked_sub(Duration::from_secs(1))
        .unwrap();
    registry.expire(now + LIFETIME);
    assert!(registry.0.lock().unwrap().entries.is_empty());
}
#[test]
fn concurrent_begins_never_exceed_the_aggregate_cap() {
    let registry = Arc::new(Registry::default());
    let barrier = Arc::new(std::sync::Barrier::new(16));
    let threads: Vec<_> = (0..16)
        .map(|i| {
            let registry = registry.clone();
            let barrier = barrier.clone();
            std::thread::spawn(move || {
                barrier.wait();
                registry.prepare(&i.to_string(), Instant::now()).is_ok()
            })
        })
        .collect();
    let admitted = threads
        .into_iter()
        .map(|thread| thread.join().unwrap())
        .filter(|admitted| *admitted)
        .count();
    assert_eq!(admitted, MAX_READERS);
    registry.cancel(None, None);
    assert!(registry.0.lock().unwrap().entries.is_empty());
}
#[cfg(unix)]
#[test]
fn generation_rejects_same_size_edits_and_replacement() {
    let path_temp = tempfile::tempdir().expect("a temporary folder");
    let path = path_temp.path().join("atlas-audit-generation");
    fs::write(&path, b"before").unwrap();
    let file = fs::File::open(&path).unwrap();
    let before = stamp(&file.metadata().unwrap()).unwrap();
    fs::write(&path, b"after!").unwrap();
    assert_ne!(before, stamp(&file.metadata().unwrap()).unwrap());
    fs::remove_file(&path).unwrap();
    fs::write(&path, b"before").unwrap();
    assert_ne!(before, stamp(&fs::metadata(&path).unwrap()).unwrap());
    fs::remove_file(path).unwrap();
}

#[cfg(any(unix, windows))]
struct Vault(crate::test_folder::TestFolder);
#[cfg(any(unix, windows))]
impl Vault {
    fn new() -> Self {
        let path = crate::test_folder::TestFolder::canonical("audit-read");
        fs::create_dir_all(path.join(".ontology-atlas")).unwrap();
        Self(path)
    }
    fn log(&self) -> PathBuf {
        // Joined part by part: a Windows verbatim path keeps `/` literally.
        self.0.join(".ontology-atlas").join("llm-audit.jsonl")
    }
    fn root(&self) -> &str {
        self.0.to_str().unwrap()
    }
}
#[cfg(any(unix, windows))]
#[test]
fn bounded_pulls_preserve_all_bytes_and_check_cursors() {
    let vault = Vault::new();
    let _grant = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&vault.0));
    let bytes = vec![b'a'; MAX_CHUNK * 3 + 17];
    fs::write(vault.log(), &bytes).unwrap();
    let mut session = Session::open(vault.root()).unwrap().unwrap();
    let mut actual = Vec::new();
    while session.cursor < session.initial.len {
        let part = session.pull(session.cursor).unwrap();
        assert!(part.len() <= MAX_CHUNK);
        assert!(part.capacity() <= MAX_CHUNK);
        actual.extend(part);
    }
    assert_eq!(actual, bytes);
    assert!(session.pull(0).is_err());
    session.validate().unwrap();
}
/// Unix renames a directory with an open file inside; Windows may refuse while
/// the reader holds the log, and then nothing changed for the reader to miss.
#[cfg(any(unix, windows))]
fn rename_unless_held(from: &std::path::Path, to: &std::path::Path) -> bool {
    let renamed = fs::rename(from, to);
    if cfg!(unix) {
        renamed.as_ref().unwrap();
    }
    renamed.is_ok()
}
/// Returns once a file written now gets another write time than the log has. Windows moves its file
/// clock about every 15 ms, and where the volume answers no change number, time alone tells.
#[cfg(any(unix, windows))]
fn wait_for_a_later_write_time(vault: &Vault) {
    let probe = vault.0.with_extension("clock");
    let written = fs::metadata(vault.log()).unwrap().modified().unwrap();
    for _ in 0..1_000 {
        fs::write(&probe, b"tick").unwrap();
        if fs::metadata(&probe).unwrap().modified().unwrap() != written {
            break;
        }
        std::thread::yield_now();
    }
    fs::remove_file(&probe).unwrap();
}
#[cfg(any(unix, windows))]
#[test]
fn changes_at_middle_and_eof_never_validate() {
    for action in [
        "append", "finalize", "replace", "truncate", "sidecar", "root",
    ] {
        let vault = Vault::new();
        let _grant = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&vault.0));
        fs::write(vault.log(), b"pending\n").unwrap();
        let mut session = Session::open(vault.root()).unwrap().unwrap();
        session.pull(0).unwrap();
        if session.initial.changed.1 == 0 {
            wait_for_a_later_write_time(&vault);
        }
        match action {
            "append" => {
                use std::io::Write;
                fs::OpenOptions::new()
                    .append(true)
                    .open(vault.log())
                    .unwrap()
                    .write_all(b"extra\n")
                    .unwrap();
            }
            "finalize" => fs::write(vault.log(), b"success\n").unwrap(),
            "replace" => {
                fs::rename(vault.log(), vault.0.join("old")).unwrap();
                fs::write(vault.log(), b"pending\n").unwrap();
            }
            "truncate" => fs::write(vault.log(), b"").unwrap(),
            "sidecar" => {
                if !rename_unless_held(&vault.0.join(".ontology-atlas"), &vault.0.join("old-dir")) {
                    session.validate().unwrap();
                    continue;
                }
                fs::create_dir(vault.0.join(".ontology-atlas")).unwrap();
                fs::rename(vault.0.join("old-dir").join("llm-audit.jsonl"), vault.log()).unwrap();
            }
            "root" => {
                let moved = vault.0.with_extension("moved");
                if !rename_unless_held(&vault.0, &moved) {
                    session.validate().unwrap();
                    continue;
                }
                fs::create_dir_all(vault.0.join(".ontology-atlas")).unwrap();
                fs::rename(
                    moved.join(".ontology-atlas").join("llm-audit.jsonl"),
                    vault.log(),
                )
                .unwrap();
                fs::remove_dir_all(moved).unwrap();
            }
            _ => unreachable!(),
        }
        assert_eq!(
            session.validate().err().as_deref(),
            Some(CHANGED),
            "{action}: opened with {:?}",
            session.initial
        );
    }
}
#[cfg(any(unix, windows))]
#[test]
fn only_confirmed_absence_is_empty_and_grant_revocation_invalidates() {
    let vault = Vault::new();
    let _grant = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&vault.0));
    assert!(Session::open(vault.root()).unwrap().is_none());
    fs::write(vault.log(), b"data").unwrap();
    let session = Session::open(vault.root()).unwrap().unwrap();
    let _revoked = crate::vault::grants::EnforcedScope::granting(&[]);
    assert!(session.validate().is_err());
}
#[cfg(unix)]
#[test]
fn links_and_fifo_are_rejected_without_touching_external_data() {
    use std::os::unix::fs::symlink;
    let vault = Vault::new();
    let _grant = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&vault.0));
    let outside = vault.0.join("outside");
    fs::write(&outside, b"untouched").unwrap();
    symlink(&outside, vault.log()).unwrap();
    assert!(Session::open(vault.root()).is_err());
    fs::remove_file(vault.log()).unwrap();
    fs::hard_link(&outside, vault.log()).unwrap();
    assert!(Session::open(vault.root()).is_err());
    fs::remove_file(vault.log()).unwrap();
    crate::directory_handles::make_fifo(&vault.log());
    assert!(Session::open(vault.root()).is_err());
    fs::remove_file(vault.log()).unwrap();
    assert_eq!(fs::read(outside).unwrap(), b"untouched");
    fs::remove_dir(vault.0.join(".ontology-atlas")).unwrap();
    symlink(&vault.0, vault.0.join(".ontology-atlas")).unwrap();
    assert!(Session::open(vault.root()).is_err());
}
#[cfg(unix)]
#[test]
fn reading_does_not_take_writer_lock_or_change_modes() {
    use std::os::unix::fs::PermissionsExt;
    let vault = Vault::new();
    let _grant = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&vault.0));
    fs::write(vault.log(), b"data").unwrap();
    let writer = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(vault.log())
        .unwrap();
    crate::directory_handles::try_lock_exclusive(&writer).unwrap();
    let mode = writer.metadata().unwrap().permissions().mode();
    let mut session = Session::open(vault.root()).unwrap().unwrap();
    assert_eq!(session.pull(0).unwrap(), b"data");
    assert_eq!(writer.metadata().unwrap().permissions().mode(), mode);
}

#[cfg(unix)]
#[test]
fn repeated_terminal_paths_close_descriptors_and_release_slots() {
    use std::os::fd::AsRawFd;
    let vault = Vault::new();
    let _grant = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&vault.0));
    fs::write(vault.log(), b"row\n").unwrap();
    let registry = Arc::new(Registry::default());
    let now = Instant::now();
    for cycle in 0..100 {
        let id = registry.prepare("owner", now).unwrap();
        let mut op = registry.take("owner", &id, now).unwrap();
        op.session = Session::open(vault.root()).unwrap();
        let fd = op.session.as_ref().unwrap().file.as_raw_fd();
        let original_id = identity(&op.session.as_ref().unwrap().file.metadata().unwrap());
        match cycle % 4 {
            0 => {
                registry.cancel(Some("owner"), Some(&id));
                assert!(registry.prepare("owner", now).is_err());
                assert!(op.restore(now).is_err());
            }
            1 => {
                op.restore(now).unwrap();
                registry.expire(now + IDLE);
            }
            2 => {
                let session = op.session.as_mut().unwrap();
                session.pull(0).unwrap();
                session.validate().unwrap();
                drop(op);
            }
            _ => {
                registry.expire(now + LIFETIME);
                assert!(op.valid(now + LIFETIME).is_err());
                assert!(registry.prepare("owner", now + LIFETIME).is_err());
                drop(op);
            }
        }
        assert!(registry.0.lock().unwrap().entries.is_empty());

        // `/dev/fd/N` names whatever descriptor N is now; a closed one names nothing.
        if let Ok(meta) = fs::metadata(format!("/dev/fd/{fd}")) {
            use std::os::unix::fs::MetadataExt;
            assert_ne!((meta.dev(), meta.ino()), original_id);
        }
    }
}

#[cfg(any(unix, windows))]
#[test]
fn missing_sources_revalidate_parent_identity_and_absence() {
    for mode in ["root", "sidecar", "created"] {
        let vault = Vault::new();
        let _grant = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&vault.0));
        if mode == "root" {
            fs::remove_dir(vault.0.join(".ontology-atlas")).unwrap();
        }
        let result = Session::open_checked(vault.root(), || {
            if mode == "root" {
                let previous = vault.0.with_extension("old");
                fs::rename(&vault.0, &previous).unwrap();
                fs::create_dir_all(vault.0.join(".ontology-atlas")).unwrap();
                fs::remove_dir(previous).unwrap();
            } else if mode == "sidecar" {
                fs::rename(vault.0.join(".ontology-atlas"), vault.0.join("old-sidecar")).unwrap();
                fs::create_dir(vault.0.join(".ontology-atlas")).unwrap();
            }
            fs::write(vault.log(), b"current\n").unwrap();
        });
        assert_eq!(result.err().as_deref(), Some(CHANGED), "{mode}");
        assert!(Session::open(vault.root()).unwrap().is_some());
    }
}

#[cfg(any(unix, windows))]
#[test]
fn staged_responses_outlive_reader_slots_without_an_aggregate_transport_claim() {
    use tauri::ipc::{InvokeResponseBody, IpcResponse};
    let vault = Vault::new();
    let _grant = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&vault.0));
    fs::write(vault.log(), vec![b'a'; MAX_CHUNK]).unwrap();
    let registry = Arc::new(Registry::default());
    let now = Instant::now();
    let mut responses = Vec::new();
    for _ in 0..=MAX_READERS {
        let id = registry.prepare("same-owner", now).unwrap();
        let mut op = registry.take("same-owner", &id, now).unwrap();
        op.session = Session::open(vault.root()).unwrap();
        let bytes = op.session.as_mut().unwrap().pull(0).unwrap();
        op.restore(now).unwrap();
        responses.push(tauri::ipc::Response::new(bytes));
        registry.cancel(Some("same-owner"), Some(&id));
        assert!(registry.0.lock().unwrap().entries.is_empty());
    }
    let delivered: usize = responses
        .into_iter()
        .map(|response| match response.body().unwrap() {
            InvokeResponseBody::Raw(bytes) => {
                assert!(bytes.len() <= MAX_CHUNK);
                bytes.len()
            }
            InvokeResponseBody::Json(_) => panic!("expected raw IPC body"),
        })
        .sum();
    assert_eq!(delivered, (MAX_READERS + 1) * MAX_CHUNK);
}

#[cfg(windows)]
#[test]
fn windows_rejects_links_and_junctions_without_touching_external_data() {
    let vault = Vault::new();
    let _grant = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&vault.0));
    let outside = vault.0.join("outside");
    fs::write(&outside, b"untouched").unwrap();
    std::os::windows::fs::symlink_file(&outside, vault.log())
        .expect("hosted Windows runners may create symlinks");
    assert!(Session::open(vault.root()).is_err(), "symlinked log");
    fs::remove_file(vault.log()).unwrap();
    fs::hard_link(&outside, vault.log()).unwrap();
    assert!(Session::open(vault.root()).is_err(), "hard-linked log");
    fs::remove_file(vault.log()).unwrap();
    assert_eq!(fs::read(&outside).unwrap(), b"untouched");

    let elsewhere = vault.0.join("elsewhere");
    fs::create_dir(&elsewhere).unwrap();
    fs::write(elsewhere.join("llm-audit.jsonl"), b"untouched").unwrap();
    fs::remove_dir(vault.0.join(".ontology-atlas")).unwrap();
    let made = std::process::Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(vault.0.join(".ontology-atlas"))
        .arg(&elsewhere)
        .output()
        .unwrap();
    assert!(made.status.success(), "{made:?}");
    assert!(Session::open(vault.root()).is_err(), "junctioned sidecar");
    fs::remove_dir(vault.0.join(".ontology-atlas")).unwrap();
    std::os::windows::fs::symlink_dir(&elsewhere, vault.0.join(".ontology-atlas"))
        .expect("hosted Windows runners may create symlinks");
    assert!(Session::open(vault.root()).is_err(), "symlinked sidecar");
    fs::remove_dir(vault.0.join(".ontology-atlas")).unwrap();
}

#[cfg(windows)]
#[test]
fn windows_reads_while_the_writer_holds_the_log_with_its_sharing() {
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::Storage::FileSystem::{FILE_SHARE_READ, FILE_SHARE_WRITE};
    let vault = Vault::new();
    let _grant = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&vault.0));
    fs::write(vault.log(), b"data").unwrap();
    // The audit writer's open: no delete sharing, so the log cannot move under it.
    let writer = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .open(vault.log())
        .unwrap();
    let mut session = Session::open(vault.root()).unwrap().unwrap();
    assert_eq!(session.pull(0).unwrap(), b"data");
    session.validate().unwrap();
    drop(writer);
}
