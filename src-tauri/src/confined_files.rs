//! Files under a granted root, opened through directory handles that never follow a link: each
//! component is opened with `openat(O_NOFOLLOW)`, so a parent swapped for a symlink after it was
//! inspected cannot redirect a write. Other platforms use the checked-path functions of
//! `vault::scope`.

use std::fs;
use std::io::Write;
use std::path::Path;

fn unix_name(value: &std::ffi::OsStr) -> Result<std::ffi::CString, String> {
    use std::os::unix::ffi::OsStrExt;

    std::ffi::CString::new(value.as_bytes())
        .map_err(|_| String::from("agent config path contains an unsupported NUL byte"))
}

/// Opens each component with `openat(O_NOFOLLOW)` from `/`, or a parent swapped to
/// a link after inspection would redirect the write.
pub(crate) fn open_absolute_directory_no_follow(path: &Path) -> Result<fs::File, String> {
    use crate::directory_handles::{FolderOpening, WalkError, open_folder_no_follow};

    open_folder_no_follow(path, FolderOpening::Listable).map_err(|error| match error {
        WalkError::NotAbsolute => String::from("native write root must be absolute"),
        WalkError::UnsupportedComponent => {
            String::from("native write root contains an unsupported path component")
        }
        WalkError::Root(error) => format!("could not open filesystem root safely: {error}"),
        WalkError::Folder { error, .. } => format!(
            "could not open {} without following links: {error}",
            path.display()
        ),
    })
}

#[expect(
    clippy::unnecessary_debug_formatting,
    reason = "the quoted form keeps spaces and odd bytes in the path visible"
)]
pub(crate) fn open_or_create_relative_directory(
    root: &fs::File,
    relative_path: &Path,
    create_mode: libc::mode_t,
) -> Result<fs::File, String> {
    use crate::directory_handles::{FolderOpening, open_folder_at};

    let mut current = root
        .try_clone()
        .map_err(|error| format!("could not clone root directory handle: {error}"))?;
    for component in relative_path.components() {
        let std::path::Component::Normal(part) = component else {
            return Err(String::from(
                "directory target must be a normal relative path",
            ));
        };
        let name = unix_name(part)?;
        match rustix::fs::mkdirat(
            &current,
            name.as_c_str(),
            rustix::fs::Mode::from_bits_truncate(create_mode),
        ) {
            Ok(()) | Err(rustix::io::Errno::EXIST) => {}
            Err(error) => {
                return Err(format!(
                    "could not create target directory {:?}: {}",
                    part,
                    std::io::Error::from(error)
                ));
            }
        }
        current = open_folder_at(&current, name.as_c_str(), FolderOpening::Listable).map_err(
            |(_, error)| {
                format!("target directory {part:?} is a link or is not a directory: {error}")
            },
        )?;
    }

    Ok(current)
}

pub(crate) fn open_relative_directory(
    root: &fs::File,
    relative_path: &Path,
) -> Result<Option<fs::File>, String> {
    use crate::directory_handles::{FolderOpening, Refusal, open_folder_at};

    let mut current = root.try_clone().map_err(|error| error.to_string())?;
    for component in relative_path.components() {
        let std::path::Component::Normal(part) = component else {
            return Err(String::from(
                "directory target must be a normal relative path",
            ));
        };
        let name = unix_name(part)?;
        current = match open_folder_at(&current, name.as_c_str(), FolderOpening::Listable) {
            Ok(folder) => folder,
            Err((Refusal::Missing, _)) => return Ok(None),
            Err((_, error)) => return Err(error.to_string()),
        };
    }
    Ok(Some(current))
}

/// Missing folders are created from the open parent FD, not the path string.
pub(crate) fn open_entry_parent(
    config_root: &fs::File,
    relative_path: &str,
) -> Result<(fs::File, std::ffi::CString), String> {
    let target = Path::new(relative_path);
    if !target.is_relative() {
        return Err(String::from("agent config target must be relative"));
    }
    let file_name = target
        .file_name()
        .ok_or_else(|| String::from("agent config target has no file name"))?;
    let parent = target.parent().unwrap_or_else(|| Path::new(""));
    let parent = open_or_create_relative_directory(config_root, parent, 0o700)?;
    Ok((parent, unix_name(file_name)?))
}

/// Replaces only the name via `renameat`, so a hardlinked target's inode is not truncated.
fn ensure_private_temporary(file: &fs::File, stage: &str) -> std::io::Result<()> {
    use std::os::unix::fs::MetadataExt;

    let metadata = file.metadata()?;
    if !metadata.is_file() || metadata.nlink() != 1 {
        return Err(std::io::Error::other(format!(
            "private temporary file was linked {stage}"
        )));
    }
    Ok(())
}

pub(crate) fn read_entry_text(
    parent: &fs::File,
    file_name: &std::ffi::CStr,
) -> Result<Option<String>, String> {
    use crate::directory_handles::{Refusal, open_file_at};
    use std::io::Read;

    let file = match open_file_at(parent, file_name) {
        Ok(file) => file,
        Err((Refusal::Missing, _)) => return Ok(None),
        Err((_, error)) => return Err(error.to_string()),
    };
    let metadata = file.metadata().map_err(|error| error.to_string())?;
    if !metadata.is_file() {
        return Err(String::from(
            "collection preferences target is not a regular file",
        ));
    }
    if metadata.len() > 1024 * 1024 {
        return Err(String::from(
            "collection preferences exceed the 1 MiB limit",
        ));
    }
    let mut text = String::new();
    file.take(1024 * 1024 + 1)
        .read_to_string(&mut text)
        .map_err(|error| error.to_string())?;
    if text.len() > 1024 * 1024 {
        return Err(String::from(
            "collection preferences exceed the 1 MiB limit",
        ));
    }
    Ok(Some(text))
}

/// Creates `file_name` and never replaces an entry another writer created first; `false` when there
/// was one.
#[cfg(unix)]
pub(crate) fn create_entry_atomically(
    parent: &fs::File,
    file_name: &std::ffi::CStr,
    contents: &str,
    create_mode: libc::mode_t,
) -> Result<bool, String> {
    let published = create_first_free_entry_with(
        parent,
        std::iter::once(file_name.to_owned()),
        create_mode,
        |file| file.write_all(contents.as_bytes()),
    )?;
    Ok(published.is_some())
}

/// Fills one private temporary, then moves it to the first of `names` still free. The move never
/// replaces an entry, so a name another writer took first is passed over. `None` when every name was
/// taken, and the temporary is then removed.
#[cfg(unix)]
pub(crate) fn create_first_free_entry_with<T>(
    parent: &fs::File,
    names: impl IntoIterator<Item = std::ffi::CString>,
    create_mode: libc::mode_t,
    fill: impl FnOnce(&mut fs::File) -> std::io::Result<T>,
) -> Result<Option<(T, std::ffi::CString)>, String> {
    use crate::directory_handles::{create_new_file_at, move_new_at, remove_file_at};

    static SEQUENCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_nanos();
    let mut created = None;
    for _ in 0..64 {
        let sequence = SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let name = std::ffi::CString::new(::confined_files::create_temporary_name(
            std::process::id(),
            nonce,
            sequence,
        ))
        .map_err(|error| error.to_string())?;
        match create_new_file_at(parent, name.as_c_str(), create_mode) {
            Ok(temporary) => {
                created = Some((name, temporary));
                break;
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error.to_string()),
        }
    }
    let (name, mut temporary) = created.ok_or_else(|| {
        String::from("could not reserve a private temporary name for file creation")
    })?;
    let result = (|| -> std::io::Result<Option<(T, std::ffi::CString)>> {
        ensure_private_temporary(&temporary, "before writing")?;
        let filled = fill(&mut temporary)?;
        temporary.sync_all()?;
        ensure_private_temporary(&temporary, "before commit")?;
        for file_name in names {
            match move_new_at(parent, &name, &file_name) {
                Ok(()) => return Ok(Some((filled, file_name))),
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
                Err(error) => return Err(error),
            }
        }
        Ok(None)
    })();
    // The destination is never cleanup collateral, including after publication.
    let cleaned = match result {
        Ok(Some(_)) => Ok(()),
        _ => remove_file_at(parent, &name),
    };
    let published = result.map_err(|error| error.to_string())?;
    cleaned.map_err(|error| format!("could not clean the private creation temporary: {error}"))?;
    if published.is_some() {
        flush_folder_after_publish(parent, "a created file");
    }
    Ok(published)
}

/// The new name is already published when the folder is flushed, so a failure here is logged and
/// the write still succeeds; reporting it would tell the person a save failed that landed.
fn flush_folder_after_publish(parent: &fs::File, what: &str) {
    if let Err(error) = parent.sync_all() {
        log::warn!("wrote {what} but could not flush its folder: {error}");
    }
}

/// Not `fs::write`: the open parent FD, `O_NOFOLLOW` and atomic rename are the protections.
/// `before_publish` runs right before the rename and refuses a name that no longer holds what the
/// write was made from. For a name that must be free use [`publish_entry_with_guard`], since another
/// writer can still take it between that check and a replacing rename. Windows uses `resolve_write_target_inside` in `library/source_copy.rs`.
pub(crate) fn write_entry_atomically_with_guard<T>(
    parent: &fs::File,
    file_name: &std::ffi::CStr,
    create_mode: libc::mode_t,
    fill: impl FnOnce(&mut fs::File) -> std::io::Result<T>,
    before_publish: impl FnOnce() -> std::io::Result<()>,
) -> Result<T, String> {
    publish_entry_with_guard(
        parent,
        file_name,
        create_mode,
        fill,
        before_publish,
        |temporary| Ok(rustix::fs::renameat(parent, temporary, parent, file_name)?),
    )
}

/// [`write_entry_atomically_with_guard`] where `publish` gives the filled temporary its name.
pub(crate) fn publish_entry_with_guard<T>(
    parent: &fs::File,
    file_name: &std::ffi::CStr,
    create_mode: libc::mode_t,
    fill: impl FnOnce(&mut fs::File) -> std::io::Result<T>,
    before_publish: impl FnOnce() -> std::io::Result<()>,
    publish: impl FnOnce(&std::ffi::CStr) -> std::io::Result<()>,
) -> Result<T, String> {
    use crate::directory_handles::{create_new_file_at, remove_file_at};

    static TEMP_SEQUENCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_nanos();
    let printable_name = file_name.to_string_lossy();
    let mut created = None;

    for _ in 0..64 {
        let sequence = TEMP_SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        // Cannot fail for a `&CStr` name, but stays an error: a panic on the macOS main
        // thread aborts the app.
        // Shortened when the file's own name is long, so a name near 255 bytes still gets one.
        let Ok(temporary_name) = std::ffi::CString::new(::confined_files::atomic_temporary_name(
            &printable_name,
            std::process::id(),
            nonce,
            sequence,
        )) else {
            return Err(String::from(
                "temporary file name contained an unsupported NUL byte",
            ));
        };
        match create_new_file_at(parent, temporary_name.as_c_str(), create_mode) {
            Ok(temporary) => {
                created = Some((temporary_name, temporary));
                break;
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(error) => {
                return Err(format!(
                    "could not create a private temporary file: {error}"
                ));
            }
        }
    }

    let (temporary_name, mut temporary) = created.ok_or_else(|| {
        String::from("could not reserve a private temporary name for the native write")
    })?;
    let result = (|| -> std::io::Result<T> {
        ensure_private_temporary(&temporary, "before writing")?;
        let filled = fill(&mut temporary)?;
        temporary.sync_all()?;
        ensure_private_temporary(&temporary, "before commit")?;
        before_publish()?;
        publish(temporary_name.as_c_str())?;
        flush_folder_after_publish(parent, &printable_name);
        Ok(filled)
    })();

    if result.is_err() {
        let _ = remove_file_at(parent, &temporary_name);
    }
    result.map_err(|error| format!("could not atomically replace {printable_name}: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_open_config_parent_cannot_be_redirected_by_a_later_symlink_swap() {
        use std::os::unix::fs::symlink;

        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("oa-agent-setup-parent-race");
        let vault = base.join("vault");
        let original_parent = vault.join(".codex-original");
        let outside = base.join("outside");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(vault.join(".codex")).unwrap();
        fs::create_dir_all(&outside).unwrap();

        let canonical_vault = crate::verbatim::canonicalize(&vault).unwrap();
        let root = open_absolute_directory_no_follow(&canonical_vault).unwrap();
        let (parent, file_name) = open_entry_parent(&root, ".codex/config.toml").unwrap();

        // The already-open parent FD must hold the original directory after the rename.
        fs::rename(vault.join(".codex"), &original_parent).unwrap();
        symlink(&outside, vault.join(".codex")).unwrap();
        write_entry_atomically_with_guard(
            &parent,
            &file_name,
            0o600,
            |file| file.write_all(b"inside"),
            || Ok(()),
        )
        .unwrap();

        assert!(!outside.join("config.toml").exists());
        assert_eq!(
            fs::read_to_string(original_parent.join("config.toml")).unwrap(),
            "inside"
        );
    }

    #[test]
    fn a_write_that_fails_or_is_refused_before_it_is_published_leaves_the_old_text_alone() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        fs::write(folder.path().join("a.json"), "old").unwrap();
        let parent = fs::File::open(folder.path()).unwrap();
        let write = |filled: fn() -> std::io::Result<()>, guard: fn() -> std::io::Result<()>| {
            let fill = |file: &mut fs::File| file.write_all(b"new").and_then(|()| filled());
            write_entry_atomically_with_guard(&parent, c"a.json", 0o600, fill, guard)
        };
        let fails = || Err(std::io::Error::other("planted"));
        for (filled, guard) in [
            (fails as fn() -> _, (|| Ok(())) as fn() -> _),
            (|| Ok(()), fails),
        ] {
            assert!(write(filled, guard).is_err());
            let names = fs::read_dir(folder.path()).unwrap().flatten();
            let names: Vec<_> = names.map(|entry| entry.file_name()).collect();
            assert_eq!(names, ["a.json"], "no temporary is left");
            assert_eq!(fs::read(folder.path().join("a.json")).unwrap(), b"old");
        }
        write(|| Ok(()), || Ok(())).unwrap();
        assert_eq!(fs::read(folder.path().join("a.json")).unwrap(), b"new");
    }

    /// The app lists a source it copied in until the watcher tells that the file went.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_created_file_deleted_from_outside_is_told_to_a_watcher() {
        use notify_debouncer_full::notify::{Event, RecursiveMode, Result, Watcher};
        use std::time::Duration;

        let folder_temp = tempfile::tempdir().expect("a temporary folder");
        let folder = crate::verbatim::canonicalize(folder_temp.path()).unwrap();
        let created = folder.join("scan.pdf");
        let (told, events) = std::sync::mpsc::channel();
        let mut watcher =
            notify_debouncer_full::notify::recommended_watcher(move |event: Result<Event>| {
                told.send(event).unwrap_or_default();
            })
            .unwrap();
        watcher.watch(&folder, RecursiveMode::Recursive).unwrap();
        // A busy Mac told this over a minute late, and the deletion of a file after that of one deleted
        // later. So nothing but the wait can tell late from never; it ends at the event.
        let wait_for = |wanted: &dyn Fn(&Event) -> bool| {
            std::iter::from_fn(|| events.recv_timeout(Duration::from_secs(300)).ok())
                .flatten()
                .any(|event| event.paths.contains(&created) && wanted(&event))
        };

        let parent = fs::File::open(&folder).unwrap();
        create_entry_atomically(&parent, c"scan.pdf", "copied in", 0o600).unwrap();
        assert!(wait_for(&|_| true), "the new file is told");
        fs::remove_file(&created).unwrap();
        assert!(
            wait_for(&|event| event.kind.is_remove()),
            "its deletion is told"
        );
    }

    #[test]
    fn a_linked_config_temporary_is_not_eligible_for_commit() {
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("oa-agent-setup-temp-link");
        let temporary = base.join("temporary");
        let outside_link = base.join("outside-link");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        fs::write(&temporary, "").unwrap();
        fs::hard_link(&temporary, &outside_link).unwrap();

        let file = fs::File::open(&temporary).unwrap();
        let error = ensure_private_temporary(&file, "before commit").unwrap_err();
        assert!(error.to_string().contains("linked before commit"));
    }
}
