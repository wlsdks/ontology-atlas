//! Copies of file contents, each named by the SHA-256 of its bytes, so a version every turn shares
//! is kept once. Copies are appended to pack files and found through an index of where each one
//! starts: one file per copy cost twelve times the scan itself on 20,000 notes. A copy is checked
//! against its name before it is put back, so one cut short by a crash refuses its undo instead of
//! writing the wrong bytes.

use std::collections::{HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use confined_files::fault_points::{Operation, flush, perform, write_whole};
use sha2::{Digest, Sha256};

use crate::durable_write::write_durably;
use crate::undo_error::UndoError;

/// A pack past this size is left alone and the next copy starts a new one.
const PACK_LIMIT_BYTES: u64 = 256 * 1024 * 1024;
const INDEX_FILE: &str = "index.txt";
const HASH_HEX: usize = 64;

/// The lower-case hex SHA-256 of `bytes`: the name its copy is kept under.
pub(crate) fn content_hash(bytes: &[u8]) -> String {
    let mut hex = String::with_capacity(HASH_HEX);
    for byte in Sha256::digest(bytes) {
        hex.push(char::from_digit(u32::from(byte >> 4), 16).unwrap_or('0'));
        hex.push(char::from_digit(u32::from(byte & 0x0f), 16).unwrap_or('0'));
    }
    hex
}

#[derive(Clone, Copy, Debug)]
struct Location {
    pack: u32,
    offset: u64,
    length: u64,
}

struct Appender {
    pack: u32,
    file: File,
    end: u64,
    index: File,
}

struct Packs {
    index: HashMap<String, Location>,
    appender: Option<Appender>,
}

pub(crate) struct ContentStore {
    dir: PathBuf,
    packs: Mutex<Packs>,
}

fn pack_name(pack: u32) -> String {
    format!("{pack:08}.pack")
}

/// One line per copy: `hash pack offset length`.
enum IndexLine {
    Copy(String, Location),
    /// The start of such a line, which a crash left; it loses only that copy.
    CutShort,
    /// Of another shape: a newer Atlas's, naming copies this build cannot tell from unused ones.
    Unread,
}

impl IndexLine {
    fn parse(line: &[u8]) -> Self {
        let Ok(line) = std::str::from_utf8(line) else {
            return Self::Unread;
        };
        // A power cut can leave a file longer than what reached the disk, its end all zeros.
        let line = line.trim_end_matches('\0');
        Self::copy(line).unwrap_or_else(|| {
            if is_cut_short(line) {
                Self::CutShort
            } else {
                Self::Unread
            }
        })
    }

    fn copy(line: &str) -> Option<Self> {
        let mut parts = line.split(' ');
        let hash = parts.next()?;
        let location = Location {
            pack: parts.next()?.parse().ok()?,
            offset: parts.next()?.parse().ok()?,
            length: parts.next()?.parse().ok()?,
        };
        (hash.len() == HASH_HEX && parts.next().is_none())
            .then(|| Self::Copy(hash.to_string(), location))
    }
}

/// Whether `line` is the start of a `hash pack offset length` line and not a whole one.
fn is_cut_short(line: &str) -> bool {
    let (hash, numbers) = line
        .split_once(' ')
        .map_or((line, None), |(hash, rest)| (hash, Some(rest)));
    let is_hex = hash
        .bytes()
        .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte));
    let Some(numbers) = numbers else {
        return is_hex && hash.len() <= HASH_HEX;
    };
    let mut parts = numbers.split(' ').rev();
    let last = parts.next().unwrap_or_default();
    let earlier: Vec<&str> = parts.collect();
    let is_number = |part: &str| part.bytes().all(|byte| byte.is_ascii_digit());
    is_hex
        && hash.len() == HASH_HEX
        && is_number(last)
        && earlier
            .iter()
            .all(|part| !part.is_empty() && is_number(part))
        && (earlier.len() < 2 || (earlier.len() == 2 && last.is_empty()))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum IndexStanding {
    /// Every copy the index names is known here.
    Whole,
    /// A line, or the file, could not be read, so what the packs hold beyond the known copies is
    /// another build's to judge.
    HoldsUnread,
}

struct Index {
    copies: HashMap<String, Location>,
    standing: IndexStanding,
}

fn read_index(path: &Path) -> Index {
    let mut index = Index {
        copies: HashMap::new(),
        standing: IndexStanding::Whole,
    };
    let bytes = match fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) => {
            if error.kind() != io::ErrorKind::NotFound {
                index.standing = IndexStanding::HoldsUnread;
            }
            return index;
        }
    };
    for line in bytes.split(|byte| *byte == b'\n') {
        match IndexLine::parse(line) {
            IndexLine::Copy(hash, location) => {
                index.copies.insert(hash, location);
            }
            IndexLine::CutShort => {}
            IndexLine::Unread => index.standing = IndexStanding::HoldsUnread,
        }
    }
    index
}

/// Whether the file at `path` is empty or ends with a line break.
fn ends_its_last_line(path: &Path) -> io::Result<bool> {
    let mut file = File::open(path)?;
    if file.metadata()?.len() == 0 {
        return Ok(true);
    }
    file.seek(SeekFrom::End(-1))?;
    let mut last = [0];
    file.read_exact(&mut last)?;
    Ok(last == *b"\n")
}

impl ContentStore {
    pub(crate) fn open(dir: PathBuf) -> Self {
        let index = read_index(&dir.join(INDEX_FILE)).copies;
        Self {
            dir,
            packs: Mutex::new(Packs {
                index,
                appender: None,
            }),
        }
    }

    fn packs(&self) -> MutexGuard<'_, Packs> {
        self.packs
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    fn last_pack(&self) -> u32 {
        fs::read_dir(&self.dir)
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|entry| {
                entry
                    .file_name()
                    .to_str()?
                    .strip_suffix(".pack")?
                    .parse()
                    .ok()
            })
            .max()
            .unwrap_or(0)
    }

    /// The last pack, or one past it when an index holding a newer Atlas's lines names no copy of
    /// this build's in it: the last pack is then that Atlas's.
    fn pack_to_add_to(&self, known: &HashMap<String, Location>) -> u32 {
        let last = self.last_pack();
        let is_known = known.values().any(|location| location.pack == last);
        if is_known || self.index_standing() == IndexStanding::Whole {
            last
        } else {
            last + 1
        }
    }

    /// Read from the disk each time: a newer Atlas may have written there since this one started.
    fn index_standing(&self) -> IndexStanding {
        read_index(&self.dir.join(INDEX_FILE)).standing
    }

    fn appender<'a>(&self, packs: &'a mut Packs, adding: u64) -> io::Result<&'a mut Appender> {
        let full = packs
            .appender
            .as_ref()
            .is_some_and(|open| open.end + adding > PACK_LIMIT_BYTES);
        if packs.appender.is_none() || full {
            perform(Operation::MakeFolder, &self.dir, || {
                fs::create_dir_all(&self.dir)
            })?;
            let mut pack = packs
                .appender
                .as_ref()
                .map_or_else(|| self.pack_to_add_to(&packs.index), |open| open.pack + 1);
            let mut path = self.dir.join(pack_name(pack));
            if fs::metadata(&path).is_ok_and(|metadata| metadata.len() + adding > PACK_LIMIT_BYTES)
            {
                pack += 1;
                path = self.dir.join(pack_name(pack));
            }
            let open_to_append = |path: &Path| {
                perform(Operation::Create, path, || {
                    OpenOptions::new().create(true).append(true).open(path)
                })
            };
            let file = open_to_append(&path)?;
            let end = file.metadata()?.len();
            let index_path = self.dir.join(INDEX_FILE);
            let mut index = open_to_append(&index_path)?;
            // A line a crash or a full disk cut short would swallow the next one.
            if !ends_its_last_line(&index_path)? {
                write_whole(&mut index, b"\n", &self.dir)?;
            }
            packs.appender = Some(Appender {
                pack,
                file,
                end,
                index,
            });
        }
        packs
            .appender
            .as_mut()
            .ok_or_else(|| io::Error::other("no pack is open"))
    }

    /// Keeps `bytes` under `hash` unless a copy is already kept. Returns the bytes added.
    pub(crate) fn put(&self, hash: &str, bytes: &[u8]) -> io::Result<u64> {
        let mut packs = self.packs();
        if packs.index.contains_key(hash) {
            return Ok(0);
        }
        let appended = self.append(&mut packs, hash, bytes);
        if appended.is_err() {
            // A full disk may have taken part of the copy or of its line, so where the next one
            // starts is measured again instead of remembered.
            packs.appender = None;
        }
        let location = appended?;
        packs.index.insert(hash.to_string(), location);
        Ok(location.length)
    }

    fn append(&self, packs: &mut Packs, hash: &str, bytes: &[u8]) -> io::Result<Location> {
        let length = u64::try_from(bytes.len()).unwrap_or(u64::MAX);
        let appender = self.appender(packs, length)?;
        write_whole(&mut appender.file, bytes, &self.dir)?;
        let location = Location {
            pack: appender.pack,
            offset: appender.end,
            length,
        };
        appender.end += length;
        // The index line follows its bytes, so a line never names bytes not yet written.
        let line = format!(
            "{hash} {} {} {}\n",
            location.pack, location.offset, location.length
        );
        write_whole(&mut appender.index, line.as_bytes(), &self.dir)?;
        Ok(location)
    }

    /// Puts every copy appended so far, then the index lines naming them, on the disk. A scan or
    /// a record that names a copy is written after this, so a power cut never leaves a name whose
    /// bytes are lost.
    pub(crate) fn flush(&self) -> io::Result<()> {
        let packs = self.packs();
        if let Some(appender) = &packs.appender {
            flush(&self.dir, || appender.file.sync_data())?;
            flush(&self.dir, || appender.index.sync_data())?;
        }
        Ok(())
    }

    fn read_at(&self, location: Location) -> io::Result<Vec<u8>> {
        let mut file = File::open(self.dir.join(pack_name(location.pack)))?;
        file.seek(SeekFrom::Start(location.offset))?;
        let mut bytes = vec![0; usize::try_from(location.length).map_err(io::Error::other)?];
        file.read_exact(&mut bytes)?;
        Ok(bytes)
    }

    /// The bytes kept under `hash`, refused when they are missing or no longer hash to it. A copy
    /// that fails its check (a crash wrote the index line but not every byte) leaves the index, so
    /// the next `put` of the same bytes keeps them again; its new line is the one a reopen reads.
    pub(crate) fn get(&self, hash: &str) -> Result<Vec<u8>, UndoError> {
        let location = self
            .packs()
            .index
            .get(hash)
            .copied()
            .ok_or(UndoError::CopyDamaged)?;
        match self.read_at(location) {
            Ok(bytes) if content_hash(&bytes) == hash => Ok(bytes),
            _ => {
                self.packs().index.remove(hash);
                Err(UndoError::CopyDamaged)
            }
        }
    }

    /// Whether a copy is kept under `hash`, as far as the index knows.
    pub(crate) fn keeps(&self, hash: &str) -> bool {
        self.packs().index.contains_key(hash)
    }

    /// How many bytes the copy under `hash` takes, `None` when none is kept.
    pub(crate) fn length_of(&self, hash: &str) -> Option<u64> {
        self.packs().index.get(hash).map(|location| location.length)
    }

    /// Keeps only the copies named in `keep`: they are written to a new pack and every older pack
    /// is deleted. Returns how many copies were dropped: none while the index holds a line this
    /// build cannot read, since the packs may hold what that line names.
    pub(crate) fn sweep(&self, keep: &HashSet<&str>) -> Result<usize, UndoError> {
        let mut packs = self.packs();
        let dropped = packs
            .index
            .keys()
            .filter(|hash| !keep.contains(hash.as_str()))
            .count();
        if dropped == 0 || self.index_standing() == IndexStanding::HoldsUnread {
            return Ok(0);
        }
        let old: Vec<(String, Location)> = packs
            .index
            .iter()
            .filter(|(hash, _)| keep.contains(hash.as_str()))
            .map(|(hash, location)| (hash.clone(), *location))
            .collect();
        packs.appender = None;
        let pack = self.last_pack() + 1;
        let path = self.dir.join(pack_name(pack));
        let mut file = perform(Operation::Create, &path, || File::create(&path))?;
        let mut index_text = String::new();
        let mut index = HashMap::with_capacity(old.len());
        let mut end = 0;
        for (hash, location) in old {
            let Ok(bytes) = self.read_at(location) else {
                continue;
            };
            if content_hash(&bytes) != hash {
                continue;
            }
            write_whole(&mut file, &bytes, &path)?;
            index_text.push_str(&format!("{hash} {pack} {end} {}\n", location.length));
            index.insert(
                hash,
                Location {
                    pack,
                    offset: end,
                    length: location.length,
                },
            );
            end += location.length;
        }
        flush(&path, || file.sync_all())?;
        write_durably(&self.dir.join(INDEX_FILE), index_text.as_bytes())?;
        // Before the older packs go: one that cannot be deleted must not leave this launch looking for
        // copies in those that were.
        packs.index = index;
        for entry in fs::read_dir(&self.dir)?.flatten() {
            let name = entry.file_name();
            let older = name
                .to_str()
                .and_then(|name| name.strip_suffix(".pack")?.parse::<u32>().ok())
                .is_some_and(|number| number < pack);
            if older {
                let older = entry.path();
                perform(Operation::Remove, &older, || fs::remove_file(&older))?;
            }
        }
        Ok(dropped)
    }

    /// The bytes every pack takes on disk, for the cost a snapshot reports.
    pub(crate) fn size(&self) -> u64 {
        fs::read_dir(&self.dir)
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|entry| entry.metadata().ok())
            .map(|metadata| metadata.len())
            .sum()
    }
}
