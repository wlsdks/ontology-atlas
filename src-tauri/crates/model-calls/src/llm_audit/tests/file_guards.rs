use super::*;
#[cfg(windows)]
use crate::llm_audit::log_file::open_audit_file;

/// `reserve` canonicalizes the vault first, so a junction above the log can only appear after that,
/// in a race. A path that still holds one stands in for that moment: before the log is opened the
/// folder is refused, and after it only the final-path check can tell.
#[cfg(windows)]
#[test]
fn windows_refuses_a_log_reached_through_an_ancestor_junction() {
    let ancestor = temp_vault("win-ancestor");
    let parent = confined_files::verbatim::canonicalize(&ancestor).unwrap();
    let real = parent.join("real");
    fs::create_dir(&real).unwrap();
    let through = parent.join("through");
    let made = std::process::Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(&through)
        .arg(&real)
        .output()
        .unwrap();
    assert!(made.status.success(), "{made:?}");

    let message = open_audit_file(&through, SHORT)
        .map(|_| ())
        .expect_err("a junction above the log must be refused");
    assert!(message.contains("audit-log-tampered"), "{message}");
    assert!(message.contains("replaced by a link"), "{message}");
    let leaked = fs::read(real.join(SIDECAR_DIR).join(AUDIT_FILE)).unwrap_or_default();
    assert!(leaked.is_empty(), "no audit bytes may be written");
    let (_, file) = open_audit_file(&real, SHORT).expect("the same folder by its real path opens");
    let message = ensure_open_log_is_at(&audit_log_path(&through), &file)
        .expect_err("the open log is not at the path through the junction");
    assert!(message.contains("resolves outside"), "{message}");
    drop(file);

    fs::remove_dir(&through).ok();
    fs::remove_dir_all(&parent).ok();
}

#[cfg(windows)]
#[test]
fn windows_refuses_a_junctioned_sidecar_without_writing_through_it() {
    let vault = temp_vault("win-junction");
    let outside = temp_vault("win-junction-target");
    let made = std::process::Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(vault.join(SIDECAR_DIR))
        .arg(&outside)
        .output()
        .unwrap();
    assert!(made.status.success(), "{made:?}");

    let result = reserve(&vault, verify_draft(), SHORT);

    assert!(result.is_err(), "a junction must be refused");
    let leaked = fs::read(outside.join(AUDIT_FILE)).unwrap_or_default();
    assert!(
        leaked.is_empty(),
        "no audit bytes may land outside the vault"
    );
    fs::remove_dir(vault.join(SIDECAR_DIR)).ok();
    fs::remove_dir_all(&vault).ok();
    fs::remove_dir_all(&outside).ok();
}

/// Reserves against a vault whose log or sidecar is a link into `outside`,
/// then proves the refusal names tampering and nothing was written there.
#[cfg(windows)]
fn assert_link_refused(vault: &Path, outside: &Path) {
    let message =
        reserve(vault, verify_draft(), SHORT).expect_err("a reparse point must be refused");
    assert!(message.contains("audit-log-tampered"), "{message}");
    let sentinel = outside.join(AUDIT_FILE);
    assert_eq!(fs::read(&sentinel).unwrap(), b"outside-sentinel\n");
}

#[cfg(windows)]
fn outside_with_sentinel(tag: &str) -> crate::test_folder::TestFolder {
    let outside = temp_vault(tag);
    fs::write(outside.join(AUDIT_FILE), b"outside-sentinel\n").unwrap();
    outside
}

#[cfg(windows)]
#[test]
fn windows_refuses_a_symlinked_log_without_touching_its_target() {
    let vault = temp_vault("win-log-symlink");
    let outside = outside_with_sentinel("win-log-symlink-target");
    fs::create_dir_all(vault.join(SIDECAR_DIR)).unwrap();
    std::os::windows::fs::symlink_file(outside.join(AUDIT_FILE), audit_log_path(&vault))
        .expect("hosted Windows runners may create symlinks");

    assert_link_refused(&vault, &outside);
    fs::remove_dir_all(&vault).ok();
    fs::remove_dir_all(&outside).ok();
}

#[cfg(windows)]
#[test]
fn windows_refuses_a_junction_in_place_of_the_log() {
    let vault = temp_vault("win-log-junction");
    let outside = outside_with_sentinel("win-log-junction-target");
    fs::create_dir_all(vault.join(SIDECAR_DIR)).unwrap();
    let made = std::process::Command::new("cmd")
        .args(["/C", "mklink", "/J"])
        .arg(audit_log_path(&vault))
        .arg(&outside)
        .output()
        .unwrap();
    assert!(made.status.success(), "{made:?}");

    assert_link_refused(&vault, &outside);
    fs::remove_dir(audit_log_path(&vault)).ok();
    fs::remove_dir_all(&vault).ok();
    fs::remove_dir_all(&outside).ok();
}

#[cfg(windows)]
#[test]
fn windows_refuses_a_symlinked_sidecar_without_touching_its_target() {
    let vault = temp_vault("win-sidecar-symlink");
    let outside = outside_with_sentinel("win-sidecar-symlink-target");
    std::os::windows::fs::symlink_dir(&outside, vault.join(SIDECAR_DIR))
        .expect("hosted Windows runners may create symlinks");

    assert_link_refused(&vault, &outside);
    fs::remove_dir(vault.join(SIDECAR_DIR)).ok();
    fs::remove_dir_all(&vault).ok();
    fs::remove_dir_all(&outside).ok();
}

/// A virus scanner or a sync client that reads the log and lets nobody write to it.
#[cfg(windows)]
fn read_by_a_scanner(vault: &Path) -> fs::File {
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::Storage::FileSystem::FILE_SHARE_READ;
    fs::OpenOptions::new()
        .read(true)
        .share_mode(FILE_SHARE_READ)
        .open(audit_log_path(vault))
        .unwrap()
}

#[cfg(windows)]
#[test]
fn windows_an_end_waits_for_a_scanner_that_reads_the_log() {
    let vault = temp_vault("win-scanner");
    let sent = reserve(&vault, verify_draft(), SHORT).unwrap();
    let scanner = read_by_a_scanner(&vault);
    let closed = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(100));
        drop(scanner);
    });
    record_end(sent, &ok_outcome(), END_WAIT).unwrap();
    closed.join().unwrap();
    let scanner = read_by_a_scanner(&vault);
    let refused = reserve(&vault, verify_draft(), Duration::from_millis(40)).unwrap_err();
    assert_eq!(refused, "audit-log-busy");
    drop(scanner);
}

#[cfg(windows)]
#[test]
fn windows_reading_the_log_is_not_blocked_while_a_line_is_added() {
    let vault = temp_vault("win-read");
    reserve(&vault, verify_draft(), SHORT).unwrap();
    let canonical = confined_files::verbatim::canonicalize(&vault).unwrap();
    let held = open_audit_file(&canonical, SHORT).unwrap();
    let read = fs::read_to_string(audit_log_path(&vault)).unwrap();
    assert_eq!(read.lines().count(), 1);
    drop(held);
}

#[cfg(unix)]
#[test]
fn reserve_refuses_a_symlinked_sidecar_without_touching_its_target() {
    use std::os::unix::fs::symlink;

    let vault = temp_vault("sidecar-symlink");
    let outside = temp_vault("sidecar-symlink-target");
    let outside_log = outside.join(AUDIT_FILE);
    fs::write(&outside_log, b"outside-sentinel\n").unwrap();
    symlink(&outside, vault.join(SIDECAR_DIR)).unwrap();

    let result = reserve(&vault, verify_draft(), SHORT);
    let outside_after = fs::read(&outside_log).unwrap();

    fs::remove_file(vault.join(SIDECAR_DIR)).ok();
    fs::remove_dir_all(&vault).ok();
    fs::remove_dir_all(&outside).ok();
    assert!(result.is_err(), "must not follow a sidecar link");
    assert_eq!(outside_after, b"outside-sentinel\n");
}

#[cfg(unix)]
#[test]
fn reserve_refuses_a_symlinked_log_without_touching_its_target() {
    use std::os::unix::fs::symlink;

    let vault = temp_vault("log-symlink");
    let outside = temp_vault("log-symlink-target");
    fs::create_dir(vault.join(SIDECAR_DIR)).unwrap();
    let outside_log = outside.join("sentinel.jsonl");
    fs::write(&outside_log, b"outside-sentinel\n").unwrap();
    symlink(&outside_log, audit_log_path(&vault)).unwrap();

    let result = reserve(&vault, verify_draft(), SHORT);
    let outside_after = fs::read(&outside_log).unwrap();

    fs::remove_file(audit_log_path(&vault)).ok();
    fs::remove_dir_all(&vault).ok();
    fs::remove_dir_all(&outside).ok();
    assert!(result.is_err(), "must not follow a log link");
    assert_eq!(outside_after, b"outside-sentinel\n");
}

#[cfg(any(unix, windows))]
#[test]
fn reserve_refuses_a_hard_linked_log_without_touching_its_target() {
    let vault = temp_vault("log-hardlink");
    let outside = temp_vault("log-hardlink-target");
    fs::create_dir(vault.join(SIDECAR_DIR)).unwrap();
    let outside_log = outside.join("sentinel.jsonl");
    fs::write(&outside_log, b"outside-sentinel\n").unwrap();
    fs::hard_link(&outside_log, audit_log_path(&vault)).unwrap();

    let result = reserve(&vault, verify_draft(), SHORT);
    let outside_after = fs::read(&outside_log).unwrap();

    fs::remove_file(audit_log_path(&vault)).ok();
    fs::remove_dir_all(&vault).ok();
    fs::remove_dir_all(&outside).ok();
    assert!(
        result.is_err(),
        "must not write a hard link as the audit file"
    );
    assert_eq!(outside_after, b"outside-sentinel\n");
}

#[cfg(unix)]
#[test]
fn reserve_restricts_an_existing_audit_file_to_owner_only() {
    use std::os::unix::fs::{MetadataExt, PermissionsExt};

    let vault = temp_vault("existing-permissions");
    fs::create_dir(vault.join(SIDECAR_DIR)).unwrap();
    let path = audit_log_path(&vault);
    fs::write(&path, b"").unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();

    let reservation = reserve(&vault, verify_draft(), SHORT).unwrap();
    let mode = fs::metadata(&path).unwrap().mode() & 0o777;
    drop(reservation);

    fs::remove_dir_all(&vault).ok();
    assert_eq!(
        mode, 0o600,
        "audit questions must not be readable by other accounts"
    );
}

#[cfg(unix)]
#[test]
fn an_end_refuses_a_replaced_log_path_without_touching_its_target() {
    use std::os::unix::fs::symlink;

    let vault = temp_vault("end-symlink");
    let outside = temp_vault("end-symlink-target");
    let reservation = reserve(&vault, verify_draft(), SHORT).unwrap();
    fs::remove_file(audit_log_path(&vault)).unwrap();
    let outside_log = outside.join("sentinel.jsonl");
    fs::write(&outside_log, b"outside-sentinel\n").unwrap();
    symlink(&outside_log, audit_log_path(&vault)).unwrap();

    let result = record_end(reservation, &ok_outcome(), END_WAIT);
    let outside_after = fs::read(&outside_log).unwrap();

    fs::remove_file(audit_log_path(&vault)).ok();
    fs::remove_dir_all(&vault).ok();
    fs::remove_dir_all(&outside).ok();
    assert!(
        result.is_err(),
        "must not follow a log path replaced while a request is under way"
    );
    assert_eq!(outside_after, b"outside-sentinel\n");
}

#[cfg(unix)]
#[test]
fn reserve_refuses_a_fifo_without_waiting_for_a_reader() {
    use std::sync::mpsc;
    use std::time::Duration;

    let vault = temp_vault("fifo-no-reader");
    fs::create_dir(vault.join(SIDECAR_DIR)).unwrap();
    let path = audit_log_path(&vault);
    confined_files::directory_handles::make_fifo(&path);

    let (tx, rx) = mpsc::channel();
    let thread_vault = vault.clone();
    std::thread::spawn(move || {
        tx.send(reserve(&thread_vault, verify_draft(), SHORT).map(|_| ()))
            .ok();
    });
    let result = rx
        .recv_timeout(Duration::from_secs(1))
        .expect("opening a FIFO as the audit file must not wait for a reader");

    fs::remove_file(&path).ok();
    fs::remove_dir_all(&vault).ok();
    assert!(result.is_err(), "a FIFO cannot be the audit file");
}

#[cfg(unix)]
#[test]
fn reserve_rejects_a_fifo_before_writing_audit_data() {
    let vault = temp_vault("fifo-reader");
    fs::create_dir(vault.join(SIDECAR_DIR)).unwrap();
    let path = audit_log_path(&vault);
    confined_files::directory_handles::make_fifo(&path);
    let mut reader = {
        use std::os::unix::fs::OpenOptionsExt;
        fs::OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_NONBLOCK)
            .open(&path)
            .unwrap()
    };

    let result = reserve(&vault, verify_draft(), SHORT);
    let mut leaked = Vec::new();
    // A parallel test's child between fork and exec can hold an inherited copy of
    // reserve's O_RDWR fd (the same inheritance the flock retry absorbs), so the
    // kernel may still see a writer and answer EAGAIN instead of EOF. Both mean
    // the FIFO is empty; bytes read before the error stay in `leaked`.
    match reader.read_to_end(&mut leaked) {
        Ok(_) => {}
        Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {}
        Err(err) => panic!("reading the FIFO failed: {err}"),
    }

    fs::remove_file(&path).ok();
    fs::remove_dir_all(&vault).ok();
    assert!(result.is_err(), "a FIFO cannot be the audit file");
    assert!(
        leaked.is_empty(),
        "must not write audit data before the regular-file check"
    );
}
