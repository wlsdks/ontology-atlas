/// macOS's `OPEN_MAX`. The kernel accepts a higher soft limit, but `setrlimit(2)` asks for
/// `min(OPEN_MAX, rlim_max)` open files.
const OPEN_MAX: u64 = 10_240;

use rustix::process::{Resource, Rlimit};

/// An app started from the Dock gets a soft limit of 256 open files. notify's FSEvents stream holds
/// one per folder on each watched root's path and crashes the app when it runs out, so the soft
/// limit rises to the hard one, at most `OPEN_MAX`; a refusal leaves it as it was.
pub(crate) fn raise_open_file_limit() {
    let limit = rustix::process::getrlimit(Resource::Nofile);
    let wanted = limit
        .maximum
        .map_or(OPEN_MAX, |maximum| maximum.min(OPEN_MAX));
    if limit.current.is_none_or(|current| wanted <= current) {
        return;
    }
    // A refused call changes nothing.
    let _ = rustix::process::setrlimit(
        Resource::Nofile,
        Rlimit {
            current: Some(wanted),
            maximum: limit.maximum,
        },
    );
}

/// The soft limit on open files now; `None` in `Rlimit` stands for no limit.
pub(crate) fn soft_open_file_limit() -> u64 {
    rustix::process::getrlimit(Resource::Nofile)
        .current
        .unwrap_or(libc::RLIM_INFINITY)
}

#[cfg(test)]
mod tests {
    use super::{raise_open_file_limit, soft_open_file_limit};
    use notify_debouncer_full::notify::{Event, RecursiveMode, Watcher, recommended_watcher};
    use std::path::{Path, PathBuf};
    use std::process::Command;
    use std::sync::mpsc;
    use std::time::{Duration, Instant};

    /// The folder for the deep roots, set in the copy of this test that starts with the Dock's limit.
    const BASE: &str = "ATLAS_OPEN_FILE_LIMIT_BASE";
    const ROOTS: usize = 22;
    /// 22 roots this deep need about 4,000 descriptors: more than the 2,560 a Dock launch has once
    /// its first stream starts, as about 250 roots of an ordinary depth would.
    const DEPTH: usize = 170;

    #[test]
    fn started_from_the_dock_the_app_watches_twenty_two_deep_roots_and_hears_the_last() {
        if let Some(base) = std::env::var_os(BASE) {
            watch_deep_roots_after_the_raise(Path::new(&base));
            return;
        }
        let (_, module) = module_path!().split_once("::").unwrap();
        let name = format!(
            "{module}::started_from_the_dock_the_app_watches_twenty_two_deep_roots_and_hears_the_last"
        );
        let base_temp = tempfile::tempdir().expect("a temporary folder");
        let base = base_temp.path().join("atlas-open-file-limit");
        let status = Command::new("/bin/sh")
            .args([
                "-c",
                "ulimit -S -n 256 && exec \"$0\" --exact \"$1\" --test-threads=1",
            ])
            .arg(std::env::current_exe().unwrap())
            .arg(name)
            .env(BASE, &base)
            .status();
        let status = status.unwrap();
        assert!(status.success(), "the watching copy ended with {status}");
    }

    fn watch_deep_roots_after_the_raise(base: &Path) {
        assert_eq!(soft_open_file_limit(), 256);
        raise_open_file_limit();
        let roots: Vec<PathBuf> = (0..ROOTS)
            .map(|index| {
                let [first, top] = [0, index].map(|index| base.join(format!("r{index}")));
                if index > 0 {
                    test_git_settings::clone_folder(&first, &top);
                }
                let mut root = top;
                root.extend(std::iter::repeat_n("x", DEPTH));
                std::fs::create_dir_all(&root).unwrap();
                crate::verbatim::canonicalize(root).unwrap()
            })
            .collect();
        let (notices, received) = mpsc::channel();
        let mut watcher =
            recommended_watcher(move |event: notify_debouncer_full::notify::Result<Event>| {
                if let Ok(event) = event {
                    for path in event.paths {
                        let _ = notices.send(path);
                    }
                }
            })
            .unwrap();
        // One root at a time, as Work status adds them.
        let refused: Vec<String> = roots
            .iter()
            .enumerate()
            .filter_map(|(index, root)| {
                let refusal = watcher.watch(root, RecursiveMode::Recursive).err()?;
                Some(format!("root {}: {:?}", index + 1, refusal.kind))
            })
            .collect();
        assert!(refused.is_empty(), "every root is watched: {refused:?}");
        let last = roots.last().unwrap();
        // macOS delivers late while the whole Rust suite runs beside this copy.
        let deadline = Instant::now() + Duration::from_secs(60);
        let mut heard = false;
        let mut write = 0;
        while !heard && Instant::now() < deadline {
            std::fs::write(last.join(format!("note-{write}.md")), "x").unwrap();
            write += 1;
            heard = received
                .recv_timeout(Duration::from_millis(500))
                .is_ok_and(|path| path.starts_with(last));
        }
        drop(watcher);
        assert!(heard, "a save in the last of {ROOTS} roots arrives");
    }
}
