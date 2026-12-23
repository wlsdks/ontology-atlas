//! The wiki page contract. See `README.md`.

mod concept_index;
mod folder_judgement;
mod page_check;
mod page_links;
mod page_write;
mod problem;
mod round_draft;
mod wiki_template;

pub use concept_index::{ConceptEntry, ConceptIndex, Named};
pub use folder_judgement::{FolderPage, judge_folder};
pub use page_check::{CitedSource, PageCheck, PageFacts, check_page, recorded_path};
pub use page_links::page_links;
pub use page_write::{
    ConceptRecord, PageFolder, PageNow, PageWriteVerdict, ToolWrite, judge_page_write,
    proposed_page_text, wiki_page_path_of,
};
pub use problem::{Detail, Problem, Values};
pub use round_draft::{DraftFault, DraftProblem, RoundText, round_text};
pub use wiki_template::{
    WIKI_ADVISORY_CODES, WIKI_DIR, cited_sources, is_advisory_code, is_wiki_furniture_slug,
};
