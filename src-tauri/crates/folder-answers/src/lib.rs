//! The questions a screen asks of the folder Rust holds. The app's commands and the faked runtime
//! of the tests (`site-data serve`) both answer through here, so neither has a copy of a rule.
//! Each takes what it needs of the held folder, which costs a pointer per row, and works after: the
//! folder is held in turn, so whatever works inside the turn makes the next save and the map's
//! layout wait for it. No file is read but through the folder.

pub mod evidence;
pub mod graph;
pub mod library;
pub mod listed_folder;
pub mod note_texts;
pub mod picked_folder;
pub mod project_outline;
pub mod tree_facts;
pub mod validation;

mod folder_rows;

pub use folder_rows::FolderRows;
