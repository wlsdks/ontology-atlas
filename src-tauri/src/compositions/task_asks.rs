//! What the agents of started tasks say and ask, told to whoever shows it, and the person's answer. The
//! terminal host hears an agent, `turn-engine` folds what it says into one conversation for each task, and
//! the door lets an answer through once.

mod checks_of_tasks;
pub(crate) mod codex_models;
#[cfg(all(test, target_os = "macos"))]
mod codex_tests;
#[cfg(all(test, target_os = "macos"))]
mod earlier_of_task_tests;
mod found_again;
#[cfg(all(test, target_os = "macos"))]
mod found_again_tests;
#[cfg(target_os = "macos")]
pub(crate) mod from_menu_bar;
mod kept_talks;
pub(crate) mod operations;
mod panel_hand;
mod panel_judge;
mod panel_keeps;
pub(crate) mod panel_run;
mod panels;
mod program_of_talk;
pub(crate) mod reads;
pub(crate) mod removal;
#[cfg(all(test, target_os = "macos"))]
mod removal_tests;
mod round_judge;
mod service_tool;
mod talks;
#[cfg(all(test, target_os = "macos"))]
mod task_on_codex_tests;
pub(crate) mod unseen;

pub(crate) use kept_talks::folder_of_lines;

#[cfg(all(test, target_os = "macos"))]
pub(crate) mod tests;
