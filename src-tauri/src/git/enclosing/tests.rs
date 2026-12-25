use super::*;
use std::fs;
use std::process::Command;

use crate::git::test_support::presses::git_init_project;
use crate::vault::{EnforcedScope, grant_source_root};

/// A Git work tree at `<base>/project` holding an Atlas-made `atlas/` folder: the folder granted as
/// a vault and the project as a source root, either of which `project_root` counts as granted.
struct Project {
    root: PathBuf,
    vault: PathBuf,
    _scope: EnforcedScope,
    _base: crate::test_folder::TestFolder,
}

impl Project {
    fn new(label: &str) -> Self {
        Self::with_vault(label, &["atlas"])
    }

    fn with_vault(label: &str, vault_below_root: &[&str]) -> Self {
        let base = crate::test_folder::TestFolder::new(&format!("enclosing-{label}"));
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
        let root = crate::verbatim::canonicalize(&root).unwrap();
        let vault = crate::verbatim::canonicalize(&vault).unwrap();
        let scope = EnforcedScope::granting(std::slice::from_ref(&vault));
        grant_source_root(&root);
        Self {
            root,
            vault,
            _scope: scope,
            _base: base,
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
        enclosing(&GrantedVault::at(&project.vault), "storefront"),
        Enclosing::WorkTree(project.root.clone())
    );
    assert_eq!(
        enclosing(&GrantedVault::at(&project.vault), ""),
        Enclosing::WorkTree(project.root.clone()),
        "a folder with no project node"
    );
}

#[test]
fn a_binding_file_that_records_only_other_projects_leaves_the_project_unbound() {
    let project = Project::new("other-project");
    project.write_binding_file(&binding_file_for("billing"));
    assert_eq!(
        enclosing(&GrantedVault::at(&project.vault), "storefront"),
        Enclosing::WorkTree(project.root.clone())
    );
}

#[test]
fn a_recorded_binding_keeps_its_own_answer_even_when_it_cannot_be_read() {
    let project = Project::new("bound");
    project.write_binding_file(&binding_file_for("storefront"));
    assert_eq!(
        enclosing(&GrantedVault::at(&project.vault), "storefront"),
        Enclosing::Nothing
    );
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
            enclosing(&GrantedVault::at(&project.vault), "storefront"),
            Enclosing::Nothing,
            "{text}"
        );
    }
}

#[test]
fn any_folder_inside_a_granted_work_tree_reads_it() {
    for (label, below) in [
        ("top", &[] as &[&str]),
        ("deeper", &["docs", "atlas"]),
        ("named", &["ontology"]),
    ] {
        let project = Project::with_vault(label, below);
        assert_eq!(
            enclosing(&GrantedVault::at(&project.vault), "storefront"),
            Enclosing::WorkTree(project.root.clone()),
            "{label}"
        );
    }
}

#[test]
fn a_project_git_does_not_track_is_named_so_the_page_can_say_where_git_would_start() {
    let project = Project::new("no-git");
    fs::remove_dir_all(project.root.join(".git")).unwrap();
    assert_eq!(
        enclosing(&GrantedVault::at(&project.vault), "storefront"),
        Enclosing::UntrackedProject(project.root.clone())
    );
    project.write_binding_file(&binding_file_for("storefront"));
    assert_eq!(
        enclosing(&GrantedVault::at(&project.vault), "storefront"),
        Enclosing::Nothing,
        "a recorded binding still keeps its own answer"
    );
}

#[test]
fn a_git_entry_git_refuses_is_history_the_person_has_not_a_project_without_git() {
    let project = Project::new("broken-git");
    fs::remove_dir_all(project.root.join(".git")).unwrap();
    fs::write(project.root.join(".git"), "gitdir: /nowhere\n").unwrap();
    assert_eq!(
        enclosing(&GrantedVault::at(&project.vault), "storefront"),
        Enclosing::Nothing
    );
}

#[test]
fn an_ungranted_project_folder_is_not_read() {
    let project = Project::new("ungranted");
    let _narrow = EnforcedScope::granting(std::slice::from_ref(&project.vault));
    assert_eq!(
        enclosing(&GrantedVault::at(&project.vault), "storefront"),
        Enclosing::Nothing
    );
}

fn vault_text(project: &Project) -> String {
    project.vault.to_string_lossy().into_owned()
}

fn entries(folder: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

#[test]
fn a_press_starts_git_in_the_untracked_project_and_adds_nothing_else() {
    let project = Project::new("init-project");
    fs::remove_dir_all(project.root.join(".git")).unwrap();
    fs::write(project.vault.join("note.md"), "# Note\n").unwrap();

    let result = git_init_project(vault_text(&project), "storefront".into()).unwrap();

    let value = serde_json::to_value(&result).unwrap();
    assert_eq!(value["initialized"], true);
    assert_eq!(
        value["repoRoot"],
        project.root.to_string_lossy().into_owned()
    );
    assert_eq!(entries(&project.root), [".git", "atlas"]);
    assert_eq!(
        entries(&project.vault),
        ["note.md"],
        "nothing written in the vault"
    );
    let commits = Command::new("git")
        .args(["rev-list", "--all", "--count"])
        .current_dir(&project.root)
        .output()
        .unwrap();
    assert_eq!(
        String::from_utf8_lossy(&commits.stdout).trim(),
        "0",
        "no commit"
    );
    assert_eq!(
        enclosing(&GrantedVault::at(&project.vault), "storefront"),
        Enclosing::WorkTree(project.root.clone()),
        "Merged now reads the project"
    );
}

#[test]
fn a_press_starts_nothing_where_the_page_would_not_offer_it() {
    let tracked = Project::new("init-tracked");
    let bound = Project::new("init-bound");
    fs::remove_dir_all(bound.root.join(".git")).unwrap();
    bound.write_binding_file(&binding_file_for("storefront"));
    let named = Project::with_vault("init-named", &["ontology"]);
    fs::remove_dir_all(named.root.join(".git")).unwrap();
    let unreadable = Project::new("init-unreadable");
    fs::remove_dir_all(unreadable.root.join(".git")).unwrap();
    unreadable.write_binding_file("{ not json");
    let nested = Project::new("init-nested");
    fs::remove_dir_all(nested.root.join(".git")).unwrap();
    fs::create_dir(nested.root.parent().unwrap().join(".git")).unwrap();
    let ungranted = Project::new("init-ungranted");
    fs::remove_dir_all(ungranted.root.join(".git")).unwrap();
    let _narrow = EnforcedScope::granting(&[
        tracked.vault.clone(),
        bound.vault.clone(),
        named.vault.clone(),
        unreadable.vault.clone(),
        nested.vault.clone(),
        ungranted.vault.clone(),
    ]);
    // The narrow scope above drops every project grant; all but the last are granted again.
    for project in [&tracked, &bound, &named, &unreadable, &nested] {
        grant_source_root(&project.root);
    }

    for (project, slug, case) in [
        (&tracked, "storefront", "a project Git already tracks"),
        (
            &bound,
            "storefront",
            "a project whose binding records its own folder",
        ),
        (&named, "storefront", "a folder that is not Atlas-made"),
        (
            &unreadable,
            "",
            "a binding file that cannot be read, whatever the page names",
        ),
        (
            &nested,
            "storefront",
            "a project inside a folder with a .git entry Git refuses",
        ),
        (
            &ungranted,
            "storefront",
            "a project folder that is not granted",
        ),
    ] {
        let before = entries(&project.root);
        let error = git_init_project(vault_text(project), slug.into()).unwrap_err();
        assert!(
            error.contains("git-init-project-unavailable"),
            "{case}: {error}"
        );
        assert_eq!(entries(&project.root), before, "{case}: nothing written");
    }
}

/// Its folders carry no `.git` entry, so only Git can say that they are a repository's own.
#[test]
fn a_bare_repository_around_the_folder_is_never_a_project_without_git() {
    let project = Project::new("bare-project");
    fs::remove_dir_all(project.root.join(".git")).unwrap();
    let out = Command::new("git")
        .args(["init", "-q", "--bare"])
        .current_dir(&project.root)
        .output()
        .unwrap();
    assert!(out.status.success(), "git init --bare");
    let before = entries(&project.root);

    assert_eq!(
        enclosing(&GrantedVault::at(&project.vault), "storefront"),
        Enclosing::Nothing
    );
    assert!(git_init_project(vault_text(&project), "storefront".into()).is_err());
    assert_eq!(entries(&project.root), before, "nothing written");
}

#[test]
fn the_just_start_container_is_never_taken_for_a_project() {
    let project = Project::new("container");
    fs::remove_dir_all(project.root.join(".git")).unwrap();
    assert_eq!(
        enclosing_beside(&GrantedVault::at(&project.vault), "storefront", None),
        Enclosing::UntrackedProject(project.root.clone())
    );
    assert_eq!(
        enclosing_beside(
            &GrantedVault::at(&project.vault),
            "storefront",
            Some(&project.root)
        ),
        Enclosing::Nothing,
        "a folder named atlas in ~/Ontology Atlas leaves the container alone"
    );
    let tracked = Project::new("container-tracked");
    assert_eq!(
        enclosing_beside(
            &GrantedVault::at(&tracked.vault),
            "storefront",
            Some(&tracked.root)
        ),
        Enclosing::Nothing,
        "nor is a container someone keeps in Git one project's history"
    );
}
