//! What the desk and the hooks of its terminals speak over: a socket in the folder of the run, or on Windows
//! a pipe with that folder's name. Neither can be opened by another account.

#[cfg(unix)]
mod unix;
#[cfg(windows)]
mod windows;

#[cfg(unix)]
use unix as of_this_system;
#[cfg(windows)]
use windows as of_this_system;

pub(super) use of_this_system::{
    Connection, Listener, Sources, Wakes, accept, listen_in, rest, write_by,
};
