//! No door opens where the system names no caller of a socket the way this crate checks it.

use std::io;
use std::path::Path;
use std::sync::Arc;

use machine_calls::process_key::ProcessKey;

use crate::{AllowedCall, AnswersTurn, Reach, Turn};

#[derive(Clone, Debug, Default)]
pub(crate) struct Folders;

impl Folders {
    pub(crate) const fn clear_left(_temporary: &Path) {}
}

#[derive(Debug)]
pub(crate) enum Served {}

impl Served {
    pub(crate) fn begin(_folders: &Folders, _desk: Arc<dyn AnswersTurn>) -> io::Result<Self> {
        Err(io::ErrorKind::Unsupported.into())
    }

    pub(crate) const fn socket(&self) -> &Path {
        match *self {}
    }

    pub(crate) const fn belongs_to(&self, _root: ProcessKey) {
        match *self {}
    }

    pub(crate) const fn turn_begins(&self, _turn: Turn) {
        match *self {}
    }

    pub(crate) fn allow_once(&self, _allowed: AllowedCall) {
        match *self {}
    }

    pub(crate) const fn narrows(&self, _may: Reach) {
        match *self {}
    }

    pub(crate) const fn turn_over(&self) {
        match *self {}
    }
}
