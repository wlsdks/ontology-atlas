//! Who is signed in to Claude Code, asked by `claude auth status`.

use agent_talk::program::{
    AskedIn, AsksWho, OF_THE_SHELL, ON_THE_ACCOUNT, OnAccount, SignIn, SignInSaid, Tells,
    on_the_path,
};
use serde::Deserialize;

use super::address::{address_in, first_object};
use super::composed_folder::is_the_same;
use super::shell_word::whose;
use super::{ACCOUNT_FOLDER, COMMAND};

/// Claude Code's own list of changes: before 2.1.317 `auth status` could end in the middle of a
/// renewal and lose the sign-in.
const ASKED_SINCE: &str = "2001317";

pub(super) fn asks_who(on: OnAccount, tell: Tells<'_>) -> AsksWho {
    // The one on an account is the program a task on it starts.
    let (call, finds, of_the_shell) = match on {
        OnAccount::OfTheList => (
            format!(r#"'/usr/bin/env' {ACCOUNT_FOLDER}="${ON_THE_ACCOUNT}" '{COMMAND}'"#),
            on_the_path(COMMAND),
            ":".to_owned(),
        ),
        OnAccount::TheTerminals => (
            COMMAND.to_owned(),
            format!("command -v {COMMAND}"),
            format!(
                "atlas_whose={}; {}",
                whose(),
                tell("whose", "${atlas_whose}")
            ),
        ),
    };
    let asks = format!(
        "{}; atlas_told=$({call} auth status </dev/null); atlas_left=$?; {}; {}; {}",
        tell("folder", "${CLAUDE_CONFIG_DIR:-$HOME/.claude}"),
        tell("key", "${ANTHROPIC_AUTH_TOKEN:+ANTHROPIC_AUTH_TOKEN}"),
        tell("key", "${CLAUDE_CODE_OAUTH_TOKEN:+CLAUDE_CODE_OAUTH_TOKEN}"),
        tell("told", "$atlas_left:${atlas_told}"),
    );
    AsksWho {
        finds,
        asks: format!(
            r#"{of_the_shell}; IFS=. read -r atlas_a atlas_b atlas_c <<< "${{atlas_version%%[!0-9.]*}}"; [ $((${{atlas_a:-0}} * 1000000 + ${{atlas_b:-0}} * 1000 + ${{atlas_c:-0}})) -ge {ASKED_SINCE} ] && [ "${{atlas_whose-}}" != {OF_THE_SHELL} ] && {{ {asks}; }}"#
        ),
    }
}

/// What Atlas reads of `claude auth status`. The rest, the organisation among it, is dropped here.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ClaudeStatus {
    logged_in: bool,
    auth_method: Option<String>,
    api_provider: Option<String>,
    api_key_source: Option<String>,
    config_directory: Option<String>,
}

pub(super) fn who_it_named(said: &SignInSaid<'_>) -> SignIn {
    match said.status {
        "0" | "1" => signed_in(said.told, said.key, said.asked_in).unwrap_or(SignIn::Unclear),
        _ => SignIn::Unclear,
    }
}

fn signed_in(told: &str, key: Option<&str>, asked_in: Option<AskedIn<'_>>) -> Option<SignIn> {
    let status: ClaudeStatus = first_object(told)?;
    let address = address_in(told);
    // What opens as `claude` may start something else that names a folder.
    match (&status.config_directory, asked_in) {
        (Some(folder), Some(asked)) if !is_the_same(folder, asked.folder.as_ref()) => {
            return Some(SignIn::ShellDecides { address });
        }
        // Claude Code names it since 2.1.268.
        (None, Some(asked)) if asked.on == OnAccount::OfTheList => return None,
        _ => {}
    }
    if !status.logged_in {
        return Some(SignIn::SignedOut);
    }
    let named = |name: Option<&str>| SignIn::Key {
        name: name.map(Into::into),
    };
    let source = status.api_key_source.as_deref();
    Some(match (status.auth_method.as_deref(), source) {
        (Some("third_party"), _) => named(match status.api_provider.as_deref() {
            Some("bedrock") => Some("CLAUDE_CODE_USE_BEDROCK"),
            Some("vertex") => Some("CLAUDE_CODE_USE_VERTEX"),
            Some("foundry") => Some("CLAUDE_CODE_USE_FOUNDRY"),
            _ => None,
        }),
        (Some("oauth_token"), _) => named(key),
        (_, Some(source @ ("ANTHROPIC_API_KEY" | "apiKeyHelper"))) => named(Some(source)),
        // A key the Console sign-in made is a sign-in too, and has another source.
        _ => SignIn::SignedIn { address },
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{ClaudeCode, Codex};
    use agent_talk::program::AgentProgram;

    fn sign_in(
        program: &dyn AgentProgram,
        status: &str,
        told: &str,
        key: Option<&str>,
        asked_in: Option<AskedIn<'_>>,
    ) -> SignIn {
        program.who_it_named(&SignInSaid {
            status,
            told,
            key,
            asked_in,
        })
    }

    fn claude(told: &str, key: Option<&str>) -> SignIn {
        sign_in(&ClaudeCode, "0", told, key, None)
    }

    fn key(name: &str) -> SignIn {
        SignIn::Key {
            name: Some(name.into()),
        }
    }

    /// The texts are what Claude Code 2.1.358 printed in a throwaway home, shortened.
    #[test]
    fn claude_code_s_answer_is_an_address_a_key_or_nobody() {
        let signed_in = r#"{"loggedIn": true, "authMethod": "claude.ai", "apiProvider": "firstParty",
            "email": "sam@work.example", "orgName": "Work", "subscriptionType": "max"}"#;
        let at_work = SignIn::SignedIn {
            address: Some("sam@work.example".into()),
        };
        assert_eq!(claude(signed_in, None), at_work);
        assert_eq!(claude(&format!("hello\n{signed_in}\nbye"), None), at_work);

        let nobody = r#"{"loggedIn": false, "authMethod": "none", "apiProvider": "firstParty"}"#;
        assert_eq!(
            sign_in(&ClaudeCode, "1", nobody, None, None),
            SignIn::SignedOut
        );

        let by_key =
            r#"{"loggedIn": true, "authMethod": "api_key", "apiKeySource": "ANTHROPIC_API_KEY"}"#;
        assert_eq!(claude(by_key, None), key("ANTHROPIC_API_KEY"));
        let helped =
            r#"{"loggedIn": true, "authMethod": "api_key_helper", "apiKeySource": "apiKeyHelper"}"#;
        assert_eq!(claude(helped, None), key("apiKeyHelper"));
        let console =
            r#"{"loggedIn": true, "authMethod": "api_key", "apiKeySource": "/login managed key"}"#;
        assert_eq!(claude(console, None), SignIn::SignedIn { address: None });

        let token = r#"{"loggedIn": true, "authMethod": "oauth_token"}"#;
        let set = Some("CLAUDE_CODE_OAUTH_TOKEN");
        assert_eq!(claude(token, set), key("CLAUDE_CODE_OAUTH_TOKEN"));
        assert_eq!(claude(token, None), SignIn::Key { name: None });
        let other = r#"{"loggedIn": true, "authMethod": "third_party", "apiProvider": "bedrock"}"#;
        assert_eq!(claude(other, None), key("CLAUDE_CODE_USE_BEDROCK"));
    }

    #[test]
    fn an_answer_about_another_folder_names_no_account() {
        let told =
            r#"{"loggedIn": true, "email": "sam@x.example", "configDirectory": "/of/private"}"#;
        let address = Some("sam@x.example".into());
        let asked = |told, folder, is_of_the_list| {
            let asked = AskedIn {
                folder,
                on: if is_of_the_list {
                    OnAccount::OfTheList
                } else {
                    OnAccount::TheTerminals
                },
            };
            sign_in(&ClaudeCode, "0", told, None, Some(asked))
        };
        let another = SignIn::ShellDecides {
            address: address.clone(),
        };
        let this_one = SignIn::SignedIn { address };
        for listed in [true, false] {
            assert_eq!(asked(told, "/of/work", listed), another);
            assert_eq!(asked(told, "/of//private/", listed), this_one);
        }
        // Without a folder an answer is one of the terminal's own account only.
        let told = r#"{"loggedIn": true, "email": "sam@x.example"}"#;
        assert_eq!(asked(told, "/of/work", true), SignIn::Unclear);
        assert_eq!(asked(told, "/of/work", false), this_one);
    }

    #[test]
    fn an_answer_atlas_cannot_read_is_never_a_no() {
        for told in ["", "Login method: Claude Max", "{", r#"{"loggedIn": "no"}"#] {
            assert_eq!(claude(told, None), SignIn::Unclear, "{told:?}");
        }
        let nobody = r#"{"loggedIn": false}"#;
        for status in ["2", "127", "137", ""] {
            assert_eq!(
                sign_in(&ClaudeCode, status, nobody, None, None),
                SignIn::Unclear
            );
            assert_eq!(sign_in(&Codex, status, "", None, None), SignIn::Unclear);
        }
        let planted = "{\"loggedIn\": true, \"email\": \"sam@work.example\u{202e}\"}";
        assert_eq!(claude(planted, None), SignIn::SignedIn { address: None });
    }
}
