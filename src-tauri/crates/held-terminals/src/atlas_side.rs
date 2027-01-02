//! What Atlas does with the holder: as it leaves it starts one and gives it the terminals, and the next Atlas
//! finds that one by its folder and takes them back.

use std::fs;
use std::io;
use std::os::fd::{BorrowedFd, OwnedFd};
use std::os::unix::ffi::OsStrExt as _;
use std::os::unix::fs::{MetadataExt as _, PermissionsExt as _};
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

use serde::de::IgnoredAny;
use serde_json::Value;
use tempfile::TempDir;

use crate::SOCKET;
use crate::history::{History, Parts};
use crate::holder::HOLDS;
use crate::wire::{OfItsAtlas, OfTheHolder, OfTheNext, Received, Span, VERSION, hear, say};

const ANSWERS_WITHIN: Duration = Duration::from_secs(5);
/// An Atlas that an update started may come while the one before it still closes.
const LEAVES_WITHIN: Duration = Duration::from_secs(3);
const LOOKS_AGAIN_AFTER: Duration = Duration::from_millis(50);
/// A holder that starts has a folder a moment before it has a socket.
const STARTS_WITHIN: Duration = Duration::from_secs(10);

/// One terminal as Atlas leaves it.
pub struct Leaves<'a> {
    pub id: &'a str,
    pub side: BorrowedFd<'a>,
    /// Held locked as long as anybody has the run's folder.
    pub lock: Option<BorrowedFd<'a>>,
    pub note: Value,
    pub drawn: Parts,
}

/// One terminal that went on without Atlas.
pub struct Found {
    pub id: String,
    pub note: Value,
    pub side: OwnedFd,
    pub lock: Option<OwnedFd>,
    pub history: History,
    /// The place in what is held up to which Atlas had read before it left.
    pub read_to: usize,
    /// Nothing is missing between that place and now.
    pub is_whole: bool,
    pub drew: Vec<Span>,
}

/// The terminals that one Atlas left. Their holder has them as well until [`Taken::has_them`], so that nothing
/// ends where this Atlas fails before.
pub struct Taken {
    /// In milliseconds since the Unix epoch.
    pub left_at: u64,
    pub terminals: Vec<Found>,
    from: UnixStream,
}

impl Taken {
    /// Said once every one of them is read here.
    pub fn has_them(&self) -> io::Result<()> {
        say(&self.from, &OfTheNext::Took, b"", &[])
    }
}

/// Leaves the terminals to a program of their own, which reads them from here on: the caller reads none of them
/// any more, and then closes its own. An error means that nobody else has them, so they end with Atlas.
/// `program` is the one that calls [`crate::run`], and `of` what the next Atlas will name in [`take`].
pub fn leave(program: &Path, of: &Path, leaving: &[Leaves<'_>]) -> io::Result<()> {
    let mut holder = Starting::new(program, of)?;
    let left = leave_to(&holder.to, leaving);
    if left.is_err() {
        // It is a child of this Atlas alone, and lets go of what it has.
        let _ = holder.program.kill();
        let _ = holder.program.wait();
        let _ = fs::remove_dir_all(&holder.folder);
    }
    left
}

fn leave_to(to: &UnixStream, leaving: &[Leaves<'_>]) -> io::Result<()> {
    for one in leaving {
        let leaves = OfItsAtlas::Leaves {
            id: one.id.to_owned(),
            note: one.note.clone(),
            settings: one.drawn.settings.len(),
            seen: one.drawn.seen,
        };
        let bytes = [one.drawn.settings.as_slice(), &one.drawn.held].concat();
        let files: Vec<_> = [Some(one.side), one.lock].into_iter().flatten().collect();
        say(to, &leaves, &bytes, &files)?;
    }
    say(to, &OfItsAtlas::IsAll, b"", &[])?;
    // Until the other side has them, a file on its way may close as this side closes.
    match hear::<OfTheHolder>(to)?.words {
        OfTheHolder::Has { terminals } if terminals == leaving.len() => Ok(()),
        _ => Err(io::ErrorKind::InvalidData.into()),
    }
}

struct Starting {
    program: Child,
    to: UnixStream,
    folder: PathBuf,
}

impl Starting {
    fn new(program: &Path, of: &Path) -> io::Result<Self> {
        let folder = tempfile::Builder::new()
            .prefix(&prefix(of))
            .permissions(fs::Permissions::from_mode(0o700))
            .tempdir()?;
        let (to, its_end) = UnixStream::pair()?;
        to.set_read_timeout(Some(ANSWERS_WITHIN))?;
        to.set_write_timeout(Some(ANSWERS_WITHIN))?;
        let program = Command::new(program)
            .arg(HOLDS)
            .arg(folder.path())
            .env_clear()
            .current_dir("/")
            .stdin(Stdio::from(OwnedFd::from(its_end)))
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()?;
        // From here on the folder is the holder's, which takes it away as it ends.
        Ok(Self {
            program,
            to,
            folder: TempDir::keep(folder),
        })
    }
}

/// The next Atlas may be another version, so the name follows from the path by FNV-1a, which stays as it is.
fn prefix(of: &Path) -> String {
    const START: u32 = 0x811c_9dc5;
    const PRIME: u32 = 0x0100_0193;
    let bytes = of.as_os_str().as_bytes().iter();
    let hash = bytes.fold(START, |hash, byte| {
        (hash ^ u32::from(*byte)).wrapping_mul(PRIME)
    });
    format!("atlas-held-{hash:08x}-")
}

/// What an Atlas of the same app data left, a holder each: two where one of them could not be taken before.
pub fn take(of: &Path) -> Vec<Taken> {
    let prefix = prefix(of);
    let Ok(entries) = fs::read_dir(std::env::temp_dir()) else {
        return Vec::new();
    };
    let named = entries.flatten().filter(|entry| {
        entry
            .file_name()
            .to_str()
            .is_some_and(|name| name.starts_with(&prefix))
    });
    named
        .map(|entry| entry.path())
        .filter(|folder| is_ours_alone(folder))
        .filter_map(|folder| take_from(&folder))
        .collect()
}

fn is_ours_alone(folder: &Path) -> bool {
    fs::symlink_metadata(folder).is_ok_and(|entry| {
        entry.is_dir()
            && entry.uid() == rustix::process::getuid().as_raw()
            && entry.mode().trailing_zeros() >= 6
    })
}

fn take_from(folder: &Path) -> Option<Taken> {
    let since = Instant::now();
    loop {
        let Ok(from) = UnixStream::connect(folder.join(SOCKET)) else {
            clear_a_dead_one(folder);
            return None;
        };
        match taken(from) {
            Ok(None) if since.elapsed() < LEAVES_WITHIN => thread::sleep(LOOKS_AGAIN_AFTER),
            Ok(taken) => return taken,
            Err(_) => return None,
        }
    }
}

/// `None` while the one that leaves is still there.
fn taken(from: UnixStream) -> io::Result<Option<Taken>> {
    from.set_read_timeout(Some(ANSWERS_WITHIN))?;
    from.set_write_timeout(Some(ANSWERS_WITHIN))?;
    say(&from, &OfTheNext::Takes { version: VERSION }, b"", &[])?;
    let (left_at, count) = match hear::<OfTheHolder>(&from)?.words {
        OfTheHolder::Busy => return Ok(None),
        OfTheHolder::Gives {
            version: VERSION,
            left_at,
            terminals,
        } => (left_at, terminals),
        // Nobody else would ever take them, and they would run on with no one who sees them.
        OfTheHolder::Gives {
            terminals, left_at, ..
        } => {
            for _ in 0..terminals {
                drop(hear::<IgnoredAny>(&from)?);
            }
            say(&from, &OfTheNext::Took, b"", &[])?;
            return Ok(Some(Taken {
                left_at,
                terminals: Vec::new(),
                from,
            }));
        }
        _ => return Err(io::ErrorKind::InvalidData.into()),
    };
    let terminals = (0..count)
        .map(|_| found(hear::<OfTheHolder>(&from)?))
        .collect::<io::Result<_>>()?;
    Ok(Some(Taken {
        left_at,
        terminals,
        from,
    }))
}

fn found(said: Received<OfTheHolder>) -> io::Result<Found> {
    let broken = || io::Error::from(io::ErrorKind::InvalidData);
    let OfTheHolder::Terminal {
        id,
        note,
        settings,
        seen,
        read_to,
        is_whole,
        drew,
    } = said.words
    else {
        return Err(broken());
    };
    let mut files = said.files.into_iter();
    let side = files.next().ok_or_else(broken)?;
    let (settings, held) = said.bytes.split_at_checked(settings).ok_or_else(broken)?;
    Ok(Found {
        id,
        note,
        side,
        lock: files.next(),
        history: History::of(settings, held, seen),
        read_to,
        is_whole,
        drew,
    })
}

/// Nobody listens there: the holder was killed, or the computer started again.
fn clear_a_dead_one(folder: &Path) {
    let changed = fs::symlink_metadata(folder).and_then(|entry| entry.modified());
    let age = changed.map(|at| SystemTime::now().duration_since(at).unwrap_or_default());
    if age.is_ok_and(|age| age > STARTS_WITHIN) {
        let _ = fs::remove_dir_all(folder);
    }
}

#[cfg(test)]
mod tests {
    use std::os::fd::AsFd as _;

    use super::*;

    #[test]
    fn a_holder_of_another_version_is_told_that_it_may_go_and_its_terminals_close() {
        let (ours, its) = UnixStream::pair().unwrap();
        let (left_open, mut hears_the_end) = UnixStream::pair().unwrap();
        let later = thread::spawn(move || {
            hear::<OfTheNext>(&its).unwrap();
            let gives = OfTheHolder::Gives {
                version: VERSION + 1,
                left_at: 7,
                terminals: 1,
            };
            say(&its, &gives, b"", &[]).unwrap();
            let words = serde_json::json!({ "is": "somethingNew" });
            say(&its, &words, b"drawn", &[left_open.as_fd()]).unwrap();
            drop(left_open);
            hear::<OfTheNext>(&its).unwrap().words
        });
        let taken = taken(ours).unwrap().unwrap();
        assert!(taken.terminals.is_empty());
        assert!(matches!(later.join().unwrap(), OfTheNext::Took));
        hears_the_end.set_read_timeout(Some(ANSWERS_WITHIN)).unwrap();
        let read = io::Read::read(&mut hears_the_end, &mut [0]);
        assert_eq!(read.unwrap(), 0, "the terminal is still open");
    }
}
