//! The operations as the page asks them: from the JSON it sends to the JSON it reads.

use std::path::Path;
use std::time::Duration;

use atlas_contract::{Budget, FailureCode, Fetch, Fetches, Halt};
use serde_json::{Value, json};

use super::gray_area_evidence::GrayAreaEvidence;
#[cfg(unix)]
use super::gray_area_evidence::evidence_of;
use super::gray_area_scope::GrayAreaScope;
use super::gray_area_standing::GrayAreaStanding;
use crate::evidence::EvidenceBasis;
use crate::reads::Reads;

/// The answer, or `{"refused": code}`.
fn asked<F: Fetch>(input: Value) -> Value
where
    Reads: Fetches<F>,
{
    let input: F::Input = serde_json::from_value(input).expect("an input");
    match Fetches::<F>::fetch(&Reads, input, &Budget::of(Duration::from_mins(1))) {
        Ok(read) => serde_json::to_value(read).expect("a reply"),
        Err(Halt::Refused(why)) => json!({"refused": why.code()}),
        Err(Halt::Late) => json!({"refused": "late"}),
    }
}

pub(crate) fn scope(vault: &Path, project: &str, picked: Option<(&Path, &str)>) -> Value {
    let picked = picked.map(|(folder, digest)| {
        json!({"sourcePath": folder.to_string_lossy(), "expectedBindingDigest": digest})
    });
    asked::<GrayAreaScope>(json!({
        "vaultPath": vault.to_string_lossy(), "projectSlug": project, "picked": picked,
    }))
}

pub(crate) fn evidence(vault: &Path, uids: &[&str], binding_digest: &str) -> Value {
    asked::<GrayAreaEvidence>(json!({
        "vaultPath": vault.to_string_lossy(), "projectSlug": "project", "selectedUids": uids,
        "expectedBindingDigest": binding_digest,
    }))
}

/// [`evidence`] of a check that finds what `read` gives, whatever else happens while it does.
#[cfg(unix)]
pub(crate) fn evidence_while(
    vault: &Path,
    uids: &[&str],
    binding_digest: &str,
    read: impl FnOnce() -> crate::evidence::CheckEvidence,
) -> Value {
    let input = serde_json::from_value(json!({
        "vaultPath": vault.to_string_lossy(), "projectSlug": "project", "selectedUids": uids,
        "expectedBindingDigest": binding_digest,
    }));
    let budget = Budget::of(Duration::from_mins(1));
    let input = input.expect("an input");
    match evidence_of(&input, &budget, |_, _, _, _| Ok(read())) {
        Ok(read) => serde_json::to_value(read).expect("a reply"),
        Err(Halt::Refused(why)) => json!({"refused": why.code()}),
        Err(Halt::Late) => json!({"refused": "late"}),
    }
}

/// `basis` goes back as it was answered.
pub(crate) fn standing(vault: &Path, basis: &EvidenceBasis, seen: &[(&str, &str)]) -> Value {
    let seen = seen.iter();
    let seen: Vec<Value> = seen
        .map(|(path, sha256)| json!({"path": path, "fullFileSha256": sha256}))
        .collect();
    asked::<GrayAreaStanding>(json!({
        "vaultPath": vault.to_string_lossy(), "basis": basis, "seen": seen,
    }))
}
