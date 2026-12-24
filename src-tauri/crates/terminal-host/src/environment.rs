use std::ffi::OsString;
use std::path::Path;

use crate::account::Account;

/// What a program started from the Dock has for a `PATH`; the shell's own files add the rest.
const SYSTEM_PATH: &str = "/usr/bin:/bin:/usr/sbin:/sbin";

/// Read by programs to know which terminal they run in.
const TERMINAL_NAME: &str = "Ontology_Atlas";

/// The only variables taken from Atlas's own environment: what macOS sets for each login of this
/// account, and the person's language. Everything else Atlas was started with stays out.
const OF_THE_LOGIN: [&str; 6] = [
    "TMPDIR",
    "SSH_AUTH_SOCK",
    "__CF_USER_TEXT_ENCODING",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
];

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
        ("PATH", SYSTEM_PATH.into()),
        ("PWD", folder.into()),
        ("TERM", "xterm-256color".into()),
        ("COLORTERM", "truecolor".into()),
        ("TERM_PROGRAM", TERMINAL_NAME.into()),
    ];
    let of_the_login =
        OF_THE_LOGIN.map(|name| (name, held(name).filter(|value| !value.is_empty())));
    variables.extend(
        of_the_login
            .into_iter()
            .filter_map(|(name, value)| Some((name, value?))),
    );
    // A program started from the Dock has no language, and a shell without one breaks Korean.
    if !variables.iter().any(|(name, _)| *name == "LANG") {
        variables.push(("LANG", "en_US.UTF-8".into()));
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
        assert_eq!(language(&[]), "en_US.UTF-8");
        assert_eq!(language(&[("LANG", "")]), "en_US.UTF-8");
    }

    #[test]
    fn the_account_speaks_for_the_person_and_nothing_unlisted_passes() {
        let variables = with(&[
            ("SHELL", "/planted"),
            ("HOME", "/planted"),
            ("PATH", "/planted"),
            ("CLAUDE_CONFIG_DIR", "/planted"),
            ("ANTHROPIC_API_KEY", "planted"),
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
}
