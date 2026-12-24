//! What a first map still lacks against the code it describes. See `README.md`.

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
mod ability_placement;
mod area_coverage;
mod capability_links;
mod code_in_text;
mod coverage;
mod dependency_both_ways;
mod finalize_depth;
mod line_cites;
mod name_matching;
mod node_fields;
mod not_mapped_lines;
mod read_depth;
mod remedies;
mod role_placement;
mod rule_without_read_lines;
mod session_cites;
mod survey_findings;

pub use coverage::{
    AbilityEdgeSummary, AreaSummary, Breadth, Coverage, CoverageCounts, CoveragePage, MapNext,
    Measured, ReadSummary, UNPLACED_PAGE_ROWS, UnplacedRow, measure_against_survey,
    measure_with_gate,
};
pub use dependency_both_ways::two_way_dependency_findings;
pub use finalize_depth::{
    BuildDepth, BuildDepthInput, FinalizeBlock, competency_depth_refusals, finalize_gate,
    measure_build_depth, not_mapped_lines_refusal,
};
pub use line_cites::{Cite, cites_in};
pub use remedies::{REMEDIES, remedy};
pub use rule_without_read_lines::rule_cite_findings;
