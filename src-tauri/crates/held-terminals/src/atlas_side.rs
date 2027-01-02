//! What Atlas does with the holder: as it leaves it starts one and gives it the terminals, and the next Atlas
//! finds that one by its folder and takes them back.

use std::fs;
use std::io;
use std::net::Shutdown;
use std::os::fd::{BorrowedFd, OwnedFd};
use std::os::unix::ffi::OsStrExt as _;
use std::os::unix::fs::PermissionsExt as _;
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

use serde::de::IgnoredAny;
use serde_json::Value;
use tempfile::TempDir;
use uuid::Uuid;

use crate::history::{History, Parts};
use crate::holder::HOLDS;
use crate::talk::{Other, Own, Talk};
use crate::wire::{OfItsAtlas, OfTheHolder, OfTheNext, Received, Span, VERSION, hear, say};
use crate::{SOCKET, is_ours_alone};

/// To a first word. The holder reads its terminals between two words at most.
const ANSWERS_WITHIN: Duration = Duration::from_secs(5);
/// For all that is said after it. The holder waits longer.
const GIVES_WITHIN: Duration = Duration::from_secs(20);
/// Far more than a person has open. So many bytes more than they draw are read from none.
const MOST_TERMINALS: usize = 256;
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
    from: Talk,
}

impl Taken {
    /// Said once every one of them can be read here, and before any is: two that read one terminal get half of it
    /// each. An error means that the holder may still read them.
    pub fn has_them(&mut self) -> io::Result<()> {
        self.from.goes_on_for(ANSWERS_WITHIN);
        say(&self.from, &OfTheNext::Took, b"", &[])?;
        match hear::<OfTheHolder>(&self.from) {
            Ok(Received {
                words: OfTheHolder::LetGo,
                ..
            }) => {
                // It waits for that, and then ends.
                let _ = self.from.socket.shutdown(Shutdown::Both);
                Ok(())
            }
            Ok(_) => Err(io::ErrorKind::InvalidData.into()),
            // It is gone, and nobody else reads them.
            Err(error) if error.kind() == io::ErrorKind::UnexpectedEof => Ok(()),
            Err(error) => Err(error),
        }
    }
}

/// Why nothing came of a folder that may be a holder's.
#[derive(Debug)]
pub enum NotTaken {
    /// The program there is no holder of this Atlas.
    Stranger,
    /// A holder is there, and keeps what it holds.
    StaysHeld(io::Error),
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

fn leave_to(to: &Talk, leaving: &[Leaves<'_>]) -> io::Result<()> {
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
    to: Talk,
    folder: PathBuf,
}

impl Starting {
    fn new(program: &Path, of: &Path) -> io::Result<Self> {
        let folder = tempfile::Builder::new()
            .prefix(&prefix(of))
            .permissions(fs::Permissions::from_mode(0o700))
            .tempdir()?;
        let (to, its_end) = UnixStream::pair()?;
        let program = stays_there(program, folder.path())?;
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
            to: Talk::within(to, GIVES_WITHIN),
            folder: TempDir::keep(folder),
        })
    }
}

/// An AppImage's own files go as its app ends, so the holder runs from a copy beside its socket.
fn stays_there(program: &Path, folder: &Path) -> io::Result<PathBuf> {
    if !cfg!(target_os = "linux") || std::env::var_os("APPIMAGE").is_none() {
        return Ok(program.to_path_buf());
    }
    copied(program, folder)
}

fn copied(program: &Path, folder: &Path) -> io::Result<PathBuf> {
    let copy = folder.join("holds");
    fs::copy(program, &copy)?;
    Ok(copy)
}

/// The next Atlas may be another version, so the name follows from the path by FNV-1a, which stays as it is.
/// It is short, since the path of a socket is.
fn prefix(of: &Path) -> String {
    const START: u32 = 0x811c_9dc5;
    const PRIME: u32 = 0x0100_0193;
    let bytes = of.as_os_str().as_bytes().iter();
    let hash = bytes.fold(START, |hash, byte| {
        (hash ^ u32::from(*byte)).wrapping_mul(PRIME)
    });
    format!("atlas-{hash:08x}-")
}

/// What an Atlas of the same app data left, a holder each: two where one of them could not be taken before. Each is
/// asked only as the iterator comes to it, since it waits for [`Taken::has_them`] and no other one may keep it.
pub fn take(of: &Path) -> impl Iterator<Item = Result<Taken, NotTaken>> + use<> {
    let prefix = prefix(of);
    let entries = fs::read_dir(std::env::temp_dir());
    let named = entries.into_iter().flatten().flatten().filter(|entry| {
        entry
            .file_name()
            .to_str()
            .is_some_and(|name| name.starts_with(&prefix))
    });
    let folders: Vec<_> = named
        .map(|entry| entry.path())
        .filter(|folder| is_ours_alone(folder))
        .collect();
    let own = Own::read();
    folders
        .into_iter()
        .filter_map(move |folder| take_from(&folder, &own).transpose())
}

/// `None` where nobody is there.
fn take_from(folder: &Path, own: &Own) -> Result<Option<Taken>, NotTaken> {
    let since = Instant::now();
    loop {
        let Ok(socket) = UnixStream::connect(folder.join(SOCKET)) else {
            clear_a_dead_one(folder);
            return Ok(None);
        };
        let mut from = Talk::within(socket, ANSWERS_WITHIN);
        from.is_with(Other::Holder, own)
            .map_err(|_| NotTaken::Stranger)?;
        match taken(from) {
            Ok(None) if since.elapsed() < LEAVES_WITHIN => thread::sleep(LOOKS_AGAIN_AFTER),
            Ok(None) => return Err(NotTaken::StaysHeld(io::ErrorKind::WouldBlock.into())),
            Ok(taken) => return Ok(taken),
            Err(error) => return Err(NotTaken::StaysHeld(error)),
        }
    }
}

/// `None` while the one that leaves is still there.
fn taken(mut from: Talk) -> io::Result<Option<Taken>> {
    let broken = || io::Error::from(io::ErrorKind::InvalidData);
    let word = match hear::<OfTheHolder>(&from)?.words {
        OfTheHolder::Busy => return Ok(None),
        OfTheHolder::Asks { word } => word,
        _ => return Err(broken()),
    };
    let asks = Uuid::new_v4().to_string();
    let takes = OfTheNext::Takes {
        version: VERSION,
        word,
        asks: asks.clone(),
    };
    say(&from, &takes, b"", &[])?;
    from.goes_on_for(GIVES_WITHIN);
    let (left_at, count) = match hear::<OfTheHolder>(&from)?.words {
        OfTheHolder::Gives {
            word, terminals, ..
        } if word != asks || terminals > MOST_TERMINALS => return Err(broken()),
        OfTheHolder::Gives {
            version: VERSION,
            left_at,
            terminals,
            ..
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
        _ => return Err(broken()),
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
        // macOS refuses it once the other end is gone.
        let limit = Some(ANSWERS_WITHIN);
        hears_the_end.set_read_timeout(limit).unwrap();
        let later = thread::spawn(move || {
            let its = Talk::within(its, ANSWERS_WITHIN);
            let asks = OfTheHolder::Asks { word: "one".into() };
            say(&its, &asks, b"", &[]).unwrap();
            let OfTheNext::Takes { word, asks, .. } = hear(&its).unwrap().words else {
                panic!("another word");
            };
            assert_eq!(word, "one");
            let gives = OfTheHolder::Gives {
                version: VERSION + 1,
                word: asks,
                left_at: 7,
                terminals: 1,
            };
            say(&its, &gives, b"", &[]).unwrap();
            let words = serde_json::json!({ "is": "somethingNew" });
            say(&its, &words, b"drawn", &[left_open.as_fd()]).unwrap();
            drop(left_open);
            hear::<OfTheNext>(&its).unwrap().words
        });
        let taken = taken(Talk::within(ours, ANSWERS_WITHIN)).unwrap().unwrap();
        assert!(taken.terminals.is_empty());
        assert!(matches!(later.join().unwrap(), OfTheNext::Took));
        let read = io::Read::read(&mut hears_the_end, &mut [0]);
        assert_eq!(read.unwrap(), 0, "the terminal is still open");
    }

    #[test]
    fn a_copy_runs_once_the_program_it_was_made_of_is_gone() {
        let folder = tempfile::tempdir().unwrap();
        let program = folder.path().join("image");
        fs::write(&program, "#!/bin/sh\nexit 7\n").unwrap();
        fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();
        let copy = copied(&program, folder.path()).unwrap();
        fs::remove_file(&program).unwrap();
        assert_eq!(Command::new(copy).status().unwrap().code(), Some(7));
    }

    #[test]
    fn one_that_does_not_say_the_word_again_gives_nothing() {
        let (ours, its) = UnixStream::pair().unwrap();
        let its = Talk::within(its, ANSWERS_WITHIN);
        let asks = OfTheHolder::Asks { word: "one".into() };
        say(&its, &asks, b"", &[]).unwrap();
        // Written before it could know what it has to say.
        let gives = OfTheHolder::Gives {
            version: VERSION,
            word: "guessed".into(),
            left_at: 7,
            terminals: 0,
        };
        say(&its, &gives, b"", &[]).unwrap();
        let refused = taken(Talk::within(ours, ANSWERS_WITHIN));
        assert_eq!(
            refused.err().map(|why| why.kind()),
            Some(io::ErrorKind::InvalidData)
        );
    }
}
