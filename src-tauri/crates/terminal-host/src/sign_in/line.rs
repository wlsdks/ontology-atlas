//! The one line that asks a tool who is signed in, and what it told.

use serde::Deserialize;
use uuid::Uuid;

use super::{Answered, Question, SignIn, Tool};
use crate::claude_line::SET_CHOSEN_FOLDER;
use crate::composed_folder::is_the_same;
use crate::own_claude::{OF_THE_SHELL, WHOSE};

/// An address is no longer than this, whatever a tool says.
const LONGEST_ADDRESS: usize = 320;

/// Claude Code's own list of changes: before 2.1.317 `auth status` could end in the middle of a
/// renewal and lose the sign-in.
const ASKED_SINCE: &str = "2001317";

/// What a startup file set must not end the line. Errors go nowhere: a shell that prints each line
/// it runs would print the name, and Codex prints a part of its key there.
///
/// The hangup is ignored before the tool starts. When Atlas quits, its terminal hangs up this shell
/// alone, so the tool, whose answer the shell holds in a variable, finishes.
const BEFORE: &str =
    r#"exec 2>/dev/null; set +eux; [ -z "${ZSH_VERSION-}" ] || unsetopt err_return; trap "" HUP"#;

/// Each step the line tells stands between two of these. It is new for each question, so no text a
/// startup file shows can be one.
pub(super) struct Name(String);

impl Name {
    pub(super) fn new() -> Self {
        Self(Uuid::new_v4().to_string())
    }

    pub(super) fn line(&self, asked: &Question) -> String {
        let Self(name) = self;
        let tell = |step: &str, value: &str| {
            format!(r#"builtin printf "%s" "{name}{step}:{value}{name}""#)
        };
        let tool = asked.tool;
        let (command, question) = match tool {
            Tool::Claude => ("claude", "claude auth status"),
            Tool::Codex => ("codex", "codex login status"),
        };
        let asks = format!(
            "{}; atlas_told=$({question} </dev/null); atlas_left=$?; {}; {}; {}",
            tell("folder", "${CLAUDE_CONFIG_DIR:-$HOME/.claude}"),
            tell("key", "${ANTHROPIC_AUTH_TOKEN:+ANTHROPIC_AUTH_TOKEN}"),
            tell("key", "${CLAUDE_CODE_OAUTH_TOKEN:+CLAUDE_CODE_OAUTH_TOKEN}"),
            tell("told", "$atlas_left:${atlas_told}"),
        );
        let asks = match tool {
            Tool::Codex => asks,
            Tool::Claude => format!(
                r#"atlas_whose={WHOSE}; {}; IFS=. read -r atlas_a atlas_b atlas_c <<< "${{atlas_version%%[!0-9.]*}}"; [ $((${{atlas_a:-0}} * 1000000 + ${{atlas_b:-0}} * 1000 + ${{atlas_c:-0}})) -ge {ASKED_SINCE} ] && [ "$atlas_whose" != {OF_THE_SHELL} ] && {{ {asks}; }}"#,
                tell("whose", "${atlas_whose}"),
            ),
        };
        let account = match asked.account {
            Some(_) => SET_CHOSEN_FOLDER,
            None => ":",
        };
        format!(
            r#"{BEFORE}; {account}; atlas_found=$(command -v {command}); {}; [ -z "$atlas_found" ] || {{ atlas_version=$({command} --version </dev/null); {}; {asks}; }}; {}"#,
            tell("found", "${atlas_found}"),
            tell("version", "${atlas_version}"),
            tell("end", ""),
        )
    }

    /// The line that tells only whether the shell itself decides whose account opens.
    pub(super) fn line_of_the_shell(&self) -> String {
        let Self(name) = self;
        format!(r#"{BEFORE}; builtin printf "%s" "{name}whose:{WHOSE}{name}{name}end:{name}""#)
    }

    pub(super) fn says_the_shell_decides(&self, shown: &[u8]) -> bool {
        contains(shown, &format!("{0}whose:{OF_THE_SHELL}{0}", self.0))
    }

    /// Whether the shell read its startup files and runs the line: from here on the tool may run.
    pub(super) fn has_begun(&self, shown: &[u8]) -> bool {
        contains(shown, &self.0)
    }

    pub(super) fn is_over(&self, shown: &[u8]) -> bool {
        contains(shown, &format!("{0}end:{0}", self.0))
    }

    pub(super) fn answer(&self, tool: Tool, shown: &[u8]) -> Answered {
        let shown = String::from_utf8_lossy(shown);
        // Between two steps there is nothing, so a step is every second part. The last has no end.
        let mut parts: Vec<&str> = shown.split(self.0.as_str()).skip(1).step_by(2).collect();
        if shown.matches(self.0.as_str()).count() % 2 == 1 {
            parts.pop();
        }
        let step = |name: &str| {
            let mut told = parts.iter().filter_map(|part| part.split_once(':'));
            told.find_map(|(step, value)| (step == name).then(|| value.trim()))
        };
        let Some(found) = step("found") else {
            return Answered::NoShell;
        };
        if found.is_empty() {
            return Answered::NoProgram;
        }
        let version = step("version").and_then(version_in);
        let sign_in = match step("told").and_then(|told| told.split_once(':')) {
            Some((status, told)) => {
                let keys = parts.iter().filter_map(|part| part.strip_prefix("key:"));
                let key = keys.map(str::trim).find(|key| !key.is_empty());
                sign_in(tool, status, told, key, step("folder"))
            }
            None if step("whose") == Some(OF_THE_SHELL) => SignIn::ShellDecides,
            None if step("end").is_some() => SignIn::NotAsked,
            None => SignIn::Unclear,
        };
        Answered::Program {
            path: found.starts_with('/').then(|| found.to_owned()),
            version,
            sign_in,
        }
    }
}

fn contains(shown: &[u8], text: &str) -> bool {
    shown
        .windows(text.len())
        .any(|part| part == text.as_bytes())
}

/// `2.1.358 (Claude Code)` and `codex-cli 0.98.0` alike.
fn version_in(printed: &str) -> Option<String> {
    let mut words = printed.split_whitespace();
    let version = words.find(|word| word.starts_with(|first: char| first.is_ascii_digit()))?;
    let is_plain = |letter: char| letter.is_ascii_alphanumeric() || ".-+".contains(letter);
    (version.len() <= 40 && version.chars().all(is_plain)).then(|| version.to_owned())
}

/// What Atlas reads of `claude auth status`. The rest, the organisation among it, is dropped here.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ClaudeStatus {
    logged_in: bool,
    auth_method: Option<String>,
    api_provider: Option<String>,
    api_key_source: Option<String>,
    email: Option<String>,
    config_directory: Option<String>,
}

/// `asked_in` is the folder the shell had for the tool.
fn sign_in(
    tool: Tool,
    status: &str,
    told: &str,
    key: Option<&str>,
    asked_in: Option<&str>,
) -> SignIn {
    match (tool, status) {
        (Tool::Codex, "0") => SignIn::SignedIn { address: None },
        (Tool::Codex, "1") => SignIn::SignedOut,
        (Tool::Claude, "0" | "1") => claude_sign_in(told, key, asked_in).unwrap_or(SignIn::Unclear),
        _ => SignIn::Unclear,
    }
}

fn claude_sign_in(told: &str, key: Option<&str>, asked_in: Option<&str>) -> Option<SignIn> {
    // An alias may print a line of its own first.
    let object = told.get(told.find('{')?..)?;
    let status: ClaudeStatus = serde_json::Deserializer::from_str(object)
        .into_iter()
        .next()?
        .ok()?;
    // What the shell calls `claude` may start something else that names a folder.
    if let (Some(folder), Some(asked_in)) = (&status.config_directory, asked_in)
        && !is_the_same(folder, asked_in.as_ref())
    {
        return Some(SignIn::ShellDecides);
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
        _ => SignIn::SignedIn {
            address: status.email.filter(|address| is_an_address(address)),
        },
    })
}

fn is_an_address(text: &str) -> bool {
    let is_odd = |letter: char| {
        letter.is_control()
            || letter.is_whitespace()
            || matches!(letter, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{2069}')
    };
    text.contains('@') && text.len() <= LONGEST_ADDRESS && !text.contains(is_odd)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn claude(told: &str, key: Option<&str>) -> SignIn {
        sign_in(Tool::Claude, "0", told, key, None)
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
            sign_in(Tool::Claude, "1", nobody, None, None),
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
        let in_the = |folder| sign_in(Tool::Claude, "0", told, None, Some(folder));
        assert_eq!(in_the("/of/work"), SignIn::ShellDecides);
        let address = Some("sam@x.example".into());
        assert_eq!(in_the("/of//private/"), SignIn::SignedIn { address });
    }

    #[test]
    fn an_answer_atlas_cannot_read_is_never_a_no() {
        for told in ["", "Login method: Claude Max", "{", r#"{"loggedIn": "no"}"#] {
            assert_eq!(claude(told, None), SignIn::Unclear, "{told:?}");
        }
        let nobody = r#"{"loggedIn": false}"#;
        for status in ["2", "127", "137", ""] {
            assert_eq!(
                sign_in(Tool::Claude, status, nobody, None, None),
                SignIn::Unclear
            );
            assert_eq!(
                sign_in(Tool::Codex, status, "", None, None),
                SignIn::Unclear
            );
        }
        let planted = "{\"loggedIn\": true, \"email\": \"sam@work.example\u{202e}\"}";
        assert_eq!(claude(planted, None), SignIn::SignedIn { address: None });
    }
}
