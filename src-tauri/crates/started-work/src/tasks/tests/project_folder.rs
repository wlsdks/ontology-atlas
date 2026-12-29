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
    assert_eq!((again.id, &again.terminals[0].id), (project.id, &terminal));
    let there = desk.work.project_terminals();
    assert_eq!(there[0].terminal, terminal);
    let shell = there[0].programs[0];
    let told = format!("echo $$ > '{}'\r", desk.at("home/said/pid").display());
    desk.work.host.write(&terminal, &told).unwrap();
    let pid = || fs::read_to_string(desk.at("home/said/pid")).unwrap_or_default();
    until(|| pid().ends_with('\n'), pid);
    assert_eq!(pid().trim(), shell.to_string());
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

/// What a task's `+` offers is of its own worktree, which may hold other scripts than the project's folder.
#[test]
fn what_a_press_starts_is_read_in_the_folder_the_terminal_opens_in() {
    let desk = Desk::new();
    let package = |script: &str| format!(r#"{{"scripts":{{"{script}":"x"}}}}"#);
    fs::write(desk.at("shop/package.json"), package("dev")).unwrap();
    let project = desk.work.project_folder(&desk.at("shop")).unwrap();
    let task = desk.started("fix login");
    fs::write(task.folder.join("package.json"), package("test")).unwrap();
    let place = |id| desk.work.terminal_place(id).unwrap();
    let there = place(task.id);
    assert_eq!(there.commands[0].line, "npm test");
    assert_eq!(there.branch, Some(task.branch));
    assert_eq!(place(project.id).commands[0].line, "npm run dev");
    assert_eq!(
        desk.work.terminal_place(Uuid::new_v4()),
        Err(Refusal::Unknown)
    );
}
