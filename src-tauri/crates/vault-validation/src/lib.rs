//! What `validate_vault` reports: the findings of a whole vault, whether its summaries and the code
//! it cites are still current, and the page an agent reads. See `README.md`.

mod code_baselines;
mod code_remedy;
mod evidence_drift;
mod evidence_verdict;
mod history_pages;
mod issue_collection;
mod kept_history;
mod map_check;
mod named_file_gone;
mod node_revisions;
mod path_drift;
mod problem_list;
mod raw_source_kind;
mod slug_collision;
mod summary_freshness;
mod validation_page;

pub use code_baselines::CodeBaselines;
pub use evidence_drift::{
    CONCEPT_KINDS, Changes, CitedPaths, EvidenceConcept, EvidenceCounts, EvidenceDrift,
    EvidenceHistory, evidence_concepts, evidence_drift, evidence_drift_root_missing, is_same_code,
    judge_concept, moved_pairs,
};
pub use evidence_verdict::{
    CitedEntry, EvidencePair, Judgement, PathChange, Verdict, judge_evidence,
};
pub use issue_collection::{IssueCollection, collect_issues};
pub use kept_history::KeptHistory;
pub use map_check::{ConnectedCode, MapCheck, MapCheckFinding, MapCheckRule, MapCode, check_map};
pub use node_revisions::{
    CONTAINMENT_KEYS, HISTORY_READ_BUDGET, MAX_REVISION_BYTES, MAX_REVISION_MEMBERS, NodeRevisions,
    Revision, budget_spent, contained_slugs, node_revisions,
};
pub use path_drift::{Drift, PathDrift, path_drift, path_drift_root_missing, path_drift_unchecked};
pub use problem_list::{CodeTally, Problem, ProblemList, ProblemSummary, list_problems};
pub use raw_source_kind::raw_source_issues;
pub use summary_freshness::{StaleSummary, SummaryFreshness, summary_freshness};
pub use validation_page::{
    BriefValidation, DEFAULT_PAGE_LIMIT, PageRequest, ValidationFrame, ValidationPage,
    brief_validation, page_validation,
};
