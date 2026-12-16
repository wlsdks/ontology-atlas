//! What a project's five competency answers claim and whether its measured source and ontology back
//! them. See `README.md`.

mod competency_answers;
mod competency_markdown;
mod meaning_assessment;
mod meaning_inventory;
mod meaning_questions;
mod meaning_receipt;
mod stored_name_shapes;
mod structure_readiness;

pub use competency_answers::{
    COMPETENCY_ROW_WITNESSES_MAX, RenderedAnswers, has_competency_section,
    render_competency_answers, with_competency_section,
};
pub use competency_markdown::{
    AnswerRow, AnswerStatus, MarkdownFault, RelationWitness, Witnesses, parse_competency_markdown,
    render_competency_markdown,
};
pub use meaning_assessment::{
    Assessment, AssessmentInput, CompetencyBlock, QuestionRow, SourceFacts, UnresolvedRow,
    derive_meaning_assessment, unresolved_competency_rows,
};
pub use meaning_inventory::{
    Inventory, InventoryInput, InventoryRelation, InventoryUnavailable, build_meaning_inventory,
    trusted_view_receipt,
};
pub use meaning_questions::{
    ASSESSMENT_CONTRACT, COMPETENCY_CONTRACT, COMPETENCY_EVALUATOR, QUESTIONS, Question,
    RECEIPT_VERSION, WITNESS_INVENTORY_CONTRACT, WitnessKind, question_ids,
};
pub use meaning_receipt::{
    AssessedProject, MEANING_STATE_RELATIVE_PATH, MeaningReceipt, ReceiptSubject,
    ReceiptWriteFailure, body_digest, finalize_meaning_receipt, read_meaning_assessment,
};
pub use stored_name_shapes::{SLUG_MAX_UNITS, safe_graph_hash, safe_vault_slug};
pub use structure_readiness::{ValidationCounts, structure_readiness};
