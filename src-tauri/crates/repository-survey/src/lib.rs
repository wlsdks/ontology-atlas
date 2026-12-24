//! The breadth map of a repository: its size, product units, entry points and the abilities a
//! builder has to place, from one parallel read of its source files. See `README.md` for the map
//! of modules.

// Lints that catch a wasted copy, a needless allocation or a value built when it is not used;
// kept on here for good.
#![warn(
    clippy::redundant_clone,
    clippy::assigning_clones,
    clippy::needless_collect,
    clippy::format_push_string,
    clippy::format_collect,
    clippy::or_fun_call,
    clippy::large_stack_arrays,
    clippy::implicit_clone,
    clippy::option_option,
    clippy::needless_pass_by_ref_mut
)]
mod ability_row;
mod ability_rows;
mod bounded_lines;
mod breadth_map;
mod declaration_index;
mod declaring_line;
mod dispatched_operations;
mod doc_pages;
mod documented_abilities;
mod enclosing_declarations;
mod entry_points;
mod entry_signals;
mod flag_rows;
mod folder_tree;
mod git_ignored_paths;
mod js_pattern;
mod jvm_file_facts;
mod jvm_masking;
mod jvm_rows;
mod library_exports;
mod main_files;
mod name_key;
mod operator_language;
mod operator_rows;
mod readme_purpose;
mod rust_test_modules;
mod setting_rows;
mod sibling_families;
mod source_class;
mod subcommand_rows;
mod survey_areas;
mod survey_cache;
mod survey_files;
mod survey_of_census;
mod survey_text;
mod tooling_path;
mod unit_collection;
mod unit_exports;
mod unit_imports;
mod utf16_window;
mod worker_rows;

pub use ability_row::{AbilityKind, AbilityRow, ability_row_text};
pub use ability_rows::ABILITY_LIMIT;
pub use breadth_map::{
    AbilityFile, AreaRow, BreadthMap, MainFile, SURVEY_RESPONSE_CHARS, Size, Survey, SurveyRequest,
    UnitRow, build_breadth_map, render_breadth_map,
};
pub use git_ignored_paths::git_ignored_paths;
pub use js_pattern::{is_js_space, js_regex, js_trim_end};
pub use source_class::{SourceClass, UnreadReason, is_generated, names_written_code};
pub use survey_areas::AreaLocator;
pub use survey_cache::{SurveyAsked, SurveyCache};
pub use survey_files::SurveyFiles;
pub use survey_of_census::survey_of_census;
pub use survey_text::{format_count, repo_text};
pub use unit_collection::{
    CollectOptions, Collection, MAX_FILES, ProductReading, SurveyedFile, collect_source_units,
};
