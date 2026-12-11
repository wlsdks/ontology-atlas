//! The organization folder's rules. See `README.md`.

mod answer_certainty;
mod deliverable_file;
mod deliverables;
mod document_judgement;
mod folder_read;
mod folder_reading;
mod hand_write;
mod measures;
mod meeting_brief;
mod order_judgement;
pub mod organization_chart;
mod organization_document;
mod organization_graph;
pub mod organization_map;
pub mod organization_report;
mod overview;
mod process_flow;
mod read_log;
mod risks;
mod ruling;
mod shape;
mod signals;
mod source_text;
mod today;
mod ways;
mod write_judgement;

pub use answer_certainty::{
    organization_certainty, AnswerCertainty, DifferingAnswer, OrganizationCertainty, Step, Voice,
    FRESH_WINDOW_DAYS,
};
pub use deliverable_file::{
    is_deliverable_path, mine_of, DeliverableFile, DeliverableKind, DeliverableProblem,
    DELIVERABLES_DIR,
};
pub use deliverables::{
    deliverables, Cite, CitedAnswer, Deliverable, DeliverableLine, DeliverableSection,
    Deliverables, ListedDeliverable, Mark, MarkCounts,
};
pub use document_judgement::{
    cited_sources, judge_document, Claim, DocumentJudgement, FolderTypes, MeasureClaim, Problem,
    MEASURE_REFUSALS,
};
pub use folder_read::{
    folder_types, is_organization_document, judge_folder, read_folder, FolderRead, ReadDocument,
};
pub use folder_reading::DocumentReference;
pub use hand_write::{
    new_document, new_reading, new_relation, new_target, note_path, relation_choices,
    undo_hand_write, version_of, ChangedFile, CreatedFile, FileNow, FileWrite, HandReceipt,
    HandRefusal, HandWrite, NewDocument, NewReading, NewRelation, NewTarget, ReadingRequest,
    RelationRequest, TargetRequest, HAND_TITLE_MAX_CHARS, HAND_WRITER, NAME_NUMBER_LIMIT,
    NOTES_DIR,
};
pub use measures::{
    organization_measures, MeasureCaution, MeasureReading, MeasureTarget, MeasureValue,
    MeasureVerdict, MeasureVerdictKind, MeasuredGoal, OrganizationMeasure, OrganizationMeasures,
    TargetBound,
};
pub use meeting_brief::{
    meeting_brief, Ask, MeetingBrief, Person, Place, Promise, SaidAbout, Seat, Settle,
    SettleReason, Side, Word,
};
pub use organization_chart::{organization_chart, OrganizationChart};
pub use organization_document::{
    my_reading_of, ClaimsField, FieldValue, OpenQuestion, OrganizationDocument, RawClaim,
    Unreadable,
};
pub use organization_graph::{
    organization_graph, OrganizationGraph, OrganizationLink, OrganizationNode, HOME_RELATIONS,
};
pub use organization_report::{organization_report, OrganizationReport};
pub use overview::{
    folder_signals, overview, Overview, OverviewAnswer, OverviewClaim, OverviewDocument,
    OverviewRelation,
};
pub use process_flow::{
    organization_flow, BasisCount, FlowArrow, FlowCommitment, FlowCondition, FlowCount, FlowGate,
    FlowGoal, FlowLink, FlowMeasure, FlowStep, FlowTarget, FlowValue, OrganizationFlow,
    ProcessFlow,
};
pub use read_log::{
    append_read_entry, read_log_days, read_log_sources, READ_LOG_PATH, READ_LOG_SLUG,
};
pub use risks::{
    organization_risks, Risk, RiskKind, RiskReason, DUE_SOON_DAYS, LOAD_BEARING_LINKS,
    LOAD_BEARING_RELATIONS, ONE_SEAT_DECISIONS,
};
pub use ruling::{
    refuse_outside_organization, restore_ruled_out, rule_claims_out, rule_out, Ruled, RulingRefusal,
};
pub use shape::{
    is_date, plain_number, relation, type_of_document_slug, AnswerKind, Basis, DocumentType,
    MeasureWord, Relation, ORGANIZATION_DIR, PART_OF, RELATIONS,
};
pub use signals::{
    signals, AccountsDiffer, NotKnown, PaperOutOfDate, PastDue, Retired, Secondhand,
    SignalDocument, Signals,
};
pub use source_text::{read_sources, squash, SourceText, UnitsText, SOURCE_MAX_BYTES};
pub use today::{
    organization_today, CalmDay, Mine, NewAnswer, NewSince, OrganizationToday, SeatCount, ToAsk,
    TodayPromise, TodayQuestion, WaitingDraft, CALM_DAYS_AHEAD, NEW_SHOWN, QUESTIONS_SHOWN,
};
pub use ways::{ways_between, NoWay, UnknownEnd, Way, WayHop, Ways, WAYS_MAX, WAY_HOPS_MAX};
pub use write_judgement::{judge_write, CurrentFile, WriteJudgement};
