use std::collections::VecDeque;
use std::io;
use std::os::windows::ffi::OsStrExt as _;
use std::path::Path;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Duration;

use super::account::ForThisAccount;
use super::connection::Connection;
use super::overlapped::{Bell, Pipe, Which};
use super::pipe_of;

/// Is called from other threads whenever something came.
pub type Wake = Arc<dyn Fn() + Send + Sync>;

/// More wait at the pipe.
const MOST_WAITING: usize = 64;
const AFTER_A_FAILURE: Duration = Duration::from_millis(200);

/// Hears the hooks of one run, until it drops.
pub struct Listener(Arc<Shared>);

struct Shared {
    joined: Mutex<Joined>,
    has_room: Condvar,
    stop: Bell,
    wake: Wake,
}

#[derive(Default)]
struct Joined {
    waiting: VecDeque<Connection>,
    is_over: bool,
}

impl Shared {
    fn joined(&self) -> MutexGuard<'_, Joined> {
        self.joined.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Listener {
    /// `folder` is that of the run.
    pub fn bind(folder: &Path, wake: Wake) -> io::Result<Self> {
        let name: Vec<u16> = pipe_of(folder)?.encode_wide().chain([0]).collect();
        let account = ForThisAccount::with(";GA")?;
        let first = Pipe::made(&name, &account, Which::First)?;
        let shared = Arc::new(Shared {
            joined: Mutex::default(),
            has_room: Condvar::new(),
            stop: Bell::new()?,
            wake,
        });
        let hears = Arc::clone(&shared);
        thread::Builder::new()
            .name("agent hooks join".into())
            .spawn(move || hears.until_it_drops(first, &name, &account))?;
        Ok(Self(shared))
    }

    /// Never waits, as a socket that was told so.
    pub fn accept(&self) -> io::Result<Connection> {
        let next = self.0.joined().waiting.pop_front();
        self.0.has_room.notify_all();
        next.ok_or_else(|| io::ErrorKind::WouldBlock.into())
    }
}

impl Drop for Listener {
    fn drop(&mut self) {
        self.0.joined().is_over = true;
        self.0.stop.ring();
        self.0.has_room.notify_all();
    }
}

impl Shared {
    fn until_it_drops(&self, first: Pipe, name: &[u16], account: &ForThisAccount) {
        let mut free = Some(first);
        loop {
            {
                let is_full =
                    |joined: &mut Joined| joined.waiting.len() >= MOST_WAITING && !joined.is_over;
                let joined = self.has_room.wait_while(self.joined(), is_full);
                if joined.unwrap_or_else(PoisonError::into_inner).is_over {
                    return;
                }
            }
            let next = free.take();
            let next = next.or_else(|| Pipe::made(name, account, Which::Another).ok());
            let Some(pipe) = next else {
                thread::sleep(AFTER_A_FAILURE);
                continue;
            };
            if pipe.is_joined(&self.stop).is_err() {
                if !self.joined().is_over {
                    thread::sleep(AFTER_A_FAILURE);
                }
                continue;
            }
            // Before this one is given away: with none left the name would be gone, and a hook would find nobody.
            free = Pipe::made(name, account, Which::Another).ok();
            if let Ok(connection) = Connection::over(pipe, Arc::clone(&self.wake)) {
                self.joined().waiting.push_back(connection);
                (self.wake)();
            }
        }
    }
}
