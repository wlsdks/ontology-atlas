//! The code folder a vault's project is connected to, as the vault's own file records it
//! (`.ontology-atlas/project-sources.json`). The page and an agent can write that file, so a binding
//! is refused unless it agrees with itself and its folder is there. Each refusal names the part that
//! is wrong; `check-failure.ts` holds its sentence.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use ::project_source::source_digest;
use confined_files::sha256_hex;
use serde_json::Value;

use super::granted::{GrantedSource, GrantedVault};
use super::opened_project::bound_inside_a_hidden_folder;
use super::scope::{may_look_at, vault_root_rejection};

/// The folder is no caller's to read until [`Self::granted`] says so: the page and an agent can write
/// its path.
pub(crate) struct BoundSource {
    root: PathBuf,
    pub source_id: String,
    pub kind: String,
    pub binding_digest: String,
}

impl BoundSource {
    /// The grant of the connected folder, asked now, for the reads of its files. One that lies hidden
    /// below its grant has none of its own, as a person picks such a folder by itself.
    pub(crate) fn granted(&self) -> Result<GrantedSource, String> {
        let folder = GrantedSource::named(&self.path_text()).map_err(|code| {
            if code == "source-root-not-granted" {
                code
            } else {
                "source_unavailable".into()
            }
        })?;
        if bound_inside_a_hidden_folder(&folder) {
            return Err("source-root-not-granted".into());
        }
        Ok(folder)
    }

    /// Whether only that stands in the way of [`Self::granted`].
    pub(crate) fn is_hidden_below_its_grant(&self) -> bool {
        bound_inside_a_hidden_folder(&self.root)
    }

    /// Why the folder is never code, whoever granted it.
    pub(crate) fn rejection(&self) -> Option<&'static str> {
        vault_root_rejection(&self.root)
    }

    /// The path to show a person who is asked about the folder.
    pub(crate) fn path_text(&self) -> String {
        self.root.to_string_lossy().into_owned()
    }

    /// Whether the folder a person just picked is this one.
    pub(crate) fn is_at(&self, picked: &str) -> bool {
        may_look_at(Path::new(picked))
            && crate::verbatim::canonicalize(picked).is_ok_and(|real| real == self.root)
    }

    #[cfg(test)]
    pub(crate) fn at(root: &Path) -> Self {
        Self {
            root: root.to_path_buf(),
            source_id: String::new(),
            kind: "git".into(),
            binding_digest: String::new(),
        }
    }
}

pub(crate) fn resolve_binding(vault: &GrantedVault, project: &str) -> Result<BoundSource, String> {
    let binding = resolve_binding_metadata(vault, project)?;
    binding.granted()?;
    Ok(binding)
}

pub(crate) fn resolve_binding_metadata(
    vault: &GrantedVault,
    project: &str,
) -> Result<BoundSource, String> {
    let record = Path::new(".ontology-atlas/project-sources.json");
    let text = vault
        .read_text(record)
        .map_err(|code| match code.as_str() {
            "source_unavailable" => "binding_missing",
            "unsupported_platform" => "unsupported_platform",
            _ => "binding_unreadable",
        })?;
    let data: Value = serde_json::from_str(&text).map_err(|_| "binding_record_invalid")?;
    binding_from_value(&data, project)
}

fn binding_from_value(data: &Value, project: &str) -> Result<BoundSource, String> {
    match data.get("contractVersion").and_then(Value::as_u64) {
        Some(1) => {}
        Some(newer) if newer > 1 => return Err("binding_record_newer".into()),
        _ => return Err("binding_record_invalid".into()),
    }
    let matches: Vec<_> = data
        .get("bindings")
        .and_then(Value::as_array)
        .ok_or("binding_record_invalid")?
        .iter()
        .filter(|b| b.get("projectSlug").and_then(Value::as_str) == Some(project))
        .collect();
    let binding = match matches.as_slice() {
        [binding] => binding,
        [] => return Err("binding_missing".into()),
        _ => return Err("binding_ambiguous".into()),
    };
    let root = binding
        .get("rootPath")
        .and_then(Value::as_str)
        .ok_or("binding_invalid")?;
    let source_id = binding
        .get("sourceId")
        .and_then(Value::as_str)
        .ok_or("binding_invalid")?;
    let kind = binding
        .get("kind")
        .and_then(Value::as_str)
        .ok_or("binding_invalid")?;
    if !matches!(kind, "git" | "folder")
        || !Path::new(root).is_absolute()
        || binding.get("boundAt").and_then(Value::as_str).is_none()
    {
        return Err("binding_invalid".into());
    }
    let receipt = binding.get("receipt").ok_or("binding_invalid")?;
    if receipt.get("projectSlug").and_then(Value::as_str) != Some(project)
        || receipt.get("sourceId").and_then(Value::as_str) != Some(source_id)
        || receipt.get("sourceKind").and_then(Value::as_str) != Some(kind)
    {
        return Err("binding_invalid".into());
    }
    let root = if may_look_at(Path::new(root)) {
        let real = crate::verbatim::canonicalize(root).map_err(|error| match error.kind() {
            ErrorKind::NotFound | ErrorKind::NotADirectory => "source_missing",
            _ => "source_unavailable",
        })?;
        if !real.is_dir() {
            return Err("source_missing".into());
        }
        if source_digest(&[kind.as_bytes(), real.to_string_lossy().as_bytes()]) != source_id {
            return Err("binding_identity_changed".into());
        }
        real
    } else {
        // No grant is on that computer, so every ask for the folder is refused before the disk is.
        PathBuf::from(root)
    };
    Ok(BoundSource {
        root,
        source_id: source_id.into(),
        kind: kind.into(),
        binding_digest: format!(
            "sha256:{}",
            sha256_hex(
                serde_json::to_string(binding)
                    .map_err(|_| "binding_invalid")?
                    .as_bytes(),
            )
        ),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// It used to be resolved first, which signs the person in to the computer the file names.
    #[cfg(windows)]
    #[test]
    fn a_share_nobody_opened_is_refused_by_its_grant_and_not_looked_for() {
        let _scope = crate::vault::EnforcedScope::granting(&[]);
        let binding = json!({
            "projectSlug": "project", "sourceId": "any", "kind": "folder",
            "rootPath": r"\\localhost\atlas-no-such-share\code", "boundAt": "2026-12-24T00:00:00.000Z",
            "receipt": { "projectSlug": "project", "sourceId": "any", "sourceKind": "folder" },
        });
        let bound = binding_from_value(
            &json!({"contractVersion":1,"bindings":[binding]}),
            "project",
        );
        assert_eq!(
            bound.unwrap().granted().unwrap_err(),
            "source-root-not-granted"
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_hidden_below_its_grant_is_granted_only_once_it_is_picked() {
        let base = crate::test_folder::TestFolder::canonical("bound-hidden");
        let hidden = base.join("shop/.private");
        std::fs::create_dir_all(&hidden).unwrap();
        let _scope = crate::vault::EnforcedScope::granting(&[]);
        crate::vault::grant_source_root(&base.join("shop"));
        assert!(BoundSource::at(&base.join("shop")).granted().is_ok());
        assert_eq!(
            BoundSource::at(&hidden).granted().unwrap_err(),
            "source-root-not-granted"
        );
        crate::vault::grant_source_root(&hidden);
        assert!(BoundSource::at(&hidden).granted().is_ok());
    }

    #[test]
    fn duplicate_bindings_are_refused_before_a_root_is_used() {
        let binding = json!({"projectSlug":"project"});
        assert!(
            binding_from_value(
                &json!({"contractVersion":1,"bindings":[binding.clone(),binding]}),
                "project"
            )
            .is_err()
        );
    }
}
