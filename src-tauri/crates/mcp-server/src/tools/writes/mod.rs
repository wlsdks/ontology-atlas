//! The tools that change the vault. Each is one file named for the tool; the files beside them
//! hold what two or more share. The checkpoint every tool passes (read-only mode, consent, the
//! write lock) is `write_checkpoint`; what follows from reaching a handler is here.

mod absorb_document;
mod add_concepts;
mod add_relations;
mod answer_fields;
mod concept_effect;
mod concept_in_tickets;
mod connect_project_source;
mod delete_concept;
mod disconnect_project_source;
mod expected_mtime;
mod finalize_project_meaning;
mod merge_concepts;
mod node_identity;
mod object_checks;
mod patch_batch;
mod patch_concept;
mod patch_document;
mod project_source_selection;
mod referrer_rewrites;
mod relation_notes;
mod relation_types;
mod remove_relation;
mod removed_file;
mod rename_concept;
mod sent_setting;
mod size_caps;
mod slug_refusal;
mod vault_view;
mod write_aftermath;
mod write_gates;
mod write_guard;

pub use absorb_document::call as absorb_document;
pub use add_concepts::{call as add_concepts, call_one as add_concept};
pub use add_relations::{call as add_relations, call_one as add_relation};
pub use connect_project_source::call as connect_project_source;
pub use delete_concept::call as delete_concept;
pub use disconnect_project_source::call as disconnect_project_source;
pub use finalize_project_meaning::call as finalize_project_meaning;
pub use merge_concepts::call as merge_concepts;
pub use patch_concept::call as patch_concept;
pub use project_source_selection::connect_consent_root;
pub use remove_relation::call as remove_relation;
pub use rename_concept::call as rename_concept;
pub use write_aftermath::share_counts_now;

use crate::arguments::Arguments;
use crate::error::ToolError;
use crate::write_checkpoint::UnaskedVault;
use crate::write_tool::WriteTool;

/// The refusal of a write that replaces text on disk and names no version it read, made before the
/// consent card so that no person approves a call that cannot run. The handler makes the same check
/// on the file it finds after the answer. A relation row of a batch is refused on its own, after the
/// question its call is asked as a whole.
pub fn missing_guard(
    tool: WriteTool,
    vault: &UnaskedVault<'_>,
    arguments: &Arguments,
) -> Option<ToolError> {
    match tool {
        WriteTool::PatchConcept => patch_concept::missing_guard(vault, arguments),
        WriteTool::DeleteConcept => delete_concept::missing_guard(vault, arguments),
        WriteTool::MergeConcepts => merge_concepts::missing_guard(vault, arguments),
        WriteTool::RenameConcept => rename_concept::missing_guard(vault, arguments),
        WriteTool::FinalizeProjectMeaning => {
            finalize_project_meaning::missing_guard(vault, arguments)
        }
        WriteTool::RemoveRelation => remove_relation::missing_guard(vault, arguments),
        WriteTool::AddConcept
        | WriteTool::AddConcepts
        | WriteTool::AddRelation
        | WriteTool::AddRelations
        | WriteTool::AbsorbDocument
        | WriteTool::ConnectProjectSource
        | WriteTool::DisconnectProjectSource => None,
        #[cfg(feature = "test-hooks")]
        WriteTool::TestWrite => None,
    }
}
