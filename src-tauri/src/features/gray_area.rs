//! Whether the documents a person chose still say what the connected code does. All of it is the crate
//! of the same name; it reads the folders a person granted and asks nothing else of the app.

use tauri::{AppHandle, Runtime};

pub(super) use ::gray_area::operations;
use ::gray_area::reads::Reads;

pub(super) struct Needs;

impl Needs {
    pub(super) const fn of<R: Runtime>(_: &AppHandle<R>) -> Reads {
        Reads
    }
}
