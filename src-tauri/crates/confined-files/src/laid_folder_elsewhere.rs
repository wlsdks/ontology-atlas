//! Windows lays none yet.

use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotLaid {
    ThroughLink,
    NoRoom,
    InUse,
    NotOurs,
    WrittenIn,
    Refused,
}

#[derive(Debug)]
pub struct LaidFolder(());

pub fn lay_folder<'a>(
    _root: &Path,
    _place: &'static [&'static str],
    _texts: impl IntoIterator<Item = (&'a str, &'a str)>,
) -> Result<LaidFolder, NotLaid> {
    Err(NotLaid::Refused)
}

pub fn hold_laid(_root: &Path, _place: &'static [&'static str]) -> Option<LaidFolder> {
    None
}

pub fn is_laid(_root: &Path, _place: &[&str]) -> bool {
    false
}

pub fn clear_laid(_root: &Path, _place: &[&str]) -> Result<(), NotLaid> {
    Ok(())
}
