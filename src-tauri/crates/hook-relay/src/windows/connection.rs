//! Atlas's end of one hook, with the calls that a Unix socket has.

use std::collections::VecDeque;
use std::io::{self, Read};
use std::net::Shutdown;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Instant;

use super::listener::Wake;
use super::overlapped::{Bell, Pipe};

const READ_AT_ONCE: usize = 64 * 1024;
/// A hook that writes more waits until this was taken.
const MOST_HELD: usize = 256 * 1024;

/// A clone is the same connection. It is closed as the last of them drops.
#[derive(Clone)]
pub struct Connection(Arc<Held>);

struct Held(Arc<Shared>);

struct Shared {
    came: Mutex<Came>,
    has_room: Condvar,
    stop: Bell,
    wake: Wake,
}

struct Came {
    bytes: VecDeque<u8>,
    /// The hook ended, or this end was closed.
    is_over: bool,
    /// None once this end was closed. What was written before stays there for the hook to read.
    pipe: Option<Arc<Pipe>>,
}

impl Shared {
    fn came(&self) -> MutexGuard<'_, Came> {
        self.came.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn close(&self) {
        {
            let mut came = self.came();
            came.is_over = true;
            came.pipe = None;
        }
        self.stop.ring();
        self.has_room.notify_all();
    }

    fn read_until_it_ends(&self, pipe: &Pipe) {
        let mut room = vec![0; READ_AT_ONCE];
        loop {
            {
                let is_full = |came: &mut Came| came.bytes.len() >= MOST_HELD && !came.is_over;
                let came = self.has_room.wait_while(self.came(), is_full);
                if came.unwrap_or_else(PoisonError::into_inner).is_over {
                    return;
                }
            }
            let read = pipe.reads(&mut room, &self.stop);
            let mut came = self.came();
            match read {
                Ok(read) if read > 0 => came.bytes.extend(room.iter().take(read)),
                _ => came.is_over = true,
            }
            let is_over = came.is_over;
            drop(came);
            (self.wake)();
            if is_over {
                return;
            }
        }
    }
}

impl Drop for Held {
    fn drop(&mut self) {
        self.0.close();
    }
}

impl Connection {
    /// `wake` is called whenever there is something to read, or its end.
    pub(super) fn over(pipe: Pipe, wake: Wake) -> io::Result<Self> {
        let pipe = Arc::new(pipe);
        let shared = Arc::new(Shared {
            came: Mutex::new(Came {
                bytes: VecDeque::new(),
                is_over: false,
                pipe: Some(Arc::clone(&pipe)),
            }),
            has_room: Condvar::new(),
            stop: Bell::new()?,
            wake,
        });
        let reads = Arc::clone(&shared);
        thread::Builder::new()
            .name("agent hook".into())
            .spawn(move || reads.read_until_it_ends(&pipe))?;
        Ok(Self(Arc::new(Held(shared))))
    }

    pub fn try_clone(&self) -> io::Result<Self> {
        Ok(self.clone())
    }

    /// Closes it for every clone. The hook still reads what was written before.
    pub fn shutdown(&self, _both: Shutdown) -> io::Result<()> {
        self.0.0.close();
        Ok(())
    }

    /// Writes all of `bytes` by `until`, or none of it counts.
    pub fn write_by(&self, until: Instant, bytes: &[u8]) -> Option<()> {
        let shared = &self.0.0;
        let mut rest = bytes;
        while !rest.is_empty() {
            let pipe = shared.came().pipe.clone()?;
            let taken = pipe.writes(rest, until, &shared.stop).ok()?;
            rest = rest.get(taken.max(1)..)?;
        }
        Some(())
    }
}

/// Never waits: where nothing came yet that is an error of its own kind, as with a socket.
impl Read for &Connection {
    fn read(&mut self, room: &mut [u8]) -> io::Result<usize> {
        let mut came = self.0.0.came();
        if came.bytes.is_empty() {
            return if came.is_over {
                Ok(0)
            } else {
                Err(io::ErrorKind::WouldBlock.into())
            };
        }
        let read = came.bytes.read(room);
        drop(came);
        self.0.0.has_room.notify_all();
        read
    }
}
