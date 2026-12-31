//! A made-up disk of a Mac, whose free space is what the files of a test leave of it, and builds of Cargo
//! on it.

use std::collections::HashSet;
use std::ffi::CStr;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::SeqCst};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use machine_calls::disk::{Held, Volume};
use machine_calls::processes::Processes;
use machine_calls::scripted::ScriptedProcesses;

use super::computer::Computer;
use super::rule::RuleStore;
use super::{BuildOutput, BuildOutputRead};

/// Each file is this large, and each of its bytes stands for a thousand.
pub const FILE: usize = 1 << 20;
pub const SCALE: u64 = 1_000;
pub const FILE_BYTES: u64 = (FILE as u64) * SCALE;
pub const DISK: u64 = 1_000_000_000_000;

pub type AtSize = Box<dyn FnMut(&Path) + Send>;

/// This Mac's own reading of a folder, scaled. Free space is what the files of the test leave of a
/// made-up disk, counted by what is in them and not by that reading: a clone and a link hold nothing.
pub struct StandIn {
    folder: PathBuf,
    pub processes: ScriptedProcesses,
    pub is_apfs: AtomicBool,
    /// What is mounted there.
    pub other_volume: Mutex<Option<PathBuf>>,
    /// What the disk says is free, whatever goes.
    pub stuck_at: Mutex<Option<u64>>,
    /// What else fills the disk.
    pub taken: AtomicU64,
    /// Done as each folder's size is read.
    pub at_size: Mutex<Option<AtSize>>,
}

fn contents_below(folder: &Path, seen: &mut HashSet<[u8; 8]>) {
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        let kind = entry.file_type().expect("its kind");
        if kind.is_dir() {
            contents_below(&entry.path(), seen);
        } else if kind.is_file() && entry.metadata().expect("its size").len() == FILE as u64 {
            let mut content = [0; 8];
            File::open(entry.path())
                .expect("a file of the test")
                .read_exact(&mut content)
                .expect("its first bytes");
            seen.insert(content);
        }
    }
}

impl Computer for StandIn {
    fn volume(&self, path: &Path) -> io::Result<Volume> {
        let real = machine_calls::disk::volume(path)?;
        let mut contents = HashSet::new();
        contents_below(&self.folder, &mut contents);
        let mut free = DISK - contents.len() as u64 * FILE_BYTES - self.taken.load(SeqCst);
        if let Some(stuck_at) = *self.stuck_at.lock().expect("nobody panicked with it") {
            free = stuck_at;
        }
        let mounted = self.other_volume.lock().expect("nobody panicked with it");
        let is_elsewhere = mounted
            .as_ref()
            .is_some_and(|folder| path.starts_with(folder));
        Ok(Volume {
            device: real.device + u64::from(is_elsewhere),
            total: DISK,
            free,
            is_local_apfs: self.is_apfs.load(SeqCst),
        })
    }

    fn held_alone(
        &self,
        folders: &[PathBuf],
        left_out: &[PathBuf],
        apart: Option<&CStr>,
        should_stop: &dyn Fn(u64) -> bool,
    ) -> io::Result<Option<Held>> {
        if let Some(act) = &mut *self.at_size.lock().expect("nobody panicked with it") {
            act(folders.first().expect("a folder to measure"));
        }
        let should_stop = |found| should_stop(found * SCALE);
        let read = machine_calls::disk::held_alone(folders, left_out, apart, &should_stop)?;
        Ok(read.map(|held| held.times(SCALE)))
    }

    fn processes(&self) -> &dyn Processes {
        &self.processes
    }

    fn on_utility_threads(&self, threads: usize, work: &(dyn Fn() + Sync)) {
        machine_calls::disk::on_utility_threads(threads, work);
    }
}

/// What is in `folder` lies on the disk. The rules a person sets are kept in its `app-data`, and a clear
/// waits up to `settles_for` for its space to show.
pub fn on_a_made_up_disk(folder: &Path, settles_for: Duration) -> (Arc<StandIn>, BuildOutput) {
    let computer = Arc::new(StandIn {
        folder: folder.to_path_buf(),
        processes: ScriptedProcesses::running(501, Vec::new()),
        is_apfs: AtomicBool::new(true),
        other_volume: Mutex::default(),
        stuck_at: Mutex::default(),
        taken: AtomicU64::new(0),
        at_size: Mutex::default(),
    });
    let rules = RuleStore::in_folder(Some(folder.join("app-data")));
    let build_output = BuildOutput::on(Some(computer.clone()), settles_for, rules);
    (computer, build_output)
}

impl BuildOutput {
    /// The name of a new reading of `root`, as a page has it before a press.
    pub fn read_whole(&self, root: &Path) -> String {
        let mut reads = true;
        loop {
            if let BuildOutputRead::Offered {
                figure: Some(figure),
                is_measuring: false,
                ..
            } = self.read(root, reads, false)
            {
                return figure.reading_id.0;
            }
            reads = false;
            std::thread::sleep(Duration::from_millis(5));
        }
    }
}

static NEXT_CONTENT: AtomicU64 = AtomicU64::new(1);

/// A file like no other.
pub fn write(path: &Path) {
    fs::create_dir_all(path.parent().expect("a file in a folder")).expect("its folder");
    let mut bytes = vec![7; FILE];
    let content = NEXT_CONTENT.fetch_add(1, SeqCst).to_ne_bytes();
    let (first, _) = bytes.split_at_mut(content.len());
    first.copy_from_slice(&content);
    fs::write(path, bytes).expect("the file");
}

/// Every folder of `profile`, as if last touched `unused` ago.
pub fn age(profile: &Path, unused: Duration) {
    let time = SystemTime::now() - unused;
    let mut folders = vec![profile.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(&folder).expect("the folder").flatten() {
            if entry.file_type().expect("its kind").is_dir() {
                folders.push(entry.path());
            }
        }
        let opened = File::open(folder).expect("the folder");
        opened.set_modified(time).expect("its time");
    }
}

/// Three files' worth in `incremental` and `deps`, as a build `unused` ago left them.
pub fn built(profile: &Path, unused: Duration) -> PathBuf {
    write(&profile.join("incremental/app-1/s-1/query-cache.bin"));
    write(&profile.join("incremental/app-1/s-1/dep-graph.bin"));
    write(&profile.join("deps/libapp.rlib"));
    write(&profile.join("app"));
    fs::write(profile.join(".cargo-lock"), "").expect("the lock");
    age(profile, unused);
    profile.to_path_buf()
}
