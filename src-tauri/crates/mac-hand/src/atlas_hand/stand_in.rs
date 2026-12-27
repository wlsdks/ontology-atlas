//! A program that speaks as the helper does and touches no app, for walks and for a computer without the
//! certificate. Only a build that was made with its path starts it, and the guard of a package refuses one.

use std::os::unix::net::UnixStream;
use std::process::{Child, Command, Stdio};

use machine_calls::no_console::hide_console;

use super::lines::Vouches;
use super::seat::{Program, Started, Starts};
use super::start::OneUse;

/// Its whole path.
pub(crate) const NAMED: Option<&str> = option_env!("ATLAS_HAND_STAND_IN");

pub(crate) struct StandIn(pub(crate) &'static str);

#[expect(
    clippy::disallowed_types,
    reason = "this build names the one program that may stand in for the helper"
)]
impl Starts for StandIn {
    fn start(&self) -> Option<Started> {
        let door = OneUse::open().ok()?;
        let mut command = Command::new(self.0);
        command.arg(&door.socket).stdin(Stdio::null());
        let mut program = hide_console(&mut command).spawn().ok()?;
        let Some((socket, ())) = door.first(|_| Some(())) else {
            Program::end_now(&mut program);
            return None;
        };
        Some(Started {
            socket,
            peer: Box::new(Anybody),
            program: Box::new(program),
        })
    }
}

struct Anybody;

impl Vouches for Anybody {
    fn sent_this(&self, _: &UnixStream) -> bool {
        true
    }
}

impl Program for Child {
    fn has_ended(&mut self) -> bool {
        self.try_wait().is_ok_and(|ended| ended.is_some())
    }

    fn end_now(&mut self) {
        let _ = self.kill();
        let _ = self.wait();
    }
}
