use super::append_meaning_transition_bundle_blocking as append_meaning_transition_bundle;
use super::*;
use crate::meaning_transition_archive::read::{
    read_meaning_transition_artifact_text, read_meaning_transition_record_text,
};
use crate::meaning_transition_archive::tests::{fixture, identity};
use std::fs;

#[cfg(unix)]
#[test]
fn bundle_is_artifact_first_record_last_and_idempotent() {
    let (root, name, body, artifact) = fixture();
    let id = identity(&root);
    let path = root.to_string_lossy().into_owned();
    let digest = artifact.digest.clone();
    let first = append_meaning_transition_bundle(
        path.clone(),
        id.clone(),
        name.clone(),
        body.clone(),
        vec![artifact],
    )
    .unwrap();
    assert!(first.record_created && first.artifacts[0].created);
    let retry_artifact = MeaningTransitionArtifactInput {
        digest: digest.clone(),
        content: "proposal bytes".into(),
    };
    let retry = append_meaning_transition_bundle(
        path.clone(),
        id.clone(),
        name.clone(),
        body.clone(),
        vec![retry_artifact],
    )
    .unwrap();
    assert!(!retry.record_created && !retry.artifacts[0].created);
    assert_eq!(
        read_meaning_transition_artifact_text(path.clone(), id.clone(), digest).unwrap(),
        "proposal bytes"
    );
    assert_eq!(
        read_meaning_transition_record_text(path, id, name).unwrap(),
        body
    );
    fs::remove_dir_all(root).unwrap();
}

#[cfg(unix)]
#[test]
fn a_newer_meaning_transition_record_is_kept_as_it_is() {
    let newer = include_str!("../../../../../tests/fixtures/format-plus-one/meaning-transition.md");
    let (root, name, body, artifact) = fixture();
    let id = identity(&root);
    let path = root.to_string_lossy().into_owned();
    let record = root.join(DIRECTORY).join(&name);
    fs::create_dir_all(record.parent().unwrap()).unwrap();
    fs::write(&record, newer).unwrap();

    let appended = append_meaning_transition_bundle(
        path.clone(),
        id.clone(),
        name.clone(),
        body,
        vec![artifact],
    );
    assert!(appended.is_err());
    assert_eq!(fs::read_to_string(&record).unwrap(), newer);
    let refused = read_meaning_transition_record_text(path, id, name).unwrap_err();
    assert!(refused.starts_with("written-by-newer-atlas"), "{refused}");
}

/// An artifact names no format of its own: other bytes under a digest are all a newer one can be.
#[cfg(unix)]
#[test]
fn a_newer_meaning_transition_artifact_is_kept_as_it_is() {
    let newer =
        include_str!("../../../../../tests/fixtures/format-plus-one/meaning-transition.artifact");
    let (root, name, body, artifact) = fixture();
    let id = identity(&root);
    let path = root.to_string_lossy().into_owned();
    let digest = artifact.digest.clone();
    let hex = digest.trim_start_matches("sha256:");
    let kept = root
        .join(ARTIFACT_DIRECTORY)
        .join(format!("{hex}.artifact"));
    fs::create_dir_all(kept.parent().unwrap()).unwrap();
    fs::write(&kept, newer).unwrap();

    let appended = append_meaning_transition_bundle(
        path.clone(),
        id.clone(),
        name.clone(),
        body,
        vec![artifact],
    );
    assert!(appended.is_err());
    assert_eq!(fs::read_to_string(&kept).unwrap(), newer);
    assert!(!root.join(DIRECTORY).join(name).exists());
    assert!(read_meaning_transition_artifact_text(path, id, digest).is_err());
}

/// The member is linked and its temporary cannot be removed (the folder turned read-only in
/// between): the bundle is published, so the call says so, the member reads back, and the same
/// bundle again finds the identical bytes rather than an identity conflict. The leftover is the
/// vault-open sweep's.
#[cfg(unix)]
#[test]
fn a_temporary_left_after_publication_leaves_the_bundle_published_and_retryable() {
    use std::os::unix::fs::PermissionsExt;
    let (root, name, body, artifact) = fixture();
    let id = identity(&root);
    let path = root.to_string_lossy().into_owned();
    let digest = artifact.digest.clone();
    let folder = root.join(".ontology-atlas/meaning-transitions/artifacts");
    let locked = folder.clone();
    super::super::confined::on_the_next_link(move || {
        fs::set_permissions(&locked, fs::Permissions::from_mode(0o555)).unwrap();
    });
    let first = append_meaning_transition_bundle(
        path.clone(),
        id.clone(),
        name.clone(),
        body.clone(),
        vec![artifact],
    );
    fs::set_permissions(&folder, fs::Permissions::from_mode(0o755)).unwrap();
    let first = first.unwrap();
    assert!(first.record_created && first.artifacts[0].created);
    let leftovers = fs::read_dir(&folder)
        .unwrap()
        .filter(|entry| {
            let name = entry.as_ref().unwrap().file_name();
            confined_files::is_atlas_temporary(&name.to_string_lossy())
        })
        .count();
    assert_eq!(leftovers, 1);

    let again = MeaningTransitionArtifactInput {
        digest: digest.clone(),
        content: "proposal bytes".into(),
    };
    let retry = append_meaning_transition_bundle(path.clone(), id.clone(), name, body, vec![again])
        .unwrap();
    assert!(!retry.record_created && !retry.artifacts[0].created);
    let read = || read_meaning_transition_artifact_text(path.clone(), id.clone(), digest.clone());
    assert_eq!(read().unwrap(), "proposal bytes");
    // Only a leftover in the member's own folder is discounted: another name still refuses it.
    fs::hard_link(
        folder.join(&first.artifacts[0].file_name),
        root.join("another-name.md"),
    )
    .unwrap();
    assert!(read().is_err(), "a member with another name is refused");
    fs::remove_dir_all(root).unwrap();
}

#[cfg(unix)]
#[test]
fn v2_envelope_retains_three_exact_artifacts_without_changing_v1() {
    let (root, name, _, _) = fixture();
    let id = identity(&root);
    let path = root.to_string_lossy().into_owned();
    let artifacts = ["before bytes", "preview bytes", "decision bytes"]
        .into_iter()
        .map(|content| MeaningTransitionArtifactInput {
            digest: format!("sha256:{}", digest_hex(content.as_bytes())),
            content: content.to_string(),
        })
        .collect::<Vec<_>>();
    let body = format!(
        "---\nschema: \"atlas-meaning-transition/v2\"\nevent_id: \"95f4ba81-41f7-483b-a617-2a4be815be32\"\ncreated_at: \"2026-09-14T08:00:00.000Z\"\nproposal: {{\"artifacts\":{{\"retainedBefore\":{{\"contentDigest\":\"{}\"}},\"preview\":{{\"contentDigest\":\"{}\"}},\"decision\":{{\"contentDigest\":\"{}\"}}}}}}\n---\n## Remaining questions\n\nNone recorded.\n",
        artifacts[0].digest, artifacts[1].digest, artifacts[2].digest,
    );
    let result = append_meaning_transition_bundle(
        path.clone(),
        id.clone(),
        name.clone(),
        body.clone(),
        artifacts,
    )
    .unwrap();
    assert!(result.record_created);
    assert_eq!(result.artifacts.len(), 3);
    assert_eq!(
        read_meaning_transition_record_text(path, id, name).unwrap(),
        body
    );
    fs::remove_dir_all(root).unwrap();
}

/// Another account of the same event is refused though its artifact is sound: what a person
/// approved is never written over.
#[cfg(unix)]
#[test]
fn a_changed_record_never_replaces_the_published_one() {
    let (root, name, body, artifact) = fixture();
    let id = identity(&root);
    let path = root.to_string_lossy().into_owned();
    let same_artifact = MeaningTransitionArtifactInput {
        digest: artifact.digest.clone(),
        content: artifact.content.clone(),
    };
    let append = |body: String, artifact| {
        append_meaning_transition_bundle(
            path.clone(),
            id.clone(),
            name.clone(),
            body,
            vec![artifact],
        )
        .map(|appended| appended.record_created)
    };
    assert_eq!(append(body.clone(), artifact), Ok(true));
    assert_eq!(
        append(body.replace("None", "Changed"), same_artifact),
        Err("meaning transition identity conflict; existing bytes were preserved".into())
    );
    assert_eq!(
        read_meaning_transition_record_text(path, id, name).unwrap(),
        body
    );
}

#[cfg(unix)]
#[test]
fn an_artifact_that_is_not_what_its_digest_names_publishes_nothing() {
    let (root, name, body, artifact) = fixture();
    let bad = MeaningTransitionArtifactInput {
        digest: artifact.digest,
        content: "other".into(),
    };
    let path = root.to_string_lossy().into_owned();
    let refused = append_meaning_transition_bundle(path, identity(&root), name, body, vec![bad]);
    assert_eq!(
        refused.unwrap_err(),
        "meaning transition artifact digest does not match its bytes"
    );
    assert!(!root.join(".ontology-atlas").exists());
}

#[cfg(unix)]
#[test]
fn interruption_before_record_leaves_no_visible_transition() {
    let (root, name, body, artifact) = fixture();
    let id = identity(&root);
    let path = root.to_string_lossy().into_owned();
    let digest = artifact.digest.clone();
    let result = append_bundle_after_artifacts(
        path.clone(),
        id.clone(),
        name.clone(),
        body,
        vec![artifact],
        || Err("simulated interruption".into()),
    );
    assert!(result.is_err());
    assert!(read_meaning_transition_record_text(path.clone(), id.clone(), name).is_err());
    assert_eq!(
        read_meaning_transition_artifact_text(path, id, digest).unwrap(),
        "proposal bytes"
    );
    fs::remove_dir_all(root).unwrap();
}

#[cfg(unix)]
#[test]
fn mutated_artifact_blocks_record_publication() {
    let (root, name, body, artifact) = fixture();
    let id = identity(&root);
    let path = root.to_string_lossy().into_owned();
    let artifact_name = artifact_file_name(&artifact.digest).unwrap();
    let result = append_bundle_after_artifacts(
        path.clone(),
        id.clone(),
        name.clone(),
        body,
        vec![artifact],
        || {
            fs::write(
                root.join(ARTIFACT_DIRECTORY).join(&artifact_name),
                "mutated",
            )
            .map_err(|error| error.to_string())
        },
    );
    assert!(result.is_err());
    assert!(read_meaning_transition_record_text(path, id, name).is_err());
    fs::remove_dir_all(root).unwrap();
}

#[cfg(unix)]
#[test]
fn archive_replacement_between_artifact_and_record_is_rejected() {
    let (root, name, body, artifact) = fixture();
    let id = identity(&root);
    let path = root.to_string_lossy().into_owned();
    let artifact_name = artifact_file_name(&artifact.digest).unwrap();
    let moved = root.join("original-transition-archive");
    let result = append_bundle_after_artifacts(path, id, name, body, vec![artifact], || {
        fs::rename(root.join(DIRECTORY), &moved).map_err(|error| error.to_string())?;
        fs::create_dir_all(root.join(ARTIFACT_DIRECTORY)).map_err(|error| error.to_string())?;
        fs::copy(
            moved.join("artifacts").join(&artifact_name),
            root.join(ARTIFACT_DIRECTORY).join(artifact_name),
        )
        .map_err(|error| error.to_string())?;
        Ok(())
    });
    assert!(result.is_err());
    assert_eq!(fs::read_dir(root.join(DIRECTORY)).unwrap().count(), 1);
    fs::remove_dir_all(root).unwrap();
}
