//! What the page asks by `invoke`.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use actor_kit::blocking::in_place;
use granted_vault::{resolve_binding, resolve_binding_metadata};
use serde_json::{Value, json};

use crate::left_out::CheckedVault;
use crate::scope::vault_digest;
use crate::{EvidenceBasis, MAX_FILES, check_basis, opened_vault, read_evidence, same_folder};

/// The evidence of one check. A document whose `uid` does not tell it apart is left out and named
/// under `leftOut`, in the answer and beside the `code` of a refusal it may have caused.
#[tauri::command(async)]
pub fn read_gray_area_evidence(
    vault_path: String,
    project_slug: String,
    selected_uids: Vec<String>,
    expected_binding_digest: String,
) -> Result<Value, Value> {
    in_place(|| {
        let vault = opened_vault(&vault_path).map_err(Value::String)?;
        let binding = resolve_binding(&vault, &project_slug).map_err(Value::String)?;
        same_folder(&binding).map_err(Value::String)?;
        if binding.binding_digest != expected_binding_digest {
            return Err(json!("binding_changed"));
        }
        // Taken before the notes may be copied, so words saved in between never pass as the ones read.
        let body_digest = vault_digest(&vault).map_err(Value::String)?;
        let checked = CheckedVault::of(&vault).map_err(Value::String)?;
        read_evidence(
            &vault_path,
            &checked,
            project_slug,
            selected_uids,
            binding,
            body_digest,
        )
        .map_err(|code| {
            if checked.left_out().is_empty() {
                Value::String(code)
            } else {
                json!({"code":code,"leftOut":checked.left_out()})
            }
        })
    })
}

#[tauri::command(async)]
pub fn check_gray_area_evidence(
    vault_path: String,
    basis: EvidenceBasis,
    witnesses: Vec<Value>,
) -> Result<bool, String> {
    in_place(|| check_basis(&vault_path, &basis, &witnesses))
}

#[tauri::command(async)]
pub fn preview_gray_area_scope(
    vault_path: String,
    project_slug: String,
    selected_source_path: Option<String>,
    expected_binding_digest: Option<String>,
) -> Result<Value, Value> {
    in_place(|| {
        let vault = opened_vault(&vault_path).map_err(Value::String)?;
        let binding = resolve_binding_metadata(&vault, &project_slug).map_err(Value::String)?;
        if let Some(reason) = binding.rejection() {
            return Err(json!(format!("vault-root-rejected:{reason}")));
        }
        if selected_source_path.is_some() != expected_binding_digest.is_some()
            || expected_binding_digest
                .as_ref()
                .is_some_and(|digest| digest != &binding.binding_digest)
        {
            return Err(json!("binding_changed"));
        }
        if let Some(selected) = selected_source_path
            && !binding.is_at(&selected)
        {
            return Err(json!("source_selection_mismatch"));
        }
        if let Err(error) = binding.granted() {
            if error != "source-root-not-granted" {
                return Err(Value::String(error));
            }
            let explained = granted_vault::explain_refusal(error);
            let (code, detail) = explained
                .split_once(": ")
                .map_or((explained.as_str(), None), |(code, detail)| {
                    (code, Some(detail))
                });
            return Err(
                json!({"code":code,"detail":detail,"sourcePath":binding.path_text(),"bindingDigest":binding.binding_digest}),
            );
        }
        same_folder(&binding).map_err(Value::String)?;
        Ok(
            json!({"projectSlug":project_slug,"sourcePath":binding.path_text(),"sourceId":binding.source_id,"bindingDigest":binding.binding_digest,"maxFiles":MAX_FILES}),
        )
    })
}
