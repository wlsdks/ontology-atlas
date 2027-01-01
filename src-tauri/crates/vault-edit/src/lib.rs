//! The exact new text of the vault files a write changes. A write names what it means to change;
//! this crate turns that into whole file texts that differ from the old ones in those lines and
//! nowhere else, in the one format the app's own editor also writes. It reads documents that
//! `vault-document` already read and writes nothing: applying a plan is `confined-files`' job.
//!
//! | Question | File |
//! |---|---|
//! | What can a key be set to? | `setting.rs` |
//! | How is one entry spelled in the file? | `serialized_frontmatter.rs` |
//! | How are lines of a file changed, a body replaced, a new file made? | `document_edit.rs` |
//! | Which lines hold one entry of a list or a map? | `held_value.rs` |
//! | How is one entry of a list, or one note, changed by its line? | `value_edit.rs` |
//! | How is a whole key set or removed, and what does that take out of the file? | `key_patch.rs` |
//! | Which comments did a change take out? | `comments.rs` |
//! | What in a whole frontmatter does no read show? | `unread_text.rs` |
//! | What are a node's keys while a patch is judged? | `node_fields.rs` |
//! | What does a new node start with? | `new_node.rs` |
//! | Who is a node: mint, check, merge? | `identity.rs` |
//! | Where does the `path:` of a merged node go? | `absorbed_path.rs` |
//! | Which key holds a relation and when does a stored reference name a node? | `relation_keys.rs` |
//! | What moves when a node is renamed, merged or changes kind? | `backlink_rewrite.rs` |
//! | Which note does a link written from a folder lead to? | `relative_links.rs` |
//! | Is a file reserved for a person? | `reservation.rs` |
//! | How does the app's editor save, and where does it differ from an agent's write? | `editor.rs` |
//! | What slug does the app's editor give a title? | `editor_slug.rs` |
//! | Where does a description edited in the concept panel go? | `editor_description.rs` |
//! | How is a concept marked as checked against its code? | `evidence_mark.rs` |
//! | What would an agent's patch of one note leave? | `patch_preview.rs` |
//! | Where does a person's own answer go? | `person_answer.rs` |
//! | A file read for editing | `source_document.rs` |
//! | How is the work of a change counted? | `work.rs` |

mod absorbed_path;
mod backlink_rewrite;
mod comments;
mod document_edit;
mod editor;
mod editor_description;
mod editor_relation;
mod editor_slug;
mod evidence_mark;
mod held_value;
mod identity;
mod key_patch;
mod new_node;
mod node_fields;
mod patch_preview;
mod person_answer;
mod relation_keys;
mod relative_links;
mod reservation;
mod serialized_frontmatter;
mod setting;
mod source_document;
mod text_shape;
mod unread_text;
mod value_edit;
mod work;

pub use absorbed_path::AbsorbedPaths;
pub use backlink_rewrite::{
    KeptEntry, MovedEntry, Redirect, RedirectPlan, RedirectRefusal, ReferrerUpdate, RemovedNote,
    Rewrite, expected_modified, keep_relations_of_moved_note, plan_redirect,
};
pub use comments::TakenText;
pub use document_edit::{EditRefusal, KeyChange, edit_frontmatter, new_file, replace_body};
pub use editor::{
    EditorAlongside, EditorIdentityError, EditorNewFile, EditorNewNode, EditorNewNodeRefusal,
    EditorRedirectPlan, EditorReferrer, editor_alongside, editor_as_own_note, editor_check_patch,
    editor_edit_frontmatter, editor_given_uid, editor_identify, editor_identity_error,
    editor_kind_change, editor_moved_self, editor_new_node, editor_new_slug, editor_plan_redirect,
    editor_rename_heading, editor_replace_body,
};
pub use editor_description::editor_describe;
pub use editor_relation::{EditorRelation, editor_relation_change, editor_relation_removal};
pub use editor_slug::{editor_domain_ref, editor_kind_folder, editor_slug};
pub use evidence_mark::{EVIDENCE_CHECKED_KEY, mark_evidence_checked};
pub use held_value::{HeldNote, NoteLines};
pub use identity::{
    IdentityRefusal, MergeHistory, NodeUids, check_identity_patch, check_node_identity,
    fill_missing_uid, merge_identity_history,
};
pub use key_patch::{PatchedFrontmatter, patch_frontmatter};
pub use new_node::{CREATABLE_KINDS, NewNode, array_defaults, new_node_fields};
pub use node_fields::{
    FieldPatch, NodeFields, key_changes, normalized_references, patched, stored_setting,
};
pub use patch_preview::{PreviewRefusal, preview_patch};
pub use person_answer::with_person_answer;
pub use relation_keys::{
    NameResolver, RelationEdit, WRITE_RELATION_TYPES, edit_relation, exists, notes_about,
    relation_key, typed_containment,
};
pub use relative_links::keep_links_of_moved_note;
pub use reservation::reservation_in;
pub use serialized_frontmatter::entry_text;
pub use setting::Setting;
pub use source_document::{SourceDocument, SourceRefusal};
pub use text_shape::in_shape_of;
pub use unread_text::unread_text;
pub use value_edit::{Emptied, Kept, edit_list, edit_notes, edit_text};
