use super::*;
use crate::test_folder::TestFolder;
use crate::test_program::write_stand_in;

/// A home whose terminal is signed in, Atlas's data folder and a `claude`. Asked about a folder, it
/// answers from whether the folder holds a login file, and makes a file there as the real one does.
struct Computer {
    base: TestFolder,
    app_data: PathBuf,
    cli: PathBuf,
}

impl Computer {
    fn new() -> Self {
        let base = TestFolder::new("current-login");
        let (app_data, cli) = (base.join("app"), base.join("claude"));
        write_stand_in(
            &cli,
            r#"mkdir -p "$CLAUDE_CONFIG_DIR" && : > "$CLAUDE_CONFIG_DIR/.asked"
[ -e "$CLAUDE_CONFIG_DIR/.credentials.json" ]"#,
        );
        Self {
            base,
            app_data,
            cli,
        }
    }

    fn folder(&self) -> ClaudeFolder<'_> {
        ClaudeFolder {
            cli: &self.cli,
            app_data_dir: &self.app_data,
            path_env: "/bin",
        }
    }

    fn login(&self) -> Option<CurrentLogin> {
        self.folder().current_login()
    }

    fn sign_in_here(&self) {
        std::fs::create_dir_all(self.folder().dir()).expect("the sign-in");
        for file in [".credentials.json", ".atlas-signed-in-here"] {
            std::fs::write(self.folder().dir().join(file), "{}").expect("the sign-in");
        }
    }
}

#[test]
fn a_folder_with_no_sign_in_is_signed_out_and_stays_untouched() {
    let computer = Computer::new();
    assert_eq!(computer.login(), Some(CurrentLogin::SignedOut));
    assert!(
        !computer.app_data.exists(),
        "asking left something in Atlas's folder"
    );
    computer.sign_in_here();
    assert_eq!(computer.login(), Some(CurrentLogin::App));
}

/// The page names whom the chats are signed in as. What `claude` prints is read through a shell, its
/// exit code still tells whether someone is, and the computer's own sign-in is named nowhere.
#[test]
fn the_address_is_the_one_of_atlass_own_folder() {
    let computer = Computer::new();
    let as_sam = r#"echo '{"loggedIn": true, "email": "sam@work.example", "configDirectory": "'"$CLAUDE_CONFIG_DIR"'"}'"#;
    write_stand_in(&computer.cli, as_sam);
    let computers = Some((CurrentLogin::Computer, None));
    assert_eq!(computer.folder().current_login_and_address(), computers);
    computer.sign_in_here();
    let sams = Some((CurrentLogin::Computer, Some("sam@work.example".to_owned())));
    assert_eq!(computer.folder().current_login_and_address(), sams);
    // A script by the name of `claude` that names a folder of its own answers about that one.
    write_stand_in(
        &computer.cli,
        &format!("CLAUDE_CONFIG_DIR=/private; {as_sam}"),
    );
    assert_eq!(computer.folder().current_login_and_address(), computers);
    write_stand_in(&computer.cli, &format!("{as_sam}; exit 1"));
    let nobody = Some((CurrentLogin::SignedOut, None));
    assert_eq!(computer.folder().current_login_and_address(), nobody);
    write_stand_in(&computer.cli, &format!("{as_sam}; exit 7"));
    assert_eq!(computer.folder().current_login_and_address(), None);
}

/// A conversation starts on a sign-in of the folder or of the whole computer. With neither it does
/// not, a planned run's first one included, and it starts once the person signed in. A `claude` that
/// says nothing holds no one back.
#[test]
fn a_conversation_waits_for_a_sign_in_and_starts_after_it() {
    let computer = Computer::new();
    let refused = Err("sign-in-needed".to_owned());
    assert_eq!(computer.folder().may_start(), refused);
    assert_eq!(computer.folder().may_start(), refused);
    write_stand_in(&computer.cli, "exit 7");
    assert_eq!(
        computer.folder().may_start(),
        Ok(()),
        "silence held it back"
    );
    write_stand_in(&computer.cli, "exit 0");
    assert_eq!(computer.folder().may_start(), Ok(()), "the whole computer");
    write_stand_in(&computer.cli, "exit 1");
    computer.sign_in_here();
    assert_eq!(computer.folder().may_start(), Ok(()), "signed in here");
}

/// An earlier version linked the terminal's file. That is no sign-in of this folder, and `claude` is
/// not asked about it, since it could renew the terminal's through the link.
#[test]
fn a_link_to_the_terminals_file_is_not_a_sign_in_here() {
    let computer = Computer::new();
    let terminal = computer.base.join("terminal.json");
    std::fs::write(&terminal, "{}").unwrap();
    let dir = computer.folder().dir();
    std::fs::create_dir_all(&dir).unwrap();
    std::os::unix::fs::symlink(&terminal, dir.join(".credentials.json")).unwrap();
    assert_eq!(computer.login(), Some(CurrentLogin::SignedOut));
    assert!(!dir.join(".asked").exists());
}

/// A Console profile in the home folder, or an organization's managed settings, signs in whatever
/// folder `claude` is asked about, so a conversation answers with no sign-in here.
#[test]
fn a_sign_in_of_the_whole_computer_needs_none_here() {
    let computer = Computer::new();
    write_stand_in(&computer.cli, "exit 0");
    assert_eq!(computer.login(), Some(CurrentLogin::Computer));
    assert!(!computer.app_data.exists());
}

/// A sign-in that nobody made through Atlas (an older version's copy) is not used, though `claude`
/// would answer with it.
#[test]
fn a_sign_in_without_the_mark_starts_nothing() {
    let computer = Computer::new();
    computer.sign_in_here();
    let dir = computer.folder().dir();
    std::fs::remove_file(dir.join(".atlas-signed-in-here")).unwrap();
    assert_eq!(computer.login(), Some(CurrentLogin::SignedOut));
    assert_eq!(
        computer.folder().may_start(),
        Err("sign-in-needed".to_owned())
    );
    assert!(!dir.join(".asked").exists(), "claude was asked about it");
}

/// Where the sign-in is a file, the press deletes one that nobody made in Atlas before `claude` could
/// sign it out. One made here stays until `claude` replaces it. One behind a linked folder, or that
/// cannot be deleted, stays, and no sign-in begins over it.
#[test]
fn a_press_deletes_an_unmarked_file_of_atlas_alone() {
    use std::os::unix::fs::{PermissionsExt, symlink};
    let press = |computer: &Computer| {
        super::super::prepare_for_sign_in("claude-acp", &computer.app_data).map(drop)
    };
    let unmarked = || {
        let computer = Computer::new();
        computer.sign_in_here();
        let dir = computer.folder().dir();
        std::fs::remove_file(dir.join(".atlas-signed-in-here")).unwrap();
        let settings = super::super::isolated_claude_settings();
        std::fs::write(dir.join("settings.json"), settings).unwrap();
        std::fs::write(dir.join(".atlas-copies-no-sign-in"), "{}").unwrap();
        (computer, dir)
    };

    let (computer, dir) = unmarked();
    press(&computer).expect("the sign-in may begin");
    assert!(!dir.join(".credentials.json").exists());

    let computer = Computer::new();
    computer.sign_in_here();
    press(&computer).expect("the sign-in may begin");
    assert!(computer.folder().dir().join(".credentials.json").exists());

    let (computer, dir) = unmarked();
    let elsewhere = computer.base.join("elsewhere");
    std::fs::rename(&dir, &elsewhere).unwrap();
    symlink(&elsewhere, &dir).unwrap();
    assert!(press(&computer).unwrap_err().starts_with("sign-in-kept:"));
    assert!(elsewhere.join(".credentials.json").exists());

    let (computer, dir) = unmarked();
    let allow = |mode| {
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(mode)).unwrap();
    };
    allow(0o500);
    let answer = press(&computer);
    allow(0o700);
    assert!(answer.unwrap_err().starts_with("sign-in-kept:"));
    assert!(dir.join(".credentials.json").exists());
}

/// An Anthropic Console sign-in lies outside Atlas's folder. It is named also where Atlas signed
/// in too, since signing Atlas's out leaves the chats signed in; and after that press
/// the answer is still "signed in", so nothing may say "signed out" from the deletion alone.
#[test]
fn signing_out_does_not_hide_that_the_computer_is_signed_in() {
    let computer = Computer::new();
    let profile = computer.base.join("anthropic-default-profile");
    std::fs::write(&profile, "made up").unwrap();
    write_stand_in(
        &computer.cli,
        &format!(
            "[ -e '{}' ] || [ -e \"$CLAUDE_CONFIG_DIR/.credentials.json\" ]",
            profile.display()
        ),
    );
    computer.sign_in_here();
    assert_eq!(computer.login(), Some(CurrentLogin::Computer));
    let sign_out = || {
        let time = std::time::Duration::from_secs(3);
        super::super::clear_app_folder("claude-acp", &computer.app_data, time).unwrap();
    };
    sign_out();
    assert!(!computer.folder().dir().join(".credentials.json").exists());
    assert_eq!(computer.login(), Some(CurrentLogin::Computer));
    assert_eq!(computer.folder().may_start(), Ok(()));

    std::fs::remove_file(&profile).unwrap();
    computer.sign_in_here();
    assert_eq!(computer.login(), Some(CurrentLogin::App));
    sign_out();
    assert_eq!(computer.login(), Some(CurrentLogin::SignedOut));
}

/// A sign-in made here that lapsed is the person's to renew: nothing else answers for it, and silence
/// about it is not "signed out", which would send a signed-in person to the browser.
#[test]
fn a_lapsed_sign_in_is_signed_out_and_a_silent_claude_says_nothing() {
    let computer = Computer::new();
    let dir = computer.folder().dir();
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join(".atlas-signed-in-here"), b"").unwrap();
    assert_eq!(computer.login(), Some(CurrentLogin::SignedOut));
    write_stand_in(&computer.cli, "exit 7");
    assert_eq!(computer.login(), None, "no answer read as an answer");
}

/// Each inherited variable the session drops stands in for an API key, which answers "logged in" for
/// any folder.
#[test]
fn the_question_ignores_an_inherited_environment() {
    let computer = Computer::new();
    let dropped = crate::acp::launch::runtime_environment::inherited_names_dropped_for(
        "claude-acp",
        &["CLAUDE_CONFIG_DIR"],
    );
    let any_passed_on = crate::acp::launch::runtime_environment::any_passed_on_in_shell(&dropped);
    write_stand_in(&computer.cli, &any_passed_on);
    computer.sign_in_here();
    assert_eq!(computer.folder().signed_in(), Some(false));
}
