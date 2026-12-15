//! The wiki page contract. See `README.md`.

mod concept_index;
mod folder_judgement;
mod page_check;
mod page_links;
mod problem;
mod wiki_template;

pub use concept_index::{ConceptEntry, ConceptIndex};
pub use folder_judgement::{FolderPage, judge_folder};
pub use page_check::{PageCheck, check_page};
pub use page_links::page_links;
pub use problem::{Detail, Problem, Values};
pub use wiki_template::{
    WIKI_ADVISORY_CODES, WIKI_DIR, cited_sources, is_advisory_code, is_wiki_furniture_slug,
};
