use std::ffi::OsString;
use std::path::Path;

use crate::account::Account;

/// What a program started from the desktop has for a `PATH`; the shell's own files add the rest.
const SYSTEM_PATH: &str = if cfg!(target_os = "macos") {
    "/usr/bin:/bin:/usr/sbin:/sbin"
} else {
    "/usr/local/bin:/usr/bin:/bin:/usr/local/sbin:/usr/sbin:/sbin"
};

/// Where an agent's own installer may put it. Not every shell's files name this folder, and the
/// installer only advises to add it.
const OF_THE_INSTALLER: &str = ".local/bin";

/// Read by programs to know which terminal they run in.
const TERMINAL_NAME: &str = "Ontology_Atlas";

/// For an account that has none. Each system has its own without an install.
const LANGUAGE: &str = if cfg!(target_os = "macos") {
    "en_US.UTF-8"
} else {
    "C.UTF-8"
};

/// The only variables taken from Atlas's own environment: what the system sets for each login of this
/// account, and the person's language. Everything else Atlas was started with stays out.
#[cfg(target_os = "macos")]
const OF_THE_LOGIN: &[&str] = &[
    "TMPDIR",
    "SSH_AUTH_SOCK",
    "__CF_USER_TEXT_ENCODING",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
];

/// As on macOS, and where the person's screen and session are: a program opens the browser to sign in,
/// reads a picture from the clipboard and asks the keyring through them.
#[cfg(not(target_os = "macos"))]
const OF_THE_LOGIN: &[&str] = &[
    "TMPDIR",
    "SSH_AUTH_SOCK",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "DISPLAY",
    "XAUTHORITY",
    "WAYLAND_DISPLAY",
    "XDG_RUNTIME_DIR",
    "XDG_SESSION_TYPE",
    "XDG_CURRENT_DESKTOP",
    "KDE_SESSION_VERSION",
    "DBUS_SESSION_BUS_ADDRESS",
];

/// The installer's folder stands last, so it only answers for what no other folder has.
fn search_path(home: &Path) -> OsString {
    let folders = std::env::split_paths(SYSTEM_PATH).chain([home.join(OF_THE_INSTALLER)]);
    std::env::join_paths(folders).unwrap_or_else(|_| SYSTEM_PATH.into())
}

/// The whole environment a terminal's shell starts with. `held` answers what Atlas itself has.
pub(crate) fn environment(
    account: &Account,
    folder: &Path,
    held: impl Fn(&str) -> Option<OsString>,
) -> Vec<(&'static str, OsString)> {
    let mut variables: Vec<(&'static str, OsString)> = vec![
        ("HOME", account.home.clone().into()),
        ("USER", account.name.clone()),
        ("LOGNAME", account.name.clone()),
        ("SHELL", account.shell.clone().into()),
        ("PATH", search_path(&account.home)),
        ("PWD", folder.into()),
        ("TERM", "xterm-256color".into()),
        ("COLORTERM", "truecolor".into()),
        ("TERM_PROGRAM", TERMINAL_NAME.into()),
    ];
    variables.extend(OF_THE_LOGIN.iter().filter_map(|name| {
        let value = held(name).filter(|value| !value.is_empty())?;
        Some((*name, value))
    }));
    // A program started from the Dock has no language, and a shell without one breaks Korean.
    if !variables.iter().any(|(name, _)| *name == "LANG") {
        variables.push(("LANG", LANGUAGE.into()));
    }
    variables
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with(held: &[(&str, &str)]) -> Vec<(&'static str, OsString)> {
        let account = Account {
            name: "sam".into(),
            home: "/Users/sam".into(),
            shell: "/opt/fish".into(),
        };
        environment(&account, Path::new("/work"), |asked| {
            let found = held.iter().find(|(name, _)| *name == asked);
            found.map(|(_, value)| (*value).into())
        })
    }

    #[test]
    fn a_language_is_kept_and_a_missing_one_is_utf_8() {
        let language = |held| {
            let variables = with(held);
            let languages: Vec<_> = variables
                .into_iter()
                .filter(|one| one.0 == "LANG")
                .collect();
            assert_eq!(languages.len(), 1);
            languages[0].1.clone()
        };
        assert_eq!(language(&[("LANG", "ko_KR.UTF-8")]), "ko_KR.UTF-8");
        assert_eq!(language(&[]), LANGUAGE);
        assert_eq!(language(&[("LANG", "")]), LANGUAGE);
    }

    #[test]
    fn the_account_speaks_for_the_person_and_nothing_unlisted_passes() {
        let variables = with(&[
            ("SHELL", "/planted"),
            ("HOME", "/planted"),
            ("PATH", "/planted"),
            ("CLAUDE_CONFIG_DIR", "/planted"),
            ("ANTHROPIC_API_KEY", "planted"),
            ("LD_LIBRARY_PATH", "/planted"),
            ("SSH_AUTH_SOCK", "/agent"),
        ]);
        assert!(
            !variables
                .iter()
                .any(|(_, value)| value == "planted" || value == "/planted")
        );
        assert!(variables.contains(&("SHELL", "/opt/fish".into())));
        assert!(variables.contains(&("SSH_AUTH_SOCK", "/agent".into())));
    }

    #[test]
    fn a_program_the_installer_put_in_the_home_folder_is_found_last() {
        let path_of = |home: &str| {
            let account = Account {
                name: "sam".into(),
                home: home.into(),
                shell: "/opt/fish".into(),
            };
            let variables = environment(&account, Path::new("/work"), |_| None);
            let path = variables.into_iter().find(|(name, _)| *name == "PATH");
            path.unwrap().1
        };
        let after_the_systems = format!("{SYSTEM_PATH}:/Users/sam/.local/bin");
        assert_eq!(path_of("/Users/sam"), *after_the_systems);
        assert_eq!(path_of("/Volumes/a:b"), SYSTEM_PATH);
    }
}
