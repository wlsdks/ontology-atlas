use super::continuity::inspect_project_source_continuity;
use super::*;
use std::fs;
use std::process::Command;
use std::time::UNIX_EPOCH;

#[test]
fn inspect_project_source_returns_a_deterministic_bounded_folder_inventory() {
    let root_temp = tempfile::tempdir().expect("a temporary folder");
    let root = root_temp.path().join(format!(
        "ontology-atlas-project-source-folder-{}",
        std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(root.join("src")).unwrap();
    fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
    fs::write(root.join("README.md"), "hello").unwrap();
    fs::write(root.join("src/index.ts"), "export const value = 1;\n").unwrap();
    fs::write(root.join("node_modules/pkg/index.js"), "ignored").unwrap();

    let first = inspect_project_source(root.to_string_lossy().to_string(), None).unwrap();
    let second = inspect_project_source(root.to_string_lossy().to_string(), None).unwrap();

    assert_eq!(first.kind, "folder");
    // The folder as Atlas and the MCP server print it, links resolved: on Windows without the
    // `\\?\` prefix `fs::canonicalize` adds, as the source id is a digest of this text.
    assert_eq!(
        first.root_path,
        confined_files::real_path(&root).unwrap().to_string_lossy()
    );
    assert!(first.source_id.starts_with("sha256:"));
    assert!(first.fingerprint.starts_with("sha256:"));
    assert_eq!(first.revision, first.fingerprint);
    assert_eq!(first.dirty, None);
    assert!(!first.truncated);
    assert_eq!(first.files, ["README.md", "src/index.ts"]);
    assert_eq!(first.fingerprint, second.fingerprint);
    assert_eq!(first.source_id, second.source_id);
}

#[test]
fn inspect_project_source_promotes_a_selected_subfolder_to_its_git_worktree() {
    let root_temp = tempfile::tempdir().expect("a temporary folder");
    let root = root_temp.path().join(format!(
        "ontology-atlas-project-source-git-{}",
        std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(root.join("packages/app")).unwrap();
    fs::write(root.join("README.md"), "repo\n").unwrap();
    fs::write(
        root.join("packages/app/index.ts"),
        "export const value = 1;\n",
    )
    .unwrap();

    for args in [
        vec!["init"],
        vec!["config", "user.email", "atlas@example.invalid"],
        vec!["config", "user.name", "Atlas Test"],
        vec!["add", "."],
        vec!["commit", "-m", "initial"],
    ] {
        let output = Command::new("git")
            .args(args)
            .current_dir(&root)
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
    }
    Command::new("git")
        .args([
            "remote",
            "add",
            "origin",
            "git@example.invalid:private/repo.git",
        ])
        .current_dir(&root)
        .output()
        .unwrap();
    let selected = root.join("packages/app");
    let clean = inspect_project_source(selected.to_string_lossy().to_string(), None).unwrap();
    assert_eq!(clean.dirty, Some(false));

    fs::write(
        root.join("packages/app/index.ts"),
        "export const value = 2;\n",
    )
    .unwrap();
    fs::write(root.join("packages/app/new.ts"), "export {};\n").unwrap();

    let inspection = inspect_project_source(selected.to_string_lossy().to_string(), None).unwrap();
    let head = Command::new("git")
        .args(["rev-parse", "HEAD"])
        .current_dir(&root)
        .output()
        .unwrap();

    assert_eq!(inspection.kind, "git");
    assert_eq!(
        inspection.root_path,
        confined_files::real_path(&root).unwrap().to_string_lossy()
    );
    assert_eq!(
        inspection.revision,
        String::from_utf8_lossy(&head.stdout).trim()
    );
    assert_eq!(inspection.dirty, Some(true));
    assert_ne!(inspection.fingerprint, clean.fingerprint);
    assert_eq!(
        inspection.files,
        ["README.md", "packages/app/index.ts", "packages/app/new.ts"]
    );
    assert!(
        !inspection
            .files
            .iter()
            .any(|path| path.starts_with(".git/"))
    );
    assert!(!inspection.source_id.contains("example.invalid"));
    assert!(!inspection.fingerprint.contains("example.invalid"));
}

#[test]
fn meaning_transition_continuity_excludes_only_target_and_archive() {
    let root_temp = tempfile::tempdir().expect("a temporary folder");
    let root = root_temp.path().join(format!(
        "ontology-atlas-continuity-{}",
        std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let vault = root.join("docs/ontology");
    fs::create_dir_all(vault.join("capabilities")).unwrap();
    fs::create_dir_all(root.join("src")).unwrap();
    fs::write(vault.join("capabilities/refund.md"), "before\n").unwrap();
    fs::write(root.join("src/index.ts"), "export const value = 1;\n").unwrap();
    for args in [
        vec!["init"],
        vec!["config", "user.email", "atlas@example.invalid"],
        vec!["config", "user.name", "Atlas Test"],
        vec!["add", "."],
        vec!["commit", "-m", "initial"],
    ] {
        let output = Command::new("git")
            .args(args)
            .current_dir(&root)
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
    }
    let observe = || {
        inspect_project_source_continuity(
            root.to_string_lossy().to_string(),
            vault.to_string_lossy().to_string(),
            "capabilities/refund".into(),
        )
        .unwrap()
    };
    let baseline = observe();
    assert_eq!(baseline.source.dirty, Some(false));
    assert_eq!(
        baseline.exclusions.target.as_deref(),
        Some("docs/ontology/capabilities/refund.md")
    );

    fs::write(
        vault.join("capabilities/refund.md"),
        "after meaning write\n",
    )
    .unwrap();
    fs::create_dir_all(vault.join(".ontology-atlas/meaning-transitions/artifacts")).unwrap();
    fs::write(
        vault.join(".ontology-atlas/meaning-transitions/transition.md"),
        "record\n",
    )
    .unwrap();
    let meaning_only = observe();
    assert_eq!(meaning_only.source.fingerprint, baseline.source.fingerprint);
    assert_eq!(meaning_only.source.dirty, Some(false));

    fs::write(vault.join(".ontology-atlas/project-sources.json"), "{}\n").unwrap();
    let config_drift = observe();
    assert_ne!(config_drift.source.fingerprint, baseline.source.fingerprint);
    assert_eq!(config_drift.source.dirty, Some(true));
    fs::remove_file(vault.join(".ontology-atlas/project-sources.json")).unwrap();

    fs::write(root.join("src/index.ts"), "export const value = 2;\n").unwrap();
    assert_ne!(observe().source.fingerprint, baseline.source.fingerprint);
}

#[cfg(unix)]
#[test]
fn meaning_transition_continuity_rejects_traversal_and_symlink_targets() {
    use std::os::unix::fs::symlink;
    let root_temp = tempfile::tempdir().expect("a temporary folder");
    let root = root_temp.path().join(format!(
        "ontology-atlas-continuity-link-{}",
        std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let vault = root.join("vault");
    fs::create_dir_all(vault.join("capabilities")).unwrap();
    fs::write(root.join("outside.md"), "outside\n").unwrap();
    symlink(
        root.join("outside.md"),
        vault.join("capabilities/refund.md"),
    )
    .unwrap();
    fs::write(vault.join("capabilities/order.md"), "order\n").unwrap();
    committed_repository(&root);
    let inspect = |target: &str| {
        inspect_project_source_continuity(
            root.to_string_lossy().into_owned(),
            vault.to_string_lossy().into_owned(),
            target.into(),
        )
        .map(|_| ())
    };
    assert_eq!(inspect("capabilities/order"), Ok(()));
    assert_eq!(
        inspect("../outside"),
        Err("relative path must stay inside the selected vault".into())
    );
    assert_eq!(
        inspect("capabilities/refund"),
        Err("continuity target must be an existing regular vault file".into())
    );
}

fn committed_repository(root: &std::path::Path) {
    for args in [
        vec!["init"],
        vec!["config", "user.email", "atlas@example.invalid"],
        vec!["config", "user.name", "Atlas Test"],
        vec!["add", "."],
        vec!["commit", "-m", "initial"],
    ] {
        let output = Command::new("git")
            .args(args)
            .current_dir(root)
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
    }
}

/// The index still lists `docs/x.md`; the work tree replaced `docs` with a link to a folder
/// nobody granted. Only the last part of the name is a plain file, so a check of that part alone
/// would open the file behind the link.
#[cfg(unix)]
#[test]
fn continuity_refuses_a_listed_file_behind_a_linked_folder_that_leaves_the_source() {
    let root_temp = tempfile::tempdir().expect("a temporary folder");
    let outside_temp = tempfile::tempdir().expect("a folder nobody granted");
    let root = root_temp.path().join("repo");
    let vault = root.join("vault");
    fs::create_dir_all(vault.join("capabilities")).unwrap();
    fs::create_dir_all(root.join("docs")).unwrap();
    fs::write(vault.join("capabilities/refund.md"), "meaning\n").unwrap();
    fs::write(root.join("docs/x.md"), "granted\n").unwrap();
    committed_repository(&root);
    fs::write(outside_temp.path().join("x.md"), "not granted\n").unwrap();
    fs::remove_dir_all(root.join("docs")).unwrap();
    std::os::unix::fs::symlink(outside_temp.path(), root.join("docs")).unwrap();

    let observed = inspect_project_source_continuity(
        root.to_string_lossy().to_string(),
        vault.to_string_lossy().to_string(),
        "capabilities/refund".into(),
    );
    assert!(
        observed.is_err(),
        "a file behind a link out of the source was hashed: {observed:?}"
    );
}

/// A link inside the source that stays inside it is no way out, so the file behind it still counts.
#[cfg(unix)]
#[test]
fn continuity_still_reads_a_listed_file_behind_a_link_that_stays_inside() {
    let root_temp = tempfile::tempdir().expect("a temporary folder");
    let root = root_temp.path().join("repo");
    let vault = root.join("vault");
    fs::create_dir_all(vault.join("capabilities")).unwrap();
    fs::create_dir_all(root.join("docs")).unwrap();
    fs::create_dir_all(root.join("kept")).unwrap();
    fs::write(vault.join("capabilities/refund.md"), "meaning\n").unwrap();
    fs::write(root.join("docs/x.md"), "granted\n").unwrap();
    committed_repository(&root);
    fs::write(root.join("kept/x.md"), "moved inside\n").unwrap();
    fs::remove_dir_all(root.join("docs")).unwrap();
    std::os::unix::fs::symlink(root.join("kept"), root.join("docs")).unwrap();
    let observe = || {
        inspect_project_source_continuity(
            root.to_string_lossy().to_string(),
            vault.to_string_lossy().to_string(),
            "capabilities/refund".into(),
        )
        .expect("a link inside the source is read")
    };
    let before = observe();
    fs::write(root.join("kept/x.md"), "changed inside\n").unwrap();
    assert_ne!(observe().source.fingerprint, before.source.fingerprint);
}

#[test]
fn a_source_git_run_past_its_deadline_is_stopped_and_said() {
    let root_temp = tempfile::tempdir().expect("a temporary folder");
    let root = root_temp.path().join("repo");
    fs::create_dir_all(&root).unwrap();
    fs::write(root.join("a.md"), "a\n").unwrap();
    committed_repository(&root);
    let error = run_source_git_within(&root, &["status"], std::time::Duration::ZERO)
        .expect_err("a zero deadline ends the run");
    assert_eq!(
        error,
        "git source inspection failed: git did not finish in time"
    );
}

#[test]
fn inspect_project_source_uses_git_visible_files_instead_of_ignored_inventory_noise() {
    let root_temp = tempfile::tempdir().expect("a temporary folder");
    let root = root_temp.path().join(format!(
        "ontology-atlas-project-source-git-ignore-{}",
        std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(root.join("src")).unwrap();
    fs::create_dir_all(root.join("generated")).unwrap();
    fs::write(root.join(".gitignore"), "generated/\n").unwrap();
    fs::write(root.join("src/index.ts"), "export const value = 1;\n").unwrap();
    for index in 0..50 {
        fs::write(root.join("generated").join(format!("{index:04}.txt")), "x").unwrap();
    }

    for args in [
        vec!["init"],
        vec!["config", "user.email", "atlas@example.invalid"],
        vec!["config", "user.name", "Atlas Test"],
        vec!["add", "."],
        vec!["commit", "-m", "initial"],
    ] {
        let output = Command::new("git")
            .args(args)
            .current_dir(&root)
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
    }

    let inspection = inspect_project_source(root.to_string_lossy().to_string(), None).unwrap();

    assert!(!inspection.truncated);
    assert_eq!(inspection.files, [".gitignore", "src/index.ts"]);
    assert!(
        !inspection
            .files
            .iter()
            .any(|path| path.starts_with("generated/"))
    );
}

#[test]
fn inspect_project_source_is_registered_with_the_tauri_invoke_handler() {
    let source = include_str!("../lib.rs");
    let handler = source
        .split("tauri::generate_handler![")
        .nth(1)
        .and_then(|rest| rest.split("])").next())
        .expect("Tauri invoke handler");

    assert!(handler.contains("project_source::inspect_project_source,"));
}

#[test]
fn a_vault_inside_the_repository_does_not_change_its_own_source_probe() {
    let root_temp = tempfile::tempdir().expect("a temporary folder");
    let root = root_temp.path().join(format!(
        "ontology-atlas-project-source-vault-inside-{}",
        std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(root.join("src")).unwrap();
    fs::create_dir_all(root.join("atlas/projects")).unwrap();
    fs::write(root.join("src/main.go"), "package main\n").unwrap();
    fs::write(
        root.join("atlas/projects/app.md"),
        "---\nkind: project\n---\n",
    )
    .unwrap();
    for args in [
        vec!["init"],
        vec!["config", "user.email", "atlas@example.invalid"],
        vec!["config", "user.name", "Atlas Test"],
        vec!["add", "."],
        vec!["commit", "-m", "initial"],
    ] {
        let output = Command::new("git")
            .args(args)
            .current_dir(&root)
            .output()
            .unwrap();
        assert!(output.status.success());
    }
    let source = root.to_string_lossy().to_string();
    let vault = Some(root.join("atlas").to_string_lossy().to_string());
    let clean = inspect_project_source(source.clone(), vault.clone()).unwrap();
    assert!(!clean.files.iter().any(|file| file.starts_with("atlas/")));
    assert_eq!(clean.files, ["src/main.go"]);

    fs::write(
        root.join("atlas/projects/app.md"),
        "---\nkind: project\n---\nedited\n",
    )
    .unwrap();
    fs::write(root.join("atlas/domains.md"), "new\n").unwrap();
    let after_vault_write = inspect_project_source(source.clone(), vault.clone()).unwrap();
    assert_eq!(after_vault_write.fingerprint, clean.fingerprint);
    assert_eq!(after_vault_write.dirty, Some(false));
    let unexcluded = inspect_project_source(source.clone(), None).unwrap();
    assert_eq!(unexcluded.dirty, Some(true));

    fs::write(root.join("src/main.go"), "package main\n\nfunc main() {}\n").unwrap();
    let after_source_edit = inspect_project_source(source, vault).unwrap();
    assert_ne!(after_source_edit.fingerprint, clean.fingerprint);
    assert_eq!(after_source_edit.dirty, Some(true));
}

#[test]
fn a_vault_path_typed_in_another_case_is_still_the_bound_folder_on_a_case_insensitive_disk() {
    let parent_temp = tempfile::tempdir().expect("a temporary folder");
    let parent = parent_temp.path().join(format!(
        "ontology-atlas-project-source-case-{}",
        std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let root = parent.join("Repo");
    fs::create_dir_all(root.join("src")).unwrap();
    if !parent.join("repo").exists() {
        fs::remove_dir_all(parent).ok();
        return;
    }
    fs::create_dir_all(root.join("atlas")).unwrap();
    fs::write(root.join("src/main.go"), "package main\n").unwrap();
    for args in [
        vec!["init"],
        vec!["config", "user.email", "atlas@example.invalid"],
        vec!["config", "user.name", "Atlas Test"],
        vec!["add", "."],
        vec!["commit", "-m", "initial"],
    ] {
        let output = Command::new("git")
            .args(args)
            .current_dir(&root)
            .output()
            .unwrap();
        assert!(output.status.success());
    }
    fs::write(root.join("atlas/project.md"), "---\nkind: project\n---\n").unwrap();
    let inspection = inspect_project_source(
        parent.join("repo").to_string_lossy().to_string(),
        Some(parent.join("REPO/atlas").to_string_lossy().to_string()),
    )
    .unwrap();
    assert_eq!(inspection.dirty, Some(false));
    assert_eq!(inspection.files, ["src/main.go"]);
}
