//! The organization folder's commands: the Organization screen's one read, the judge of an
//! agent's write, a person's ruling and its Undo, and the read log. The rules are
//! `organization_documents`; reads run on the folder's read pool, and every write goes through
//! the same path a person's save takes (`vault::write::write_vault_text_file`).

use std::collections::BTreeSet;

use confined_files::VaultRoot;
use organization_documents::{
    append_read_entry, judge_write, overview, read_folder, read_sources, restore_ruled_out,
    rule_out, Overview, Problem, Ruled, READ_LOG_PATH, READ_LOG_SLUG,
};

use crate::open_vault::pool::{run_on, Pool};
use crate::vault::scope::canonical_root;
use crate::vault::write::write_vault_text_file;

fn open(root_path: &str) -> Result<VaultRoot, String> {
    let root = canonical_root(root_path)?;
    VaultRoot::open(&root).map_err(|error| error.to_string())
}

/// The text of the vault file `slug` names, `None` when nothing is there.
fn read_text(vault: &VaultRoot, slug: &str) -> Option<String> {
    let snapshot = vault.read_path(slug).ok()?.read_snapshot().ok()??;
    Some(String::from_utf8_lossy(&snapshot.bytes).into_owned())
}

/// The Organization screen's value for the granted folder at `root_path` on `today`. A document
/// that cannot be read is counted in the answer; only a folder that is not granted fails the call.
#[tauri::command]
pub(crate) async fn organization_overview(
    root_path: String,
    today: String,
) -> Result<Overview, String> {
    let vault = open(&root_path)?;
    Ok(run_on(Pool::Read, move || {
        Ok(overview(&read_folder(&vault), &today))
    })
    .await?)
}

/// The problems of an agent writing `text` at the vault path `path`; empty when it may.
#[tauri::command]
pub(crate) async fn organization_judge_write(
    root_path: String,
    path: String,
    text: String,
) -> Result<Vec<Problem>, String> {
    let vault = open(&root_path)?;
    Ok(run_on(Pool::Read, move || {
        let folder = read_folder(&vault);
        let on_disk = path
            .strip_suffix(".md")
            .and_then(|slug| read_text(&vault, slug));
        Ok(judge_write(
            &path,
            &text,
            on_disk.as_deref(),
            &folder,
            |cited| read_sources(&vault, cited),
        ))
    })
    .await?)
}

/// Writes a ruling's text, when it changed anything, and answers how many claims it changed.
async fn write_ruled(root_path: String, slug: &str, ruled: Ruled) -> Result<usize, String> {
    if ruled.changed > 0 {
        write_vault_text_file(root_path, format!("{slug}.md"), ruled.text, None).await?;
    }
    Ok(ruled.changed)
}

/// Says `answer` is how it is for `says` on the document `slug`: every other standing answer is
/// ruled out on `today`. Answers how many claims were ruled out.
#[tauri::command]
pub(crate) async fn organization_rule(
    root_path: String,
    slug: String,
    says: String,
    answer: String,
    today: String,
) -> Result<usize, String> {
    let vault = open(&root_path)?;
    let target = slug.clone();
    let ruled = run_on(Pool::Read, move || {
        Ok(
            rule_out(&read_folder(&vault), &target, &says, &answer, &today)
                .map_err(|refusal| refusal.to_string()),
        )
    })
    .await??;
    write_ruled(root_path, &slug, ruled).await
}

/// Undoes the rulings of `says` on the document `slug`. Answers how many claims were restored.
#[tauri::command]
pub(crate) async fn organization_restore(
    root_path: String,
    slug: String,
    says: String,
) -> Result<usize, String> {
    let vault = open(&root_path)?;
    let target = slug.clone();
    let ruled = run_on(Pool::Read, move || {
        let text =
            read_text(&vault, &target).ok_or_else(|| format!("no organization document {target}"));
        Ok(text.and_then(|text| {
            restore_ruled_out(&text, &says).map_err(|refusal| refusal.to_string())
        }))
    })
    .await??;
    write_ruled(root_path, &slug, ruled).await
}

/// Appends one entry to `organization/_log.md`: `sources` were read at `at` by `writer`.
#[tauri::command]
pub(crate) async fn organization_log_read(
    root_path: String,
    sources: Vec<String>,
    writer: String,
    at: String,
) -> Result<(), String> {
    let vault = open(&root_path)?;
    let unique: BTreeSet<String> = sources.into_iter().collect();
    let sources: Vec<String> = unique.into_iter().collect();
    let text = run_on(Pool::Read, move || {
        Ok(append_read_entry(
            read_text(&vault, READ_LOG_SLUG).as_deref(),
            &at,
            &sources,
            &writer,
        ))
    })
    .await?;
    write_vault_text_file(root_path, READ_LOG_PATH.to_string(), text, None).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::grants::EnforcedScope;
    use tauri::async_runtime::block_on;

    const RULED_DOCUMENT: &str = "---\ntype: decision\ntitle: Threshold\nsummary: When.\nclaims:\n  - says: threshold\n    value: 500\n    basis: written\n    when: 2025-06-01\n    source: sources/manual.md\n    quote: \"above 500\"\n  - says: threshold\n    value: 700\n    basis: seen\n    when: 2026-11-20\n    source: sources/manual.md\n    quote: \"now 700\"\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n";

    #[test]
    fn an_ungranted_folder_is_refused_and_a_granted_one_is_read_ruled_restored_and_logged() {
        let base = std::env::temp_dir().join(format!("atlas-organization-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let vault = base.join("vault");
        let elsewhere = base.join("elsewhere");
        std::fs::create_dir_all(vault.join("organization/decisions")).unwrap();
        std::fs::create_dir_all(vault.join("sources")).unwrap();
        std::fs::create_dir_all(&elsewhere).unwrap();
        std::fs::write(vault.join("sources/manual.md"), "above 500, and now 700.\n").unwrap();
        std::fs::write(vault.join("sources/unread.md"), "nothing cited\n").unwrap();
        std::fs::write(
            vault.join("organization/decisions/threshold.md"),
            RULED_DOCUMENT,
        )
        .unwrap();
        let vault = std::fs::canonicalize(vault).unwrap();
        let root = vault.to_string_lossy().to_string();
        let scope = EnforcedScope::granting(std::slice::from_ref(&vault));

        let refused = block_on(organization_overview(
            elsewhere.to_string_lossy().to_string(),
            "2026-11-25".into(),
        ))
        .unwrap_err();
        assert!(refused.contains("not-granted"), "{refused}");

        let answer = block_on(organization_overview(root.clone(), "2026-11-25".into())).unwrap();
        let json = serde_json::to_value(&answer).unwrap();
        assert_eq!(json["documentsRead"], 1);
        assert_eq!(json["accountsDiffer"][0]["between"][0], "written-seen");
        assert_eq!(
            json["sourcesUnread"],
            serde_json::json!(["sources/unread.md"])
        );

        let slug = "organization/decisions/threshold".to_string();
        let ruled = block_on(organization_rule(
            root.clone(),
            slug.clone(),
            "threshold".into(),
            "700".into(),
            "2026-11-25".into(),
        ));
        assert_eq!(ruled, Ok(1));
        let file = vault.join("organization/decisions/threshold.md");
        assert!(std::fs::read_to_string(&file)
            .unwrap()
            .contains("    ruled_out: 2026-11-25\n"));
        let again = block_on(organization_rule(
            root.clone(),
            slug.clone(),
            "threshold".into(),
            "700".into(),
            "2026-11-25".into(),
        ));
        assert_eq!(again, Ok(0));
        assert_eq!(
            block_on(organization_restore(root.clone(), slug, "threshold".into())),
            Ok(1)
        );
        assert_eq!(std::fs::read_to_string(&file).unwrap(), RULED_DOCUMENT);

        let problems = block_on(organization_judge_write(
            root.clone(),
            "notes.md".into(),
            "x".into(),
        ))
        .unwrap();
        assert_eq!(problems[0].code, "outside-organization");

        block_on(organization_log_read(
            root.clone(),
            vec!["sources/unread.md".into()],
            "agent:test".into(),
            "2026-11-25T10:00:00Z".into(),
        ))
        .unwrap();
        let answer = block_on(organization_overview(root, "2026-11-25".into())).unwrap();
        assert!(answer.sources_unread.is_empty());

        drop(scope);
        let _ = std::fs::remove_dir_all(&base);
    }
}
