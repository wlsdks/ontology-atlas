//! The organization folder's rules. See `README.md`.

mod answer_certainty;
mod cases;
mod deliverable_file;
mod deliverables;
mod document_judgement;
mod folder_read;
mod folder_reading;
mod frontmatter_lines;
mod hand_write;
mod job_answer;
mod job_link;
mod job_request;
mod masking;
mod measures;
mod meeting_brief;
mod order_judgement;
pub mod organization_chart;
mod organization_document;
mod organization_graph;
pub mod organization_map;
pub mod organization_report;
mod organization_sheet;
mod overview;
mod place_of_jobs;
mod process_flow;
mod read_log;
mod risks;
mod rules_file;
mod ruling;
mod shape;
mod signals;
mod source_text;
mod today;
mod ways;
mod work_bands;
mod write_judgement;

pub use answer_certainty::{
    AnswerCertainty, DifferingAnswer, FRESH_WINDOW_DAYS, OrganizationCertainty, Step, Voice,
    organization_certainty,
};
pub use cases::{CASES_MAX, JobCase, PastedCases, read_cases};
pub use deliverable_file::{
    DELIVERABLES_DIR, DeliverableFile, DeliverableKind, DeliverableProblem, is_deliverable_path,
};
pub use deliverables::{
    Cite, CitedAnswer, Deliverable, DeliverableLine, DeliverableSection, Deliverables,
    ListedDeliverable, Mark, MarkCounts, deliverables,
};
pub use document_judgement::{
    Claim, DocumentJudgement, FolderTypes, MEASURE_REFUSALS, MeasureClaim, Problem, cited_sources,
    judge_document,
};
pub use folder_read::{
    FolderRead, ReadDocument, folder_types, is_organization_document, judge_folder, read_folder,
};
pub use folder_reading::DocumentReference;
pub use hand_write::{
    ChangedFile, ClosedPromise, ClosingRequest, CreatedFile, FileNow, FileWrite,
    HAND_TITLE_MAX_CHARS, HAND_WRITER, HandReceipt, HandRefusal, HandWrite, NAME_NUMBER_LIMIT,
    NOTES_DIR, NewDocument, NewReading, NewRelation, NewTarget, ReadingRequest, RelationRequest,
    TargetRequest, close_promise, new_document, new_reading, new_relation, new_target, note_path,
    relation_choices, undo_hand_write, version_of,
};
pub use job_answer::{
    AboutJob, BlankEnd, CaseResult, JobAnswer, JobQuestion, JobStop, LineRefusal, RefusedLine,
    ResultBlank, judge_answer,
};
pub use job_link::{FolderWorks, HeadShape, LinkedJob, NamedWork, link_job, tell_taught_jobs};
pub use job_request::{
    AskedBlank, JobRequest, JobRun, PresentResult, cases_request, first_request,
};
pub use measures::{
    MeasureCaution, MeasureReading, MeasureTarget, MeasureValue, MeasureVerdict,
    MeasureVerdictKind, MeasuredGoal, OrganizationMeasure, OrganizationMeasures, TargetBound,
    organization_measures,
};
pub use meeting_brief::{
    Ask, MeetingBrief, Person, Place, Promise, SaidAbout, Seat, Settle, SettleReason, Side, Word,
    meeting_brief,
};
pub use organization_chart::{OrganizationChart, organization_chart};
pub use organization_document::{
    ClaimsField, FieldValue, OpenQuestion, OrganizationDocument, RawClaim, Unreadable,
};
pub use organization_graph::{
    HOME_RELATIONS, OrganizationGraph, OrganizationLink, OrganizationNode, organization_graph,
};
pub use organization_report::{OrganizationReport, organization_report};
pub use overview::{
    Overview, OverviewAnswer, OverviewClaim, OverviewDocument, OverviewRelation, folder_signals,
    overview,
};
pub use place_of_jobs::{PlaceOfJobs, has_organization_map};
pub use process_flow::{
    BasisCount, FlowArrow, FlowCommitment, FlowCondition, FlowCount, FlowGate, FlowGoal, FlowLink,
    FlowMeasure, FlowStep, FlowTarget, FlowValue, OrganizationFlow, ProcessFlow, organization_flow,
};
pub use read_log::{
    READ_LOG_PATH, READ_LOG_SLUG, append_quoted_entry, append_read_entry, is_read_time,
    read_log_days, read_log_sources, reads_back_as_written,
};
pub use risks::{
    DUE_SOON_DAYS, LOAD_BEARING_LINKS, LOAD_BEARING_RELATIONS, ONE_SEAT_DECISIONS, Risk, RiskKind,
    RiskReason, organization_risks,
};
pub use rules_file::{
    CopyNames, JobEntry, JobFileProblem, KeepRefusal, KeptAnswer, NotRead, NotReadReason,
    RULES_DIR, RenameRefusal, RenamedJob, RulesDocument, RulesFile, RulesFolder, SaidWords,
    Signature, ToKeep, is_among_the_rules, is_taught_job, keep_answer, rename_job,
};
pub use ruling::{
    RuleOutAsk, Ruled, RulingRefusal, ask_rule_out, refuse_outside_organization, restore_ruled_out,
    rule_answer_out, rule_claims_out, rule_out,
};
pub use shape::{
    AnswerKind, Basis, Day, DocumentType, MeasureWord, ORGANIZATION_DIR, PART_OF, RELATIONS,
    Relation, STATE, is_date, plain_number, relation, type_of_document_slug, visible_text,
};
pub use signals::{
    AccountsDiffer, NotKnown, PaperOutOfDate, PastDue, Retired, Secondhand, SignalDocument,
    Signals, signals,
};
pub use source_text::{HtmlText, SourceText, UnitsText, read_sources, squash};
pub use today::{
    CALM_DAYS_AHEAD, CalmDay, Mine, NEW_SHOWN, NewAnswer, NewSince, OrganizationToday,
    QUESTIONS_SHOWN, SeatCount, ToAsk, TodayPromise, TodayQuestion, WaitingDraft,
    organization_today,
};
pub use ways::{
    NoWay, UnknownEnd, WAY_HOPS_MAX, WAYS_MAX, Way, WayHop, Ways, ways_apart_from_chart,
    ways_between,
};
pub use work_bands::{BandJob, HeldDocument, WorkBand};
pub use write_judgement::{CurrentFile, WriteJudgement, judge_write};
