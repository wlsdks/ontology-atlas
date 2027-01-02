//! The program that keeps the terminals open. It reads what the programs draw, so that none of them stands
//! still, and holds the newest of it in memory. It types nothing, answers nothing, starts nothing and writes nothing of it anywhere. It ends with
//! the last terminal it holds, or once the next Atlas has them.

use std::ffi::OsString;
use std::fs::{self, File};
use std::io::{self, Read as _};
use std::os::fd::{AsFd as _, OwnedFd};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use rustix::event::{PollFd, PollFlags, Timespec, poll};
use serde_json::Value;

use crate::SOCKET;
use crate::history::History;
use crate::wire::{OfItsAtlas, OfTheHolder, OfTheNext, Received, Span, VERSION, hear, say};

/// Before the holder's own folder.
pub(crate) const HOLDS: &str = "--hold-terminals";

const READ_AT_ONCE: usize = 64 * 1024;
/// A program that says nothing for so long had stopped: an agent at work draws every second.
const PAUSE: u64 = 20_000;
const MOST_SPANS: usize = 400;
/// The next Atlas hears or says each part within this, or the terminals stay here.
const SAYS_WITHIN: Duration = Duration::from_secs(5);
/// The system clears its temporary folder of what nobody touched for three days.
const TOUCHES_EVERY: Duration = Duration::from_hours(1);

struct Terminal {
    id: String,
    note: Value,
    side: File,
    lock: Option<OwnedFd>,
    history: History,
    /// The place up to which Atlas itself read.
    read_to: u64,
    drew: Vec<Span>,
}

struct Holder {
    /// `None` once it has left.
    its_atlas: Option<UnixStream>,
    listener: UnixListener,
    terminals: Vec<Terminal>,
    left_at: u64,
}

/// Holds terminals, where the program was started for that, until none is left; `None` where it was not.
/// Its Atlas is at the other end of its standard input.
pub fn run(mut arguments: impl Iterator<Item = OsString>) -> Option<i32> {
    if arguments.next()? != HOLDS {
        return None;
    }
    let folder = PathBuf::from(arguments.next()?);
    // A terminal the person closes, and Atlas's own end, are none of this program's.
    let _ = rustix::process::setsid();
    let _ = std::env::set_current_dir("/");
    let code = match hold(&folder) {
        Ok(()) => 0,
        Err(_) => 1,
    };
    let _ = fs::remove_dir_all(&folder);
    Some(code)
}

fn hold(folder: &Path) -> io::Result<()> {
    let its_atlas = UnixStream::from(io::stdin().as_fd().try_clone_to_owned()?);
    // Refused where Atlas is gone already, and then neither waits.
    let _ = its_atlas.set_read_timeout(Some(SAYS_WITHIN));
    let _ = its_atlas.set_write_timeout(Some(SAYS_WITHIN));
    let listener = UnixListener::bind(folder.join(SOCKET))?;
    listener.set_nonblocking(true)?;
    let mut holder = Holder {
        its_atlas: Some(its_atlas),
        listener,
        terminals: Vec::new(),
        left_at: 0,
    };
    let mut buffer = vec![0; READ_AT_ONCE];
    let mut touched_at = Instant::now();
    while holder.its_atlas.is_some() || !holder.terminals.is_empty() {
        holder.goes_on(&mut buffer)?;
        if touched_at.elapsed() >= TOUCHES_EVERY {
            touch(folder);
            touched_at = Instant::now();
        }
    }
    Ok(())
}

impl Holder {
    fn goes_on(&mut self, buffer: &mut [u8]) -> io::Result<()> {
        let happened = self.wait()?;
        if happened.its_atlas {
            self.hears_its_atlas();
        }
        // From the last, so that the places before stay as they are.
        for place in happened.terminals.into_iter().rev() {
            let is_open = self
                .terminals
                .get_mut(place)
                .is_some_and(|terminal| terminal.reads(buffer, now()));
            if !is_open {
                self.terminals.remove(place);
            }
        }
        if happened.listener
            && let Ok((next, _)) = self.listener.accept()
        {
            // One that breaks off leaves all as it was.
            let _ = self.gives_to(&next);
        }
        Ok(())
    }

    fn wait(&self) -> io::Result<Happened> {
        let mut sources = vec![PollFd::new(&self.listener, PollFlags::IN)];
        if let Some(its_atlas) = &self.its_atlas {
            sources.push(PollFd::new(its_atlas, PollFlags::IN));
        } else {
            let sides = self.terminals.iter().map(|one| &one.side);
            sources.extend(sides.map(|side| PollFd::new(side, PollFlags::IN)));
        }
        let limit = Timespec::try_from(TOUCHES_EVERY).ok();
        match poll(&mut sources, limit.as_ref()) {
            Ok(_) | Err(rustix::io::Errno::INTR) => {}
            Err(error) => return Err(error.into()),
        }
        let mut told = sources.iter().map(|source| !source.revents().is_empty());
        let listener = told.next().unwrap_or(false);
        let its_atlas = self.its_atlas.is_some() && told.next().unwrap_or(false);
        let terminals = told.enumerate().filter(|(_, is_told)| *is_told);
        Ok(Happened {
            listener,
            its_atlas,
            terminals: terminals.map(|(place, _)| place).collect(),
        })
    }

    fn hears_its_atlas(&mut self) {
        match self.its_atlas.as_ref().map(hear::<OfItsAtlas>) {
            Some(Ok(Received {
                words:
                    OfItsAtlas::Leaves {
                        id,
                        note,
                        settings,
                        seen,
                    },
                bytes,
                files,
            })) => {
                let mut files = files.into_iter();
                if let Some(side) = files.next()
                    && let Some((settings, held)) = bytes.split_at_checked(settings)
                {
                    let history = History::of(settings, held, seen);
                    self.terminals.push(Terminal {
                        id,
                        note,
                        side: File::from(side),
                        lock: files.next(),
                        read_to: history.end(),
                        history,
                        drew: Vec::new(),
                    });
                }
            }
            all => {
                let its_atlas = self.its_atlas.take();
                self.left_at = now();
                // One that broke off before it said all is gone, and what it left goes on just so.
                if let Some(its_atlas) = its_atlas.filter(|_| matches!(all, Some(Ok(_)))) {
                    let terminals = self.terminals.len();
                    let _ = say(&its_atlas, &OfTheHolder::Has { terminals }, b"", &[]);
                }
            }
        }
    }

    /// All of them or none: until the next Atlas says that it has them, they are held here as well.
    fn gives_to(&mut self, next: &UnixStream) -> io::Result<()> {
        next.set_nonblocking(false)?;
        next.set_read_timeout(Some(SAYS_WITHIN))?;
        next.set_write_timeout(Some(SAYS_WITHIN))?;
        if self.its_atlas.is_some() {
            return say(next, &OfTheHolder::Busy, b"", &[]);
        }
        if !is_an_atlas(next) {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        let OfTheNext::Takes { .. } = hear::<OfTheNext>(next)?.words else {
            return Err(io::ErrorKind::InvalidData.into());
        };
        let gives = OfTheHolder::Gives {
            version: VERSION,
            left_at: self.left_at,
            terminals: self.terminals.len(),
        };
        say(next, &gives, b"", &[])?;
        for terminal in &self.terminals {
            terminal.goes_to(next)?;
        }
        if let OfTheNext::Took = hear::<OfTheNext>(next)?.words {
            self.terminals.clear();
        }
        Ok(())
    }
}

struct Happened {
    listener: bool,
    its_atlas: bool,
    terminals: Vec<usize>,
}

impl Terminal {
    /// Whether the terminal is still open.
    fn reads(&mut self, buffer: &mut [u8], now: u64) -> bool {
        match (&self.side).read(buffer) {
            Ok(0) => false,
            Ok(read) => {
                self.history.add(buffer.get(..read).unwrap_or_default());
                note_when(&mut self.drew, now);
                true
            }
            Err(error) => matches!(
                error.kind(),
                io::ErrorKind::Interrupted | io::ErrorKind::WouldBlock
            ),
        }
    }

    fn goes_to(&self, next: &UnixStream) -> io::Result<()> {
        let parts = self.history.parts();
        let words = OfTheHolder::Terminal {
            id: self.id.clone(),
            note: self.note.clone(),
            settings: parts.settings.len(),
            seen: parts.seen,
            read_to: self.history.index(self.read_to),
            is_whole: self.history.holds_from(self.read_to),
            drew: self.drew.clone(),
        };
        let mut bytes = parts.settings;
        bytes.extend(parts.held);
        let files = [
            Some(self.side.as_fd()),
            self.lock.as_ref().map(OwnedFd::as_fd),
        ];
        let files: Vec<_> = files.into_iter().flatten().collect();
        say(next, &words, &bytes, &files)
    }
}

fn note_when(drew: &mut Vec<Span>, now: u64) {
    match drew.last_mut() {
        Some(last) if now.saturating_sub(last.to) <= PAUSE => last.to = now,
        _ => drew.push(Span { from: now, to: now }),
    }
    if drew.len() > MOST_SPANS {
        join_the_nearest(drew);
    }
}

/// The two with the shortest pause between them become one.
fn join_the_nearest(drew: &mut Vec<Span>) {
    let pauses = drew.iter().zip(drew.iter().skip(1));
    let shortest = pauses
        .enumerate()
        .min_by_key(|(_, (before, after))| after.from.saturating_sub(before.to));
    let Some(place) = shortest.map(|(place, _)| place) else {
        return;
    };
    let after = drew.remove(place + 1);
    if let Some(before) = drew.get_mut(place) {
        before.to = after.to;
    }
}

/// A build without a certificate knows nobody by one, and there the folder of the socket alone keeps others out.
#[cfg(target_os = "macos")]
fn is_an_atlas(next: &UnixStream) -> bool {
    use machine_calls::signed_by::{NotServed, Side, SignedPeer};
    !matches!(SignedPeer::of(next, Side::Atlas), Err(NotServed::Stranger))
}

#[cfg(not(target_os = "macos"))]
const fn is_an_atlas(_next: &UnixStream) -> bool {
    true
}

fn now() -> u64 {
    let since = SystemTime::now().duration_since(UNIX_EPOCH);
    since.map_or(0, |since| {
        u64::try_from(since.as_millis()).unwrap_or(u64::MAX)
    })
}

fn touch(folder: &Path) {
    let now = rustix::fs::Timestamps {
        last_access: rustix::fs::Timespec {
            tv_sec: 0,
            tv_nsec: rustix::fs::UTIME_NOW,
        },
        last_modification: rustix::fs::Timespec {
            tv_sec: 0,
            tv_nsec: rustix::fs::UTIME_NOW,
        },
    };
    for path in [folder.to_path_buf(), folder.join(SOCKET)] {
        let _ = rustix::fs::utimensat(
            rustix::fs::CWD,
            &path,
            &now,
            rustix::fs::AtFlags::SYMLINK_NOFOLLOW,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_pause_parts_two_spans_and_a_long_night_keeps_its_longest_pauses() {
        let mut drew = Vec::new();
        for at in [0, 1_000, PAUSE, 100_000, 101_000] {
            note_when(&mut drew, at);
        }
        let spans: Vec<_> = drew.iter().map(|span| (span.from, span.to)).collect();
        assert_eq!(spans, [(0, PAUSE), (100_000, 101_000)]);

        let long = 60 * 60 * 1_000;
        let mut night = vec![Span { from: 0, to: 0 }];
        for turn in 0..MOST_SPANS as u64 * 2 {
            note_when(&mut night, long + turn * 2 * PAUSE);
        }
        assert_eq!(night.len(), MOST_SPANS);
        assert_eq!(night.first(), Some(&Span { from: 0, to: 0 }));
    }
}
