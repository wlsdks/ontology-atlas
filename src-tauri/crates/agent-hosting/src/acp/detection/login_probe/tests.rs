use super::*;

// An app started from a terminal keeps that folder, which may be deleted since; both CLIs
// then exit 1 at start and a signed-in tool read as signed out.
#[test]
fn the_login_probe_never_starts_in_the_apps_own_folder() {
    let command = login_probe_command(
        "codex-acp",
        Path::new("/bin/true"),
        &["login".to_owned(), "status".to_owned()],
        "/usr/bin",
    );
    assert_eq!(
        command.get_current_dir(),
        Some(std::env::temp_dir().as_path())
    );
}
