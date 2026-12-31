//! What a volume is, and what a folder on APFS holds that nothing else does.

use std::collections::HashSet;
use std::ffi::{CStr, CString};
use std::io;
use std::os::fd::{AsFd, AsRawFd, OwnedFd};
use std::path::{Path, PathBuf};

use rustix::fs::{Mode, OFlags, open, openat, stat, statfs};
use rustix::io::Errno;

use crate::disk::{Held, Volume};

pub fn volume(path: &Path) -> io::Result<Volume> {
    let stats = statfs(path)?;
    let block = u64::from(stats.f_bsize);
    let system = stats.f_fstypename.iter().map(|byte| byte.cast_unsigned());
    Ok(Volume {
        total: stats.f_blocks.saturating_mul(block),
        free: stats.f_bavail.saturating_mul(block),
        device: u64::from(stat(path)?.st_dev.cast_unsigned()),
        is_local_apfs: stats.f_flags & libc::MNT_LOCAL.cast_unsigned() != 0
            && system.take_while(|byte| *byte != 0).eq(*b"apfs"),
    })
}

/// What the disk gains when `folders` go: the bytes of each file that no other file shares with it
/// (`ATTR_CMNEXT_PRIVATESIZE`) and of which every hard link lies in one of them. So never more than it
/// gains. A folder that is not there holds nothing, and one of `left_out` below them is not entered. What
/// lies below in a folder named `apart` is told by itself too ([`Held::apart`]). `None` once `should_stop`
/// says so, asked for each folder below with the bytes found by then, never more than all of them. A folder on another volume, or one that cannot be read, is an
/// error. O(files).
pub fn held_alone(
    folders: &[PathBuf],
    left_out: &[PathBuf],
    apart: Option<&CStr>,
    should_stop: &dyn Fn(u64) -> bool,
) -> io::Result<Option<Held>> {
    let left_out = left_out.iter().filter_map(|folder| stat(folder).ok());
    let mut held = HeldAlone {
        should_stop,
        apart,
        buffer: vec![0; BUFFER_BYTES],
        volume: None,
        left_out: left_out.map(|folder| folder.st_ino).collect(),
        held: Held::default(),
    };
    for folder in folders {
        let is_whole = match open(folder, FOLDER, Mode::empty()) {
            Err(Errno::NOENT) => true,
            folder => held.add(&folder?, false)?,
        };
        if !is_whole {
            return Ok(None);
        }
        held.held.end_folder();
    }
    Ok(Some(held.held))
}

/// Runs `work` on each of `threads` threads at the utility quality of service, behind what a person waits
/// for, and returns once all are done. A thread keeps that quality for its whole life, so they are made for
/// this and end with it.
pub fn on_utility_threads(threads: usize, work: &(dyn Fn() + Sync)) {
    std::thread::scope(|scope| {
        for _ in 0..threads {
            scope.spawn(|| {
                let utility = libc::qos_class_t::QOS_CLASS_UTILITY;
                // SAFETY: it takes a class and a number and touches this thread alone. Where it fails, the
                // work runs at the usual quality.
                unsafe { libc::pthread_set_qos_class_self_np(utility, 0) };
                work();
            });
        }
    });
}

const FOLDER: OFlags = OFlags::RDONLY
    .union(OFlags::DIRECTORY)
    .union(OFlags::NOFOLLOW)
    .union(OFlags::CLOEXEC);
const BUFFER_BYTES: usize = 64 * 1024;
/// `ATTR_CMN_ERROR` in `<sys/attr.h>`, which `libc` has not.
const ATTR_CMN_ERROR: libc::attrgroup_t = 0x2000_0000;
/// `VDIR` in `<sys/vnode.h>`.
const VDIR: u32 = 2;

struct HeldAlone<'a> {
    should_stop: &'a dyn Fn(u64) -> bool,
    apart: Option<&'a CStr>,
    buffer: Vec<u8>,
    /// The device of the first folder.
    volume: Option<libc::dev_t>,
    /// By their numbers on the volume.
    left_out: HashSet<u64>,
    held: Held,
}

/// One entry of a listing.
struct Entry {
    name: CString,
    kind: u32,
    id: u64,
    links: u32,
    bytes: u64,
}

impl HeldAlone<'_> {
    /// False when it was stopped.
    fn add(&mut self, folder: &OwnedFd, is_apart: bool) -> io::Result<bool> {
        let volume = rustix::fs::fstat(folder)?.st_dev;
        if *self.volume.get_or_insert(volume) != volume {
            return Err(io::ErrorKind::CrossesDevices.into());
        }
        let mut below = Vec::new();
        loop {
            if (self.should_stop)(self.held.with_one_name()) {
                return Ok(false);
            }
            let entries = self.listed(folder)?;
            if entries.is_empty() {
                break;
            }
            for entry in entries {
                if entry.kind != VDIR {
                    self.held
                        .add_file(entry.id, entry.links, entry.bytes, is_apart);
                } else if !self.left_out.contains(&entry.id) {
                    below.push(entry.name);
                }
            }
        }
        for name in below {
            let is_apart = is_apart || self.apart == Some(name.as_c_str());
            let is_whole = match openat(folder, name.as_c_str(), FOLDER, Mode::empty()) {
                // Gone since the listing.
                Err(Errno::NOENT) => true,
                folder => self.add(&folder?, is_apart)?,
            };
            if !is_whole {
                return Ok(false);
            }
        }
        Ok(true)
    }

    /// The next entries of `folder`; none once all were told.
    fn listed(&mut self, folder: &OwnedFd) -> io::Result<Vec<Entry>> {
        let mut wanted = libc::attrlist {
            bitmapcount: libc::ATTR_BIT_MAP_COUNT,
            reserved: 0,
            commonattr: libc::ATTR_CMN_RETURNED_ATTRS
                | ATTR_CMN_ERROR
                | libc::ATTR_CMN_NAME
                | libc::ATTR_CMN_OBJTYPE
                | libc::ATTR_CMN_FILEID,
            volattr: 0,
            dirattr: 0,
            fileattr: libc::ATTR_FILE_LINKCOUNT,
            forkattr: libc::ATTR_CMNEXT_PRIVATESIZE,
        };
        // SAFETY: the descriptor is open while `folder` is borrowed, `wanted` is the list the call reads,
        // and it writes at most the buffer's own length into the buffer.
        let count = unsafe {
            libc::getattrlistbulk(
                folder.as_fd().as_raw_fd(),
                (&raw mut wanted).cast(),
                self.buffer.as_mut_ptr().cast(),
                self.buffer.len(),
                u64::from(libc::FSOPT_ATTR_CMN_EXTENDED),
            )
        };
        let count = usize::try_from(count).map_err(|_| io::Error::last_os_error())?;
        let mut left = self.buffer.as_slice();
        let mut entries = Vec::with_capacity(count);
        for _ in 0..count {
            let (entry, rest) = split_entry(left).ok_or(io::ErrorKind::InvalidData)?;
            entries.extend(entry_of(entry)?);
            left = rest;
        }
        Ok(entries)
    }
}

/// The first entry of `listing`, which starts with its own length, and what follows it.
fn split_entry(listing: &[u8]) -> Option<(&[u8], &[u8])> {
    let length = u32::from_ne_bytes(*listing.first_chunk()?);
    listing.split_at_checked(usize::try_from(length).ok()?)
}

/// `None` for a file that is gone since. The attributes stand in the order of `<sys/attr.h>`, after the
/// length and the word of which are there.
fn entry_of(entry: &[u8]) -> io::Result<Option<Entry>> {
    let torn = || io::Error::from(io::ErrorKind::InvalidData);
    let mut left = Words(entry);
    let _length = left.u32().ok_or_else(torn)?;
    let common = left.u32().ok_or_else(torn)?;
    let [_volume, _folder, file, fork] = [(); 4].map(|()| left.u32().unwrap_or(0));
    if common & ATTR_CMN_ERROR != 0 {
        let number = left.u32().ok_or_else(torn)?.cast_signed();
        if number != 0 {
            return match Errno::from_raw_os_error(number) {
                Errno::NOENT => Ok(None),
                refused => Err(refused.into()),
            };
        }
    }
    let name = left.0;
    let offset = usize::try_from(left.u32().ok_or_else(torn)?).map_err(|_| torn())?;
    let _name_length = left.u32();
    let name = name.get(offset..).ok_or_else(torn)?;
    let name = CStr::from_bytes_until_nul(name).map_err(|_| torn())?;
    let kind = left.u32().ok_or_else(torn)?;
    let id = left.u64().ok_or_else(torn)?;
    let mut links = 1;
    if file & libc::ATTR_FILE_LINKCOUNT != 0 {
        links = left.u32().ok_or_else(torn)?;
    }
    let mut bytes = 0;
    if fork & libc::ATTR_CMNEXT_PRIVATESIZE != 0 {
        bytes = left.u64().ok_or_else(torn)?;
    }
    Ok(Some(Entry {
        name: name.to_owned(),
        kind,
        id,
        links,
        bytes,
    }))
}

struct Words<'a>(&'a [u8]);

impl Words<'_> {
    fn u32(&mut self) -> Option<u32> {
        let (word, rest) = self.0.split_first_chunk()?;
        self.0 = rest;
        Some(u32::from_ne_bytes(*word))
    }

    fn u64(&mut self) -> Option<u64> {
        let (word, rest) = self.0.split_first_chunk()?;
        self.0 = rest;
        Some(u64::from_ne_bytes(*word))
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    const FILE: u64 = 1 << 20;

    /// A file has its blocks once its bytes are on the disk.
    fn write(path: &Path) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, vec![7; 1 << 20]).unwrap();
        fs::File::open(path).unwrap().sync_all().unwrap();
    }

    fn read(folders: &[&Path]) -> u64 {
        let folders: Vec<PathBuf> = folders.iter().map(|folder| folder.to_path_buf()).collect();
        let held = held_alone(&folders, &[], None, &|_| false)
            .unwrap()
            .unwrap();
        *held.so_far().last().unwrap()
    }

    #[test]
    fn a_folder_holds_what_no_clone_shares_and_no_link_outside_keeps() {
        let root = tempfile::tempdir().unwrap();
        let place = |name: &str| root.path().join(name);
        let (one, other) = (place("one"), place("other"));
        write(&one.join("deep/below/alone"));
        assert_eq!(read(&[&one]), FILE, "each file by itself");

        write(&one.join("linked"));
        fs::create_dir(&other).unwrap();
        fs::hard_link(one.join("linked"), other.join("linked")).unwrap();
        assert_eq!(read(&[&one]), FILE, "the link outside keeps it");
        assert_eq!(read(&[&one, &other]), 2 * FILE, "once, with both links in");

        write(&one.join("cloned"));
        // `fs::copy` clones on APFS.
        fs::copy(one.join("cloned"), place("clone")).unwrap();
        assert_eq!(
            read(&[&one, &other]),
            2 * FILE,
            "the clone keeps its blocks"
        );
        fs::remove_file(place("clone")).unwrap();
        assert_eq!(read(&[&one, &other]), 3 * FILE);

        std::os::unix::fs::symlink(&one, other.join("link")).unwrap();
        assert_eq!(read(&[&other]), 0, "no link is followed");
        assert_eq!(read(&[&place("missing")]), 0);
    }

    #[test]
    fn a_folder_read_in_two_parts_holds_what_it_holds_read_at_once() {
        let root = tempfile::tempdir().unwrap();
        let top = root.path().to_path_buf();
        let part = top.join("target/deps");
        write(&part.join("of the part"));
        write(&top.join("of the rest"));
        fs::hard_link(
            part.join("of the part"),
            top.join("target/name in the rest"),
        )
        .unwrap();
        let read = |folder: &PathBuf, left_out: &[PathBuf]| {
            let read = held_alone(std::slice::from_ref(folder), left_out, None, &|_| false);
            read.unwrap().unwrap()
        };
        let part_alone = read(&part, &[]);
        let rest = read(&top, std::slice::from_ref(&part));
        assert_eq!((part_alone.total(), rest.total()), (0, FILE));
        assert_eq!(part_alone.with(rest).total(), 2 * FILE);
        assert_eq!(read(&top, &[]).total(), 2 * FILE);
    }

    #[test]
    fn a_folder_counted_apart_holds_what_goes_with_all_of_its_name() {
        let root = tempfile::tempdir().unwrap();
        let place = |name: &str| root.path().join("top").join(name);
        let (outer, second) = (place("node_modules"), place("packages/app/node_modules"));
        write(&outer.join("a/index.js"));
        write(&outer.join("a/node_modules/b/index.js"));
        write(&second.join("c/index.js"));
        write(&place("node_modules.md"));
        fs::hard_link(outer.join("a/index.js"), second.join("linked")).unwrap();
        let read = |left_out: &[PathBuf]| {
            let (folders, name) = ([place("")], Some(c"node_modules"));
            let read = held_alone(&folders, left_out, name, &|_| false);
            let read = read.unwrap().unwrap();
            (read.apart(), read.total())
        };
        assert_eq!(read(&[]), (3 * FILE, 4 * FILE), "each file once");

        write(&place("dist/bundle.js"));
        fs::hard_link(place("dist/bundle.js"), second.join("bundle.js")).unwrap();
        assert_eq!(read(&[]), (3 * FILE, 5 * FILE), "its other name stays");
        fs::hard_link(second.join("c/index.js"), root.path().join("store")).unwrap();
        assert_eq!(read(&[]), (2 * FILE, 4 * FILE), "a store keeps it");
        assert_eq!(read(&[second]), (FILE, 2 * FILE));
    }

    #[test]
    fn many_files_are_all_counted_and_a_stop_ends_the_read() {
        let root = tempfile::tempdir().unwrap();
        for n in 0..1_500 {
            fs::write(
                root.path().join(format!("a file of a longer name {n}")),
                "x",
            )
            .unwrap();
        }
        let block = 4096;
        assert_eq!(read(&[root.path()]), 1_500 * block);
        let folders = [root.path().to_path_buf()];
        assert!(
            held_alone(&folders, &[], None, &|_| true)
                .unwrap()
                .is_none()
        );
    }

    #[test]
    fn a_temporary_folder_is_on_this_computer_and_the_device_folder_is_no_apfs() {
        let folder = tempfile::tempdir().unwrap();
        let here = volume(folder.path()).unwrap();
        assert!(here.is_local_apfs && here.free > 0 && here.free < here.total);
        assert!(!volume(Path::new("/dev")).unwrap().is_local_apfs);
        let both = [folder.path().to_path_buf(), "/dev/fd".into()];
        assert!(
            held_alone(&both, &[], None, &|_| false).is_err(),
            "another volume"
        );
    }

    #[test]
    fn work_runs_on_as_many_threads_as_asked_and_leaves_its_caller_as_it_was() {
        let class = || {
            let mut class = libc::qos_class_t::QOS_CLASS_UNSPECIFIED;
            // SAFETY: it reads this thread's own class into the place given.
            unsafe {
                libc::pthread_get_qos_class_np(
                    libc::pthread_self(),
                    &raw mut class,
                    std::ptr::null_mut(),
                )
            };
            class as u32
        };
        let before = class();
        let seen = std::sync::Mutex::new(Vec::new());
        on_utility_threads(4, &|| seen.lock().unwrap().push(class()));
        let utility = libc::qos_class_t::QOS_CLASS_UTILITY as u32;
        assert_eq!(*seen.lock().unwrap(), [utility; 4]);
        assert_eq!(class(), before);
    }
}
