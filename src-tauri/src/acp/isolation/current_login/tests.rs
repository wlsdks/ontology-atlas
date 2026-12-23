use super::*;
use crate::acp::isolation::prepare_isolated_config;
use crate::test_folder::TestFolder;
use crate::test_program::write_stand_in;

/// A home, Atlas's data folder and a `claude` whose terminal is signed in, or not. Asked about a
/// folder, it answers from whether the folder holds a login file, and makes a file there as the real
/// one does.
struct Computer {
    base: TestFolder,
    home: PathBuf,
    app_data: PathBuf,
    cli: PathBuf,
}

impl Computer {
    fn new() -> Self {
        let base = TestFolder::new("current-login");
        let (home, app_data, cli) = (base.join("home"), base.join("app"), base.join("claude"));
        std::fs::create_dir_all(home.join(".claude")).expect("the home folder");
        write_stand_in(
            &cli,
            r#"mkdir -p "$CLAUDE_CONFIG_DIR" && : > "$CLAUDE_CONFIG_DIR/.asked"
if [ -e "$CLAUDE_CONFIG_DIR/.credentials.json" ]; then
echo '{"loggedIn":true}'; else echo '{"loggedIn":false}'; exit 1; fi"#,
        );
        Self {
            base,
            home,
            app_data,
            cli,
        }
    }

    fn terminal_file(&self) -> PathBuf {
        self.home.join(".claude").join(".credentials.json")
    }

    fn dir(&self) -> PathBuf {
        config_dir(&self.app_data)
    }

    fn prepare(&self) {
        prepare_isolated_config(
            "claude-acp",
            &self.app_data,
            Some(&self.home),
            Some(&self.cli),
            "/bin",
        )
        .expect("a conversation start prepares the folder");
    }

    fn login(&self, terminal_signed_in: Option<bool>) -> Option<CurrentLogin> {
        ClaudeFolder {
            cli: &self.cli,
            app_data_dir: &self.app_data,
            path_env: "/bin",
        }
        .current_login(Some(&self.home), || terminal_signed_in)
    }
}

#[test]
fn a_terminal_login_answers_before_and_after_a_start_copies_it() {
    let computer = Computer::new();
    std::fs::write(computer.terminal_file(), "{}").unwrap();
    assert_eq!(computer.login(Some(true)), Some(CurrentLogin::Terminal));
    assert!(
        !computer.app_data.exists(),
        "asking left something in Atlas's folder"
    );
    computer.prepare();
    assert_eq!(computer.login(None), Some(CurrentLogin::Terminal));
    std::fs::write(computer.dir().join(".atlas-signed-in-here"), b"").unwrap();
    assert_eq!(computer.login(None), Some(CurrentLogin::App));
}

/// A key in the person's own Claude settings signs in the terminal and no other folder: the terminal
/// says yes, a start finds nothing to copy, and its first message would be refused.
#[test]
fn a_terminal_login_that_reaches_no_other_folder_is_no_login_here() {
    let computer = Computer::new();
    assert_eq!(computer.login(Some(true)), Some(CurrentLogin::SignedOut));
    std::fs::write(computer.terminal_file(), "{}").unwrap();
    assert_eq!(computer.login(Some(false)), Some(CurrentLogin::SignedOut));
}

/// A Console profile in the home folder, or an organization's managed settings, signs in whatever
/// folder `claude` is asked about. Nothing is copied, and a conversation answers all the same.
#[test]
fn a_sign_in_of_the_whole_computer_needs_no_copy() {
    let computer = Computer::new();
    write_stand_in(
        &computer.cli,
        r#"mkdir -p "$CLAUDE_CONFIG_DIR" && : > "$CLAUDE_CONFIG_DIR/.asked"
echo '{"loggedIn":true}'"#,
    );
    assert_eq!(computer.login(Some(true)), Some(CurrentLogin::Computer));
    assert!(
        !computer.app_data.exists(),
        "asking left something in Atlas's folder"
    );
    computer.prepare();
    assert_eq!(computer.login(Some(true)), Some(CurrentLogin::Computer));
}

/// A start keeps the person's own sign-in even when it lapsed, so the terminal's must not answer
/// for it.
#[test]
fn a_lapsed_sign_in_made_here_is_not_hidden_by_the_terminals() {
    let computer = Computer::new();
    std::fs::write(computer.terminal_file(), "{}").unwrap();
    std::fs::create_dir_all(computer.dir()).unwrap();
    std::fs::write(computer.dir().join(".atlas-signed-in-here"), b"").unwrap();
    assert_eq!(computer.login(Some(true)), Some(CurrentLogin::SignedOut));

    write_stand_in(&computer.cli, "exit 7");
    assert_eq!(
        computer.login(Some(true)),
        None,
        "no answer read as an answer"
    );
}

/// A `claude` that is slow says nothing. Read as "signed out", that sends a signed-in person to the
/// browser; with no login here at all, "signed out" is still the truth.
#[test]
fn silence_about_a_login_that_is_here_is_not_signed_out() {
    #[cfg(target_os = "macos")]
    let _keychain = KeychainStandIn::install(&[]);
    let computer = Computer::new();
    write_stand_in(&computer.cli, "exit 7");
    assert_eq!(computer.login(None), Some(CurrentLogin::SignedOut));
    assert_eq!(
        computer.login(Some(true)),
        None,
        "the whole computer's sign-in"
    );
    std::fs::write(computer.terminal_file(), "{}").unwrap();
    assert_eq!(computer.login(None), None, "the terminal's");
}

/// While the browser sign-in is open a conversation start brings no other login into its folder, and
/// the terminal's does not answer for it.
#[test]
fn nothing_brings_the_terminals_login_over_a_sign_in_being_made() {
    use crate::acp::isolation::sign_in::{TEST_ATTEMPTS, stop_sign_in, tests};
    let _one = TEST_ATTEMPTS.lock().unwrap_or_else(PoisonError::into_inner);
    let computer = Computer::new();
    // On macOS the keychain below holds the terminal's login instead of its file.
    #[cfg(not(target_os = "macos"))]
    std::fs::write(computer.terminal_file(), "{}").unwrap();
    std::fs::create_dir_all(computer.dir()).unwrap();
    let browser = computer.base.join("browser");
    std::fs::create_dir_all(&browser).unwrap();
    let waiting = tests::fake_cli(&browser, "exec /bin/sleep 30");
    #[cfg(target_os = "macos")]
    let keychain = signed_in_keychain(&computer, true);

    let attempt = {
        let dir = computer.dir();
        std::thread::spawn(move || tests::sign_in_isolated(&waiting, &dir, "/bin"))
    };
    tests::wait_until_running();
    computer.prepare();
    let login = computer.login(Some(true));
    assert_eq!(stop_sign_in(), Ok(()));
    assert!(attempt.join().unwrap().is_err());

    assert_eq!(login, Some(CurrentLogin::SignedOut));
    assert!(std::fs::symlink_metadata(computer.dir().join(".credentials.json")).is_err());
    #[cfg(target_os = "macos")]
    assert!(
        !writes(&keychain),
        "the terminal's login was written over the one being made"
    );
    computer.prepare();
    #[cfg(target_os = "macos")]
    assert!(writes(&keychain), "the next start copies again");
}

#[cfg(target_os = "macos")]
use crate::acp::isolation::keychain::{ADD_ITEM, FIND_ITEM, test_support::KeychainStandIn};

#[cfg(target_os = "macos")]
const LOGIN: &str =
    r#"{"claudeAiOauth":{"accessToken":"a","refreshToken":"r","expiresAt":4102444800000}}"#;

#[cfg(target_os = "macos")]
const ATTRIBUTES: &str =
    "    \"acct\"<blob>=\"me\"\n    \"svce\"<blob>=\"Claude Code-credentials\"\n";

/// The terminal's login in its keychain item, and an app item that takes a write or refuses it.
#[cfg(target_os = "macos")]
fn signed_in_keychain(computer: &Computer, takes_a_write: bool) -> KeychainStandIn {
    let app_item = claude_credentials_service(&computer.dir());
    let write = [ADD_ITEM, "-U", "-s", &app_item, "-a", "me", "-w", LOGIN];
    let terminal = "Claude Code-credentials";
    let secret = [FIND_ITEM, "-s", terminal, "-w"];
    let attributes = [FIND_ITEM, "-s", terminal];
    let mut answers: Vec<(&[&str], &str)> = vec![(&secret, LOGIN), (&attributes, ATTRIBUTES)];
    if takes_a_write {
        answers.push((&write, ""));
    }
    KeychainStandIn::install(&answers)
}

#[cfg(target_os = "macos")]
fn writes(keychain: &KeychainStandIn) -> bool {
    keychain
        .calls()
        .iter()
        .any(|call| call.first().is_some_and(|verb| verb == ADD_ITEM))
}

/// A keychain that refused the copy leaves a folder that cannot answer: from then on the terminal's
/// sign-in stops counting, so the card offers a sign-in instead of a conversation that fails.
#[cfg(target_os = "macos")]
#[test]
fn a_login_that_could_not_be_copied_stops_counting_until_one_is() {
    let computer = Computer::new();
    {
        let keychain = signed_in_keychain(&computer, false);
        assert_eq!(computer.login(Some(true)), Some(CurrentLogin::Terminal));
        assert!(!writes(&keychain), "asking wrote a keychain item");
        computer.prepare();
        assert!(writes(&keychain));
        assert_eq!(computer.login(Some(true)), Some(CurrentLogin::SignedOut));
    }
    let _keychain = signed_in_keychain(&computer, true);
    computer.prepare();
    assert_eq!(computer.login(Some(true)), Some(CurrentLogin::Terminal));
}

/// A busy Mac may refuse one write. A minute later the terminal's sign-in counts again: only a start
/// repeats the copy, and none is offered to a person who counts as signed out.
#[cfg(target_os = "macos")]
#[test]
fn a_keychain_that_refused_once_is_not_held_against_the_person() {
    let now = Instant::now();
    let refused = CopyOutcome::KeychainRefused(now);
    assert!(refused.failed(now + Duration::from_secs(59)));
    assert!(!refused.failed(now + Duration::from_mins(1)));
    assert!(CopyOutcome::NotLinked.failed(now + Duration::from_hours(1)));
}

/// A terminal manager's profile holds the login while the plain terminal is signed out: a start
/// copies it, so the person needs no press. A lapsed one that nothing renews does not count.
#[cfg(target_os = "macos")]
#[test]
fn a_terminal_profiles_login_counts_as_the_terminals() {
    let computer = Computer::new();
    let profile = crate::terminal_profiles::TERMINAL_PROFILE_ROOT
        .iter()
        .fold(computer.home.clone(), |path, part| path.join(part))
        .join("work")
        .join("home");
    std::fs::create_dir_all(&profile).unwrap();
    let service = claude_credentials_service(&profile);
    for (secret, expected) in [
        (LOGIN, CurrentLogin::Terminal),
        (
            r#"{"claudeAiOauth":{"accessToken":"a","refreshToken":"","expiresAt":1}}"#,
            CurrentLogin::SignedOut,
        ),
    ] {
        let keychain = KeychainStandIn::install(&[(&[FIND_ITEM, "-s", &service, "-w"], secret)]);
        assert_eq!(computer.login(Some(false)), Some(expected));
        assert!(!writes(&keychain));
    }
    assert!(!computer.app_data.exists());
}
