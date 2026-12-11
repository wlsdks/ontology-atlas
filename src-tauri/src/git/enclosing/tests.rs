use super::*;
use crate::vault::grants::{grant_source_root, EnforcedScope};
use std::fs;
use std::process::Command;

/// A Git work tree at `<base>/project` holding an Atlas-made `atlas/` folder, both granted as the
/// app grants them when it makes the folder.
struct Project {
    root: PathBuf,
    vault: PathBuf,
    _scope: EnforcedScope,
}

impl Project {
    fn new(label: &str) -> Self {
        Self::with_vault(label, &["atlas"])
    }

    fn with_vault(label: &str, vault_below_root: &[&str]) -> Self {
        let base = std::env::temp_dir().join(format!(
            "atlas-enclosing-{label}-{}-{}",
            std::process::id(),
            uuid::Uuid::new_v4()
        ));
        let root = base.join("project");
        let vault = vault_below_root
            .iter()
            .fold(root.clone(), |path, part| path.join(part));
        fs::create_dir_all(&vault).unwrap();
        let out = Command::new("git")
            .args(["init", "-q"])
            .current_dir(&root)
            .output()
            .unwrap();
        assert!(out.status.success(), "git init");
        let root = fs::canonicalize(&root).unwrap();
        let vault = fs::canonicalize(&vault).unwrap();
        let scope = EnforcedScope::granting(std::slice::from_ref(&vault));
        grant_source_root(&root);
        Project {
            root,
            vault,
            _scope: scope,
        }
    }

    fn write_binding_file(&self, text: &str) {
        let folder = self.vault.join(".ontology-atlas");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("project-sources.json"), text).unwrap();
    }
}

fn binding_file_for(project: &str) -> String {
    serde_json::json!({
        "contractVersion": 1,
        "bindings": [{ "projectSlug": project, "rootPath": "/elsewhere", "kind": "git" }]
    })
    .to_string()
}

#[test]
fn an_unbound_project_reads_the_work_tree_its_atlas_folder_lives_in() {
    let project = Project::new("unbound");
    assert_eq!(
        enclosing(&project.vault, "storefront"),
        Enclosing::WorkTree(project.root.clone())
    );
    assert_eq!(
        enclosing(&project.vault, ""),
        Enclosing::WorkTree(project.root.clone()),
        "a folder with no project node"
    );
}

#[test]
fn a_binding_file_that_records_only_other_projects_leaves_the_project_unbound() {
    let project = Project::new("other-project");
    project.write_binding_file(&binding_file_for("billing"));
    assert_eq!(
        enclosing(&project.vault, "storefront"),
        Enclosing::WorkTree(project.root.clone())
    );
}

#[test]
fn a_recorded_binding_keeps_its_own_answer_even_when_it_cannot_be_read() {
    let project = Project::new("bound");
    project.write_binding_file(&binding_file_for("storefront"));
    assert_eq!(enclosing(&project.vault, "storefront"), Enclosing::Nothing);
}

#[test]
fn a_binding_file_that_cannot_be_parsed_is_never_guessed_past() {
    let project = Project::new("malformed");
    for text in [
        "{ not json",
        r#"{"contractVersion":2,"bindings":[]}"#,
        r#"{"contractVersion":1}"#,
        r#"{"contractVersion":1,"bindings":[null]}"#,
        r#"{"contractVersion":1,"bindings":[{"project_slug":"storefront","rootPath":"/elsewhere"}]}"#,
    ] {
        project.write_binding_file(text);
        assert_eq!(
            enclosing(&project.vault, "storefront"),
            Enclosing::Nothing,
            "{text}"
        );
    }
}

#[test]
fn a_folder_deeper_in_the_work_tree_is_not_atlas_made() {
    let project = Project::with_vault("deeper", &["docs", "atlas"]);
    assert_eq!(enclosing(&project.vault, "storefront"), Enclosing::Nothing);
}

#[test]
fn a_folder_not_named_atlas_is_not_atlas_made() {
    let project = Project::with_vault("named", &["ontology"]);
    assert_eq!(enclosing(&project.vault, "storefront"), Enclosing::Nothing);
}

#[test]
fn a_project_git_does_not_track_is_named_so_the_page_can_say_where_git_would_start() {
    let project = Project::new("no-git");
    fs::remove_dir_all(project.root.join(".git")).unwrap();
    assert_eq!(
        enclosing(&project.vault, "storefront"),
        Enclosing::UntrackedProject(project.root.clone())
    );
    project.write_binding_file(&binding_file_for("storefront"));
    assert_eq!(
        enclosing(&project.vault, "storefront"),
        Enclosing::Nothing,
        "a recorded binding still keeps its own answer"
    );
}

#[test]
fn a_git_entry_git_refuses_is_history_the_person_has_not_a_project_without_git() {
    let project = Project::new("broken-git");
    fs::remove_dir_all(project.root.join(".git")).unwrap();
    fs::write(project.root.join(".git"), "gitdir: /nowhere\n").unwrap();
    assert_eq!(enclosing(&project.vault, "storefront"), Enclosing::Nothing);
}

#[test]
fn an_ungranted_project_folder_is_not_read() {
    let project = Project::new("ungranted");
    let _narrow = EnforcedScope::granting(std::slice::from_ref(&project.vault));
    assert_eq!(enclosing(&project.vault, "storefront"), Enclosing::Nothing);
}
