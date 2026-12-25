//! A token known by its shape stays hidden whatever stands around it.

use proptest::prelude::*;
use secret_text::{mask_secrets, patch_without_secrets, without_secrets};

/// What a command, a settings file or a program puts beside a token. None but an option and an
/// escaped character ends in a letter: a token glued to another word is a part of that word.
const PIECES: [&str; 51] = [
    "https://",
    ":x-oauth-basic@host/",
    ":@host/",
    "@host/a.git ",
    "me:",
    "://",
    ":",
    "@",
    "/",
    "=",
    "==",
    " ",
    "\t",
    ",",
    ";",
    "&&",
    "|",
    "'",
    "\"",
    "\\\"",
    "\\",
    "$(",
    ")",
    "(",
    "`",
    "{",
    "}",
    "<",
    ">",
    "$",
    "#",
    "curl ",
    "curl -u ",
    "curl -u",
    "curl -sSu",
    "-H ",
    "--token ",
    "--password=",
    "API_KEY=",
    "password: ",
    "Authorization: Bearer ",
    "max_tokens: ",
    "let ",
    "me%3A",
    "?next=%2Fa%3Ftoken%3D",
    "%20",
    "\\n",
    "\\t",
    "é",
    "한",
    "🙂",
];

fn pieces() -> impl Strategy<Value = String> {
    prop::collection::vec(prop::sample::select(&PIECES[..]), 0..6).prop_map(|some| some.concat())
}

fn prefix() -> impl Strategy<Value = &'static str> {
    prop::sample::select(vec!["ghp_", "sk-", "glpat-", "AKIA"])
}

fn shows_a_part(shown: &str, own: &str) -> bool {
    const TELLING: usize = 12;
    own.as_bytes()
        .windows(TELLING)
        .any(|part| shown.as_bytes().windows(TELLING).any(|seen| seen == part))
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 4000, failure_persistence: None, ..ProptestConfig::default() })]

    #[test]
    fn a_token_at_the_start_of_a_word_is_never_shown(
        before in pieces(), prefix in prefix(), own in "[a-zA-Z0-9]{36}", after in pieces()
    ) {
        let text = format!("{before}{prefix}{own}{after}");
        let line = without_secrets(&text).unwrap_or_else(|| text.clone());
        let patch = patch_without_secrets(&format!("@@ -1 +1 @@\n+{text}\n"));
        for shown in [mask_secrets(&text), line, patch] {
            prop_assert!(!shows_a_part(&shown, &own), "{text:?} is shown as {shown:?}");
        }
    }
}
