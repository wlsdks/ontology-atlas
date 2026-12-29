//! Windows lays no copy yet.

use std::path::Path;

use crate::rules::Rules;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotLaid {
    ThroughLink,
    NoRoom,
    InUse,
    Refused,
}

#[derive(Debug)]
pub struct Laid(());

pub fn lay(_worktree: &Path, _rules: &Rules) -> Result<Laid, NotLaid> {
    Err(NotLaid::Refused)
}

pub fn clear_left(_worktree: &Path) -> Result<(), NotLaid> {
    Ok(())
}
