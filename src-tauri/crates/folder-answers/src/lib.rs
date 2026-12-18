//! The questions a screen asks of the folder Rust holds. The app's commands and the faked runtime
//! of the tests (`site-data serve`) both answer through here, so neither has a copy of a rule.
//! Every function takes the held folder and reads no file but through it.

pub mod evidence;
pub mod graph;
pub mod library;
pub mod listed_folder;
pub mod note_texts;
pub mod tree_facts;
pub mod validation;
