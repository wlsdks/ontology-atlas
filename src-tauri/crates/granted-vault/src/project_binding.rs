//! The code folder a vault's project is connected to, as the vault's own file records it
//! (`.ontology-atlas/project-sources.json`). The page and an agent can write that file, so a binding
//! is refused unless it agrees with itself and its folder is there. Each refusal names the part that
//! is wrong; `check-failure.ts` holds its sentence.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use ::project_source::source_digest;
use confined_files::sha256_hex;
use confined_files::verbatim::as_recorded;
use serde_json::Value;

use super::granted::{GrantedSource, GrantedVault};
use super::grants::is_source_granted;
use super::opened_project::bound_inside_a_hidden_folder;
use super::scope::{may_look_at, vault_root_rejection};

/// The folder is no caller's to read until [`Self::granted`] says so: the page and an agent can write
/// its path.
pub struct BoundSource {
    root: PathBuf,
    pub source_id: String,
    pub kind: String,
    pub binding_digest: String,
}

impl BoundSource {
    /// The grant of the connected folder, asked now, for the reads of its files. One that lies hidden
    /// below its grant has none of its own, as a person picks such a folder by itself.
    pub fn granted(&self) -> Result<GrantedSource, String> {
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
    pub fn is_hidden_below_its_grant(&self) -> bool {
        bound_inside_a_hidden_folder(&self.root)
    }

    /// Why the folder is never code, whoever granted it.
    pub fn rejection(&self) -> Option<&'static str> {
        vault_root_rejection(&self.root)
    }

    /// The path to show a person who is asked about the folder.
    pub fn path_text(&self) -> String {
        as_recorded(&self.root).to_string_lossy().into_owned()
    }

    /// Whether the folder a person just picked is this one.
    pub fn is_at(&self, picked: &str) -> bool {
        may_look_at(Path::new(picked))
            && confined_files::verbatim::canonicalize(picked)
                .is_ok_and(|real| as_recorded(&real) == as_recorded(&self.root))
    }

    #[cfg(any(test, feature = "test-hooks"))]
    pub fn at(root: &Path) -> Self {
        Self {
            root: root.to_path_buf(),
            source_id: String::new(),
            kind: "git".into(),
            binding_digest: String::new(),
        }
    }
}

pub fn resolve_binding(vault: &GrantedVault, project: &str) -> Result<BoundSource, String> {
    let binding = resolve_binding_metadata(vault, project)?;
    binding.granted()?;
    Ok(binding)
}

pub fn resolve_binding_metadata(
    vault: &GrantedVault,
    project: &str,
) -> Result<BoundSource, String> {
    let record = Path::new(".ontology-atlas/project-sources.json");
    let text = vault
        .read_text(record)
        .map_err(|code| match code.as_str() {
            "source_unavailable" => "binding_missing",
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
    let root = if may_ask_the_disk(Path::new(root)) {
        refuse_a_link_on_the_way(Path::new(root))?;
        let real =
            confined_files::verbatim::canonicalize(root).map_err(|error| match error.kind() {
                ErrorKind::NotFound | ErrorKind::NotADirectory => "source_missing",
                _ => "source_unavailable",
            })?;
        if !real.is_dir() {
            return Err("source_missing".into());
        }
        let recorded = as_recorded(&real).to_string_lossy();
        if source_digest(&[kind.as_bytes(), recorded.as_bytes()]) != source_id {
            return Err("binding_identity_changed".into());
        }
        real
    } else {
        // No grant covers it, so every ask for the folder is refused before the disk is asked.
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

/// Whether the disk is asked where the recorded folder is. Windows follows a link on the way while it
/// answers, to another computer too, so there only a folder that is granted as it is written is asked about.
fn may_ask_the_disk(recorded: &Path) -> bool {
    may_look_at(recorded) && (cfg!(not(windows)) || is_source_granted(recorded))
}

/// The record holds the real path of the folder, so a link on it was put there since.
#[cfg(windows)]
fn refuse_a_link_on_the_way(recorded: &Path) -> Result<(), &'static str> {
    use confined_files::{WalkRefusal, WalkedFolder};
    WalkedFolder::open(recorded)
        .map(drop)
        .map_err(|refusal| match refusal {
            WalkRefusal::Missing | WalkRefusal::NotAFolder => "source_missing",
            WalkRefusal::Link | WalkRefusal::Moved => "binding_identity_changed",
            WalkRefusal::Cloud | WalkRefusal::Io(_) => "source_unavailable",
        })
}

#[cfg(not(windows))]
#[expect(
    clippy::unnecessary_wraps,
    reason = "asking for the real path calls no other computer here"
)]
fn refuse_a_link_on_the_way(_recorded: &Path) -> Result<(), &'static str> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// It used to be resolved first, which signs the person in to the computer the file names.
    #[cfg(windows)]
    #[test]
    fn a_share_nobody_opened_is_refused_by_its_grant_and_not_looked_for() {
        let _scope = crate::EnforcedScope::granting(&[]);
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

    /// The answer for a folder whose recorded path runs over a link made since, whatever it leads to.
    #[cfg(windows)]
    #[test]
    fn a_link_on_the_way_to_the_recorded_folder_is_told_and_never_followed() {
        let base = crate::test_folder::TestFolder::canonical("bound-over-a-link");
        let [desk, outside] = ["desk", "outside"].map(|name| base.join(name));
        for folder in [&desk, &outside] {
            std::fs::create_dir_all(folder.join("code")).unwrap();
        }
        let code = desk.join("code");
        let recorded = as_recorded(&code).to_string_lossy();
        let id = source_digest(&[b"folder", recorded.as_bytes()]);
        let record = json!({"contractVersion":1,"bindings":[{
            "projectSlug": "project", "sourceId": id, "kind": "folder",
            "rootPath": recorded, "boundAt": "2027-01-02T00:00:00.000Z",
            "receipt": { "projectSlug": "project", "sourceId": id, "sourceKind": "folder" },
        }]});
        let bound = || binding_from_value(&record, "project").map(|bound| bound.path_text());
        {
            let _scope = crate::EnforcedScope::granting(&[]);
            crate::grant_source_root(&code);
            assert_eq!(bound().as_deref(), Ok(&*recorded));
            crate::test_folder::swap_in_junction(&desk, &base.join("parked"), &outside);
            assert_eq!(bound(), Err("binding_identity_changed".into()));
        }
        // Granted to nobody, the folder is not looked for, so the link is not met either.
        let _scope = crate::EnforcedScope::granting(&[]);
        assert_eq!(bound().as_deref(), Ok(&*recorded));
        crate::test_folder::carried_out(&desk, &outside);
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_hidden_below_its_grant_is_granted_only_once_it_is_picked() {
        let base = crate::test_folder::TestFolder::canonical("bound-hidden");
        let hidden = base.join("shop/.private");
        std::fs::create_dir_all(&hidden).unwrap();
        let _scope = crate::EnforcedScope::granting(&[]);
        crate::grant_source_root(&base.join("shop"));
        assert!(BoundSource::at(&base.join("shop")).granted().is_ok());
        assert_eq!(
            BoundSource::at(&hidden).granted().unwrap_err(),
            "source-root-not-granted"
        );
        crate::grant_source_root(&hidden);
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
