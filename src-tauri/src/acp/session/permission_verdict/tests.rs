use super::*;

#[test]
fn permission_policy_reads_the_path_not_the_title() {
    // Judged by path, not title text, which varies.
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-acp-perm");
    let vault = base.join("vault");
    let outside = base.join("outside");
    std::fs::create_dir_all(&vault).unwrap();
    std::fs::create_dir_all(&outside).unwrap();
    let session_root = crate::verbatim::canonicalize(&vault).unwrap();

    assert_eq!(
        permission_verdict(
            &session_root,
            Some(vault.join("notes.md").to_str().unwrap())
        ),
        PermissionVerdict::AllowInsideVault
    );
    assert_eq!(
        permission_verdict(
            &session_root,
            Some(outside.join("notes.md").to_str().unwrap())
        ),
        PermissionVerdict::Ask,
        "a path outside the vault must ask"
    );
    assert_eq!(
        permission_verdict(&session_root, Some("../escape.md")),
        PermissionVerdict::Ask,
        "a relative path climbing out is outside"
    );
    assert_eq!(
        permission_verdict(&session_root, None),
        PermissionVerdict::Ask,
        "an unknown path must ask"
    );
}

#[test]
fn permission_policy_rejects_invalid_vault_roots_instead_of_allowing_everything() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-acp-invalid-root");
    let outside = base.join("outside.md");
    let not_a_directory = base.join("not-a-directory");
    std::fs::create_dir_all(&base).unwrap();
    std::fs::write(&outside, "outside").unwrap();
    std::fs::write(&not_a_directory, "file").unwrap();

    for invalid_root in [
        Path::new(""),
        Path::new("relative-vault"),
        Path::new("/"),
        base.join("missing").as_path(),
        not_a_directory.as_path(),
    ] {
        assert_eq!(
            permission_verdict(invalid_root, Some(outside.to_str().unwrap())),
            PermissionVerdict::Ask,
            "invalid vault root {invalid_root:?} must not auto-allow any path"
        );
    }
}

#[cfg(unix)]
#[test]
fn permission_policy_rejects_a_session_root_replaced_by_an_outside_symlink() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-acp-replaced-root");
    let vault = base.join("vault");
    let outside = base.join("outside");
    std::fs::create_dir_all(&vault).unwrap();
    std::fs::create_dir_all(&outside).unwrap();
    let session_root = crate::verbatim::canonicalize(&vault).unwrap();
    let secret = outside.join("secret.md");
    std::fs::write(&secret, "outside").unwrap();

    std::fs::remove_dir(&vault).unwrap();
    std::os::unix::fs::symlink(&outside, &vault).unwrap();

    assert_eq!(
        permission_verdict(&session_root, Some(secret.to_str().unwrap())),
        PermissionVerdict::Ask,
        "a root replaced by an outside link after session start must not be accepted"
    );
}

#[cfg(unix)]
#[test]
fn a_symlink_inside_the_vault_pointing_out_is_not_inside() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-acp-link");
    let vault = base.join("vault");
    let outside = base.join("outside");
    std::fs::create_dir_all(&vault).unwrap();
    std::fs::create_dir_all(&outside).unwrap();
    let session_root = crate::verbatim::canonicalize(&vault).unwrap();
    let real = outside.join("secret.md");
    std::fs::write(&real, "x").unwrap();
    let trap = vault.join("looks-inside.md");
    std::os::unix::fs::symlink(&real, &trap).unwrap();

    assert_eq!(
        permission_verdict(&session_root, Some(trap.to_str().unwrap())),
        PermissionVerdict::Ask,
        "a link inside the vault that points outside is outside"
    );
}

#[test]
fn a_parent_step_below_a_missing_directory_is_not_inside() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-acp-parent");
    let vault = base.join("vault");
    std::fs::create_dir_all(&vault).unwrap();
    std::fs::create_dir_all(base.join("outside")).unwrap();
    let session_root = crate::verbatim::canonicalize(&vault).unwrap();
    let climbing = format!(
        "{}/missing-dir/../../outside/secret.md",
        session_root.display()
    );

    assert_eq!(
        permission_verdict(&session_root, Some(&climbing)),
        PermissionVerdict::Ask,
        "a path whose `..` climbs out from under a missing directory is outside"
    );
}

/// A link whose target does not exist yet: a write through it makes the file where it leads, out
/// of the vault, so it asks, at the end of the path or in the middle.
#[cfg(unix)]
#[test]
fn a_link_to_nothing_yet_inside_the_vault_is_not_inside() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let vault = base_temp.path().join("vault");
    std::fs::create_dir_all(vault.join("docs")).unwrap();
    let session_root = crate::verbatim::canonicalize(&vault).unwrap();
    let docs = session_root.join("docs");
    std::os::unix::fs::symlink("../../outside/planted.sh", docs.join("notes.md")).unwrap();
    std::os::unix::fs::symlink("../../outside-missing", docs.join("away")).unwrap();
    let verdict = |path: std::path::PathBuf| permission_verdict(&session_root, path.to_str());
    assert_eq!(verdict(docs.join("notes.md")), PermissionVerdict::Ask);
    assert_eq!(
        verdict(docs.join("away/planted.md")),
        PermissionVerdict::Ask
    );
    assert_eq!(
        verdict(docs.join("new.md")),
        PermissionVerdict::AllowInsideVault
    );
}

/// Past Windows's `\\?\` `Path` takes only `\` between names; an agent's path with `/` there is
/// judged as the file it opens (`resolve_for_comparison`).
#[cfg(windows)]
#[test]
fn a_windows_path_with_slashes_past_its_verbatim_prefix_is_judged_as_the_file_it_opens() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let vault = base_temp.path().join("vault");
    std::fs::create_dir_all(&vault).unwrap();
    let session_root = crate::verbatim::canonicalize(&vault).unwrap();
    assert!(session_root.to_string_lossy().starts_with(r"\\?\"));
    let raw = |rest: &str| format!("{}\\{rest}", session_root.display());
    assert_eq!(
        permission_verdict(&session_root, Some(&raw("docs/.git/config"))),
        PermissionVerdict::AllowInsideVaultHidden
    );
    assert_eq!(
        permission_verdict(&session_root, Some(&raw("docs/../../outside/x.md"))),
        PermissionVerdict::Ask
    );
    assert_eq!(
        permission_verdict(&session_root, Some(&raw("docs/x.md"))),
        PermissionVerdict::AllowInsideVault
    );
}

#[cfg(unix)]
#[test]
fn a_link_inside_the_vault_that_lands_in_a_dot_folder_is_hidden() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-acp-hidden-link");
    let vault = base.join("vault");
    std::fs::create_dir_all(vault.join(".git/hooks")).unwrap();
    std::fs::create_dir_all(vault.join(".claude")).unwrap();
    std::fs::create_dir_all(vault.join("docs")).unwrap();
    std::fs::write(vault.join(".git/config"), "x").unwrap();
    std::os::unix::fs::symlink("../.git/config", vault.join("docs/gitconfig")).unwrap();
    std::os::unix::fs::symlink(".git", vault.join("vcs")).unwrap();
    std::os::unix::fs::symlink(".claude", vault.join("agent")).unwrap();
    let root = crate::verbatim::canonicalize(&vault).unwrap();

    for edited in [
        "docs/gitconfig",
        "vcs/hooks/pre-commit",
        "agent/settings.json",
    ] {
        assert_eq!(
            permission_verdict(&root, Some(root.join(edited).to_str().unwrap())),
            PermissionVerdict::AllowInsideVaultHidden,
            "{edited} resolves into a dot folder"
        );
    }
}

#[test]
fn a_plain_dot_path_is_hidden_and_an_ordinary_one_is_not() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-acp-hidden-plain");
    let vault = base.join("vault");
    std::fs::create_dir_all(&vault).unwrap();
    let root = crate::verbatim::canonicalize(&vault).unwrap();

    assert_eq!(
        permission_verdict(&root, Some(root.join(".env.local").to_str().unwrap())),
        PermissionVerdict::AllowInsideVaultHidden
    );
    assert_eq!(
        permission_verdict(&root, Some(root.join("notes/a.md").to_str().unwrap())),
        PermissionVerdict::AllowInsideVault
    );
}

#[test]
fn a_file_or_folder_inside_the_code_folder_passes_even_a_dot_one_never_git_or_a_secret() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-acp-code");
    let code = base.join("code");
    let outside = base.join("outside");
    std::fs::create_dir_all(code.join("src")).unwrap();
    std::fs::create_dir_all(code.join(".git")).unwrap();
    std::fs::create_dir_all(code.join(".github").join("workflows")).unwrap();
    std::fs::create_dir_all(code.join(".docker")).unwrap();
    std::fs::create_dir_all(&outside).unwrap();
    std::fs::write(code.join(".github").join("workflows").join("ci.yml"), "").unwrap();
    std::fs::write(code.join(".gitignore"), "").unwrap();
    std::fs::write(code.join(".docker").join("config.json"), "").unwrap();
    std::fs::write(code.join("src").join("main.rs"), "").unwrap();
    std::fs::write(code.join(".env"), "").unwrap();
    for login in [".envrc", ".dev.vars", ".mcp.json", ".my.cnf"] {
        std::fs::write(code.join(login), "").unwrap();
    }
    std::fs::write(code.join(".git").join("config"), "").unwrap();
    std::fs::write(outside.join("secret.txt"), "").unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(
        outside.join("secret.txt"),
        code.join("src").join("escape.txt"),
    )
    .unwrap();
    let root = crate::verbatim::canonicalize(&code).unwrap();
    let at = |path: std::path::PathBuf| inside_code_folder(&root, Some(path.to_str().unwrap()));

    assert!(
        at(code.join("src").join("main.rs")),
        "a source file reads without asking"
    );
    assert!(
        at(code.clone()),
        "the folder itself passes, so a search of the code runs"
    );
    assert!(at(code.join("src")), "a folder below it passes too");
    assert!(!at(code.join(".git")), "the Git folder itself asks");
    assert!(
        at(code.join(".github").join("workflows").join("ci.yml")),
        "a file in a dot folder of the project reads"
    );
    assert!(
        at(code.join(".gitignore")),
        "a dot file of the project reads"
    );
    assert!(
        !at(code.join(".docker").join("config.json")),
        "a credential folder asks"
    );
    assert!(
        !at(code.join("src").join("missing.rs")),
        "a file that does not exist asks"
    );
    assert!(!at(code.join(".env")), "an env file asks");
    for login in [".envrc", ".dev.vars", ".mcp.json", ".my.cnf"] {
        assert!(!at(code.join(login)), "{login} holds a login and asks");
    }
    assert!(
        !at(code.join(".git").join("config")),
        "a file in the Git folder asks"
    );
    assert!(
        !at(outside.join("secret.txt")),
        "a file outside the code folder asks"
    );
    #[cfg(unix)]
    assert!(
        !at(code.join("src").join("escape.txt")),
        "a link inside that points outside asks"
    );
    assert!(
        !at(code.join("src").join("..").join("..").join("outside")),
        "a climbing path asks"
    );
    assert!(
        !inside_code_folder(&root, Some("src/main.rs")),
        "a relative path asks"
    );
    assert!(!inside_code_folder(&root, None), "no path asks");
}

#[test]
fn a_code_folder_file_whose_name_marks_a_key_or_setting_still_asks() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-acp-code-secret");
    let code = base.join("code");
    for folder in ["src", "deploy", "repo.git", "tokens", "secrets"] {
        std::fs::create_dir_all(code.join(folder)).unwrap();
    }
    let root = crate::verbatim::canonicalize(&code).unwrap();
    let plant = |relative: &str| {
        let path = code.join(relative);
        std::fs::write(&path, "").unwrap();
        inside_code_folder(&root, Some(path.to_str().unwrap()))
    };

    for name in [
        "deploy/prod.env",
        "deploy/secrets.prod.yaml",
        "deploy/client_secret_1.json",
        "deploy/terraform.tfstate",
        "deploy/prod.tfvars",
        "deploy/serviceAccountKey.json",
        "deploy/id_rsa_deploy",
        "deploy/server.pem",
        "deploy/deploy_key",
        "deploy/github-token.txt",
        "deploy/credentials.json",
        "deploy/auth.json",
        "deploy/비밀번호.txt",
        "repo.git/config",
        "secrets/config.yaml",
    ] {
        assert!(!plant(name), "{name} asks");
    }
    for folder in ["repo.git", "secrets"] {
        let path = code.join(folder);
        assert!(
            !inside_code_folder(&root, Some(path.to_str().unwrap())),
            "the folder {folder} asks"
        );
    }
    assert!(
        plant("tokens/colors.css"),
        "a folder of design tokens is not a key"
    );
    assert!(
        plant("src/keyboard.ts"),
        "a word that only contains `key` reads"
    );

    #[cfg(unix)]
    {
        std::fs::write(code.join(".env"), "").unwrap();
        std::os::unix::fs::symlink(code.join(".env"), code.join("src").join("settings.txt"))
            .unwrap();
        let link = code.join("src").join("settings.txt");
        assert!(
            !inside_code_folder(&root, Some(link.to_str().unwrap())),
            "a link inside that lands on an env file asks"
        );
    }
}

#[test]
fn a_padded_or_invisible_character_path_asks_since_the_tool_reads_another_file() {
    let base_temp = tempfile::tempdir().expect("a temporary folder");
    let base = base_temp.path().join("atlas-acp-code-pad");
    let code = base.join("code").join("src");
    std::fs::create_dir_all(&code).unwrap();
    let decoy = code.join("main.rs ");
    std::fs::write(&decoy, "").unwrap();
    std::fs::write(code.join("main.rs\u{200b}"), "").unwrap();
    let root = crate::verbatim::canonicalize(base.join("code")).unwrap();

    assert!(
        !inside_code_folder(&root, Some(decoy.to_str().unwrap())),
        "a trailing space asks"
    );
    let invisible = format!("{}/main.rs\u{200b}", code.to_str().unwrap());
    assert!(
        !inside_code_folder(&root, Some(&invisible)),
        "a zero-width character asks"
    );
}

#[cfg(windows)]
#[test]
fn a_share_is_looked_at_only_on_a_computer_a_root_is_on() {
    use super::may_reach_another_computer;
    let roots = [Path::new(r"C:\map"), Path::new(r"\\?\UNC\Files\maps\shop")];
    for strange in [
        r"\\strange\share\note.md",
        r"\\?\UNC\strange\share\note.md",
        r"\\.\UNC\strange\share\note.md",
        r"\\.\UNC\files\maps\shop\note.md",
        r"\\?\GLOBALROOT\Device\Mup\strange\share\note.md",
        r"\\.\C:\map\note.md",
    ] {
        assert!(
            may_reach_another_computer(Path::new(strange), roots),
            "{strange}"
        );
    }
    assert!(!may_reach_another_computer(
        Path::new(r"\\?\C:\map\note.md"),
        roots
    ));
    assert!(!may_reach_another_computer(
        Path::new(r"\\files\maps\shop\note.md"),
        roots
    ));
    assert!(!may_reach_another_computer(
        Path::new(r"C:\elsewhere\note.md"),
        roots
    ));
}
