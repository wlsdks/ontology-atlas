//! Whom the menu bar knows to wait, as a number a page may show while no page asks for a list. The watch
//! of the menu bar (`app_shell/control_tower.rs`) counts, and the root hands over each count.

pub(crate) mod operations;
pub(crate) mod reads;
