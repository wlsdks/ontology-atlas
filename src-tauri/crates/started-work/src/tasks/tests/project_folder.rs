use super::*;

impl Desk {
    /// With only the folders whose name does not say otherwise granted.
    fn granting_some() -> Self {
        let mut desk = Self::new();
        desk.work.settings.is_granted = |folder| !folder.ends_with("not-granted");
        desk
    }

    fn folder_of_shell(&self, terminal: &str, file: &str) -> String {
        let file = self.at("home/said").join(file);
        let line = format!("pwd -P > '{}'\r", file.display());
        self.work.host.write(terminal, &line).unwrap();
        let read = || fs::read_to_string(&file).unwrap_or_default();
        until(|| read().ends_with('\n'), read);
        read().trim_end().to_string()
    }
}

#[test]
fn a_shell_opens_in_the_project_s_own_folder_and_is_found_again() {
    let desk = Desk::new();
    fs::create_dir(desk.at("shop/docs")).unwrap();
    fs::write(
        desk.at("shop/package.json"),
        r#"{"scripts":{"dev":"vite"}}"#,
    )
    .unwrap();
    let project = desk.work.project_folder(&desk.at("shop")).unwrap();
    assert_eq!(project.folder, desk.at("shop"));
    assert_eq!(project.branch.as_deref(), Some("main"));
    assert_eq!(project.commands[0].line, "npm run dev");
    assert!(project.terminals.is_empty(), "looking opens none");

    let terminal = desk.work.open_terminal(project.id, SIZE).unwrap();
    let shop = desk.at("shop").display().to_string();
    assert_eq!(desk.folder_of_shell(&terminal, "own-folder"), shop);
    let again = desk.work.project_folder(&desk.at("shop")).unwrap();
    assert_eq!(
        (again.id, again.terminals),
        (project.id, vec![terminal.clone()])
    );
    assert!(desk.work.list().unwrap().is_empty(), "it is no task");
    desk.work.host.end(&terminal).unwrap();
    let again = desk.work.project_folder(&desk.at("shop")).unwrap();
    assert!(again.terminals.is_empty());
}

#[test]
fn no_shell_opens_in_a_folder_that_was_not_granted_or_is_another_one_now() {
    let desk = Desk::granting_some();
    fs::create_dir(desk.at("not-granted")).unwrap();
    let refused = desk.work.project_folder(&desk.at("not-granted"));
    assert_eq!(refused, Err(Refusal::NotGranted));
    std::os::unix::fs::symlink(desk.at("not-granted"), desk.at("link")).unwrap();
    let refused = desk.work.project_folder(&desk.at("link"));
    assert_eq!(
        refused,
        Err(Refusal::NotGranted),
        "where the link leads counts"
    );
    assert_eq!(
        desk.work.open_terminal(Uuid::new_v4(), SIZE),
        Err(Refusal::Unknown)
    );

    fs::create_dir(desk.at("plain")).unwrap();
    fs::create_dir(desk.at("other")).unwrap();
    let project = desk.work.project_folder(&desk.at("plain")).unwrap();
    assert_eq!(project.branch, None);
    fs::remove_dir(desk.at("plain")).unwrap();
    let open = || desk.work.open_terminal(project.id, SIZE);
    assert_eq!(open(), Err(Refusal::FolderGone));
    std::os::unix::fs::symlink(desk.at("other"), desk.at("plain")).unwrap();
    assert_eq!(open(), Err(Refusal::FolderReplaced));
    assert_eq!(desk.work.host.list().unwrap().len(), 0);
}

/// `docs` lies in the repository, whose top only the one who opened it gave away.
#[test]
fn a_folder_inside_a_repository_leads_to_its_top_only_where_that_was_granted_too() {
    let mut desk = Desk::new();
    fs::create_dir(desk.at("shop/docs")).unwrap();
    let docs = desk.at("shop/docs");
    assert_eq!(
        desk.work.project_folder(&docs).unwrap().folder,
        desk.at("shop")
    );
    desk.work.settings.is_granted = |folder| folder.ends_with("docs");
    assert_eq!(desk.work.project_folder(&docs).unwrap().folder, docs);
}
