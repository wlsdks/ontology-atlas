//! The one line that asks a tool who is signed in, and what it told.

use agent_talk::program::{AskedIn, AsksWho, OF_THE_SHELL, OnAccount, SignIn, SignInSaid};
use uuid::Uuid;

use super::{Answered, Question};
use crate::agent_line::{on_an_account, take_chosen_folder};

/// What a startup file set must not end the line. Errors go nowhere: a shell that prints each line
/// it runs would print the name, and a tool may print a part of its key there.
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
        let on = Self::on(asked);
        let (command, variable) = (asked.tool.command(), asked.tool.account_variable());
        let (account, call) = match variable.filter(|_| on == OnAccount::OfTheList) {
            Some(variable) => (
                take_chosen_folder(variable),
                on_an_account(command, variable),
            ),
            None => (":".to_owned(), command.to_owned()),
        };
        let AsksWho { finds, asks } = asked.tool.asks_who(on, &tell);
        format!(
            r#"{BEFORE}; {account}; atlas_found=$({finds}); {}; [ -z "$atlas_found" ] || {{ atlas_version=$({call} --version </dev/null); {}; {asks}; }}; {}"#,
            tell("found", "${atlas_found}"),
            tell("version", "${atlas_version}"),
            tell("end", ""),
        )
    }

    const fn on(asked: &Question) -> OnAccount {
        match asked.account {
            Some(_) => OnAccount::OfTheList,
            None => OnAccount::TheTerminals,
        }
    }

    /// Whether the shell read its startup files and runs the line: from here on the tool may run.
    pub(super) fn has_begun(&self, shown: &[u8]) -> bool {
        contains(shown, &self.0)
    }

    pub(super) fn is_over(&self, shown: &[u8]) -> bool {
        contains(shown, &format!("{0}end:{0}", self.0))
    }

    pub(super) fn answer(&self, asked: &Question, shown: &[u8]) -> Answered {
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
                asked.tool.who_it_named(&SignInSaid {
                    status,
                    told,
                    key,
                    asked_in: step("folder").map(|folder| AskedIn {
                        folder,
                        on: Self::on(asked),
                    }),
                })
            }
            None if step("whose") == Some(OF_THE_SHELL) => SignIn::ShellDecides { address: None },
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

/// `2.1.358 (A Tool)` and `a-tool 0.98.0` alike.
fn version_in(printed: &str) -> Option<String> {
    let mut words = printed.split_whitespace();
    let version = words.find(|word| word.starts_with(|first: char| first.is_ascii_digit()))?;
    let is_plain = |letter: char| letter.is_ascii_alphanumeric() || ".-+".contains(letter);
    (version.len() <= 40 && version.chars().all(is_plain)).then(|| version.to_owned())
}
