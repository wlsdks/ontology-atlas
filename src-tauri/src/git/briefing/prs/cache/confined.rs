#![allow(
    clippy::wildcard_imports,
    reason = "a file split out of its parent reads the parent names as its own; `expect` here is reported unfulfilled"
)]
use super::*;
use crate::directory_handles::{
    entry_names, open_file_at, open_with_at, remove_file_at, try_lock_exclusive,
};
use std::fs::File;
use std::io::{Read, Write};
use std::os::unix::fs::MetadataExt;

#[cfg(test)]
thread_local! { pub(super) static WAIT_NOTICE: std::cell::RefCell<Option<std::sync::mpsc::Sender<()>>> = const { std::cell::RefCell::new(None) }; }

/// The format of the copies, and the name of their folder and its lock's, so a build of another
/// format keeps its own pair.
const FORMAT: u8 = 1;
const FORMATS_FOLDER: &str = "public-pr-copies";
const COPIES: &str = "copies.json";
const LOCK: &str = "lock";

pub(super) struct Store {
    directory: File,
    /// Where builds before format folders kept their pair; read until this build writes its own.
    earlier: File,
    _lock: File,
}
fn copies_in(directory: &File) -> Result<Option<File>, String> {
    match open_file_at(directory, c"copies.json") {
        Ok(file) => {
            private(&file, false)?;
            Ok(Some(file))
        }
        Err((crate::directory_handles::Refusal::Missing, _)) => Ok(None),
        Err(_) => Err("unavailable".into()),
    }
}
fn parse(mut file: File) -> Result<Envelope, String> {
    let before = file.metadata().map_err(|_| "unavailable")?;
    if before.len() > STORE_BYTES as u64 {
        return Err("unavailable".into());
    }
    let mut bytes = Vec::new();
    (&mut file)
        .take((STORE_BYTES + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|_| "unavailable")?;
    let after = file.metadata().map_err(|_| "unavailable")?;
    if bytes.len() > STORE_BYTES
        || after.len() != before.len()
        || after.mtime() != before.mtime()
        || after.mtime_nsec() != before.mtime_nsec()
    {
        return Err("unavailable".into());
    }
    let value: Envelope = serde_json::from_slice(&bytes).map_err(|_| "unavailable")?;
    if value.version != FORMAT || value.generation.is_empty() || value.generation.len() > 96 {
        return Err("unavailable".into());
    }
    Ok(value)
}
fn private(file: &File, directory: bool) -> Result<(), String> {
    let meta = file.metadata().map_err(|_| "unavailable")?;
    if meta.uid() != rustix::process::geteuid().as_raw()
        || meta.mode() & 0o077 != 0
        || (if directory {
            !meta.is_dir()
        } else {
            !meta.is_file() || meta.nlink() != 1
        })
    {
        return Err("unavailable".into());
    }
    Ok(())
}
impl Store {
    pub(super) fn open(root: &Path) -> Result<Self, String> {
        let formats = root.join(FORMATS_FOLDER);
        let root = crate::confined_files::open_absolute_directory_no_follow(root)?;
        let earlier = crate::confined_files::open_or_create_relative_directory(
            &root,
            Path::new(FORMATS_FOLDER),
            0o700,
        )?;
        private(&earlier, true)?;
        let directory = crate::confined_files::open_or_create_relative_directory(
            &earlier,
            Path::new(&FORMAT.to_string()),
            0o700,
        )?;
        private(&directory, true)?;
        let lock = open_with_at(
            &directory,
            c"lock",
            rustix::fs::OFlags::RDWR | rustix::fs::OFlags::CREATE | rustix::fs::OFlags::NONBLOCK,
            0o600,
        )
        .map_err(|_| "unavailable")?;
        private(&lock, false)?;
        let started = std::time::Instant::now();
        while let Err(lock_error) = try_lock_exclusive(&lock) {
            #[cfg(test)]
            WAIT_NOTICE.with(|notice| {
                if let Some(sender) = notice.borrow_mut().take() {
                    let _ = sender.send(());
                }
            });
            if lock_error.kind() != std::io::ErrorKind::WouldBlock
                || started.elapsed() > Duration::from_secs(2)
            {
                return Err("unavailable".into());
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        // The lock's time is when this build last opened the pair, which another build judges by.
        let now = std::time::SystemTime::now();
        let _ = lock.set_modified(now);
        ::confined_files::prune_other_formats(&formats, FORMAT.into(), &[COPIES, LOCK], now);
        ::confined_files::prune_earlier_file(&formats.join(COPIES), now);
        // An earlier build never renews its lock's time, so its copies say whether it is in use.
        if matches!(copies_in(&earlier), Ok(None)) {
            ::confined_files::prune_earlier_file(&formats.join(LOCK), now);
        }
        let store = Self {
            directory,
            earlier,
            _lock: lock,
        };
        store.remove_interrupted_temporary()?;
        Ok(store)
    }
    fn remove_interrupted_temporary(&self) -> Result<(), String> {
        let mut count = 0;
        for name in entry_names(&self.directory).map_err(|_| "unavailable")? {
            let name = name.map_err(|_| "unavailable")?;
            count += 1;
            if count > 64 {
                return Err("unavailable".into());
            }
            if !name.to_bytes().starts_with(b".copies.json.oatlas-tmp-") {
                continue;
            }
            let file = open_file_at(&self.directory, name.as_c_str()).map_err(|_| "unavailable")?;
            private(&file, false)?;
            if file.metadata().map_err(|_| "unavailable")?.len() > STORE_BYTES as u64 {
                return Err("unavailable".into());
            }
            remove_file_at(&self.directory, &name).map_err(|_| "unavailable")?;
        }
        Ok(())
    }
    /// The earlier build's copies, when this build can read them.
    fn earlier_copies(&self) -> Option<Envelope> {
        parse(copies_in(&self.earlier).ok()??).ok()
    }
    pub(super) fn read(&self) -> Result<Envelope, String> {
        match copies_in(&self.directory)? {
            Some(file) => parse(file),
            None => Ok(self.earlier_copies().unwrap_or(Envelope {
                version: FORMAT,
                generation: String::new(),
                entries: vec![],
            })),
        }
    }
    fn write(&self, envelope: &Envelope) -> Result<(), String> {
        self.write_cancellable(envelope, &AtomicBool::new(false))
    }
    fn write_cancellable(&self, envelope: &Envelope, cancelled: &AtomicBool) -> Result<(), String> {
        let bytes = serde_json::to_vec(envelope).map_err(|_| "unavailable")?;
        if bytes.len() > STORE_BYTES {
            return Err("unavailable".into());
        }
        crate::confined_files::write_entry_atomically_with_guard(
            &self.directory,
            c"copies.json",
            0o600,
            |file| file.write_all(&bytes),
            || {
                if cancelled.load(Ordering::Acquire) {
                    Err(std::io::Error::new(
                        std::io::ErrorKind::Interrupted,
                        "cancelled",
                    ))
                } else {
                    Ok(())
                }
            },
        )
    }
    #[cfg(test)]
    pub(super) fn generation(&self) -> Result<String, String> {
        let mut value = self.read()?;
        if value.generation.is_empty() {
            value.generation = generation();
            self.write(&value)?;
        }
        Ok(value.generation)
    }
    pub(super) fn begin_read(&self) -> Result<String, String> {
        let mut value = self.read()?;
        value.generation = generation();
        self.write(&value)?;
        Ok(value.generation)
    }
    pub(super) fn clear(&self) -> Result<(), String> {
        copies_in(&self.directory)?;
        self.write(&Envelope {
            version: FORMAT,
            generation: generation(),
            entries: vec![],
        })?;
        // The person cleared what was saved, so what this build would have read from it goes too.
        if self.earlier_copies().is_some() {
            remove_file_at(&self.earlier, c"copies.json").map_err(|_| "unavailable")?;
        }
        Ok(())
    }
    #[cfg(test)]
    pub(super) fn save(
        &self,
        generation: &str,
        scope: &str,
        repository: &str,
        originals: &[PullDescription],
        checked: &[String],
    ) -> Result<SaveReport, String> {
        self.save_cancellable(
            generation,
            scope,
            repository,
            originals,
            checked,
            &AtomicBool::new(false),
        )
    }
    pub(super) fn save_cancellable(
        &self,
        generation: &str,
        scope: &str,
        repository: &str,
        originals: &[PullDescription],
        checked: &[String],
        cancelled: &AtomicBool,
    ) -> Result<SaveReport, String> {
        if cancelled.load(Ordering::Acquire) {
            return Err("cancelled".into());
        }
        let mut envelope = self.read()?;
        if envelope.generation != generation || generation.is_empty() {
            return Err("cleared".into());
        }
        envelope.entries.retain(|entry| {
            valid(entry)
                && !(entry.scope == scope
                    && (checked.contains(&entry.description.integration)
                        || originals
                            .iter()
                            .any(|pr| pr.number == entry.description.number)))
        });
        let mut report = SaveReport {
            status: "saved".into(),
            ..Default::default()
        };
        let mut added = HashSet::new();
        for description in originals {
            let entry = Entry {
                scope: scope.into(),
                repository: repository.to_ascii_lowercase(),
                merge: description.merge_commit.clone(),
                description: description.clone(),
            };
            if valid(&entry) && added.insert(description.number) {
                envelope.entries.push(entry);
                report.saved += 1;
            } else {
                report.unsaved += 1;
            }
        }
        envelope.entries.sort_by(|a, b| {
            let time = |entry: &Entry| {
                crate::rfc3339::Timestamp::parse(&entry.description.fetched_at)
                    .map_or_default(|v| v.unix_milliseconds())
            };
            time(b)
                .cmp(&time(a))
                .then_with(|| a.scope.cmp(&b.scope))
                .then_with(|| a.description.number.cmp(&b.description.number))
        });
        let empty_size = serde_json::to_vec(&Envelope {
            version: FORMAT,
            generation: envelope.generation.clone(),
            entries: vec![],
        })
        .map_err(|_| "unavailable")?
        .len();
        let mut total = empty_size;
        let mut keep = 0;
        for entry in &envelope.entries {
            let size =
                serde_json::to_vec(entry).map_err(|_| "unavailable")?.len() + usize::from(keep > 0);
            if keep == STORE_COUNT || total + size > STORE_BYTES {
                break;
            }
            total += size;
            keep += 1;
        }
        report.evicted = envelope.entries.len() - keep;
        let retained: HashSet<_> = envelope
            .entries
            .iter()
            .take(keep)
            .filter(|entry| entry.scope == scope)
            .map(|entry| entry.description.number)
            .collect();
        let unsaved_new = originals
            .iter()
            .filter(|pr| added.contains(&pr.number) && !retained.contains(&pr.number))
            .count();
        report.saved = report.saved.saturating_sub(unsaved_new);
        report.unsaved += unsaved_new;
        envelope.entries.truncate(keep);
        self.write_cancellable(&envelope, cancelled)?;
        Ok(report)
    }
}
