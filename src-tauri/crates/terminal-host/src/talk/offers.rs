//! What Claude Code offers beside a question, so that it does not ask the same again
//! (`permission_suggestions`; <https://code.claude.com/docs/en/hooks>, "PermissionRequest input"). One that is
//! taken goes back to it as it came.

use agent_talk::{Lasts, Offer};
use serde_json::Value;

const MOST_OFFERS: usize = 8;
const MOST_TEXTS: usize = 16;
/// The person reads each of them whole.
const LONGEST_TEXT: usize = 512;
/// The modes that Atlas passes on. One in which nothing asks is set in Claude Code itself alone.
const MODES: [&str; 3] = ["acceptEdits", "auto", "default"];

pub(super) struct Offered {
    pub(super) shown: Vec<Offer>,
    /// Each of the shown as Claude Code wrote it.
    pub(super) as_written: Vec<Value>,
}

impl Offered {
    pub(super) const fn nothing() -> Self {
        Self {
            shown: Vec::new(),
            as_written: Vec::new(),
        }
    }

    /// Leaves out what is of a form it does not know, or is longer than anybody reads.
    pub(super) fn read(suggested: Vec<Value>) -> Self {
        let known = suggested
            .into_iter()
            .filter_map(|one| Some((offer(&one)?, one)));
        let (shown, as_written) = known.take(MOST_OFFERS).unzip();
        Self { shown, as_written }
    }
}

fn offer(written: &Value) -> Option<Offer> {
    let text = |name: &str| written.get(name).and_then(Value::as_str);
    let lasts = lasts(text("destination")?)?;
    match text("type")? {
        "addRules" if text("behavior") == Some("allow") => Some(Offer::Rules {
            rules: texts(written.get("rules")?, rule)?,
            lasts,
        }),
        "setMode" => {
            let mode = text("mode").filter(|mode| MODES.contains(mode))?.to_owned();
            Some(Offer::Mode { mode, lasts })
        }
        "addDirectories" => Some(Offer::Folders {
            folders: texts(written.get("directories")?, |one| {
                Some(one.as_str()?.to_owned())
            })?,
            lasts,
        }),
        _ => None,
    }
}

fn lasts(destination: &str) -> Option<Lasts> {
    match destination {
        "session" => Some(Lasts::ThisSession),
        "localSettings" => Some(Lasts::ForThePersonHere),
        "projectSettings" => Some(Lasts::ForEverybodyHere),
        "userSettings" => Some(Lasts::ForThePersonEverywhere),
        _ => None,
    }
}

/// All of them, or none where one cannot be shown.
fn texts(written: &Value, read: impl Fn(&Value) -> Option<String>) -> Option<Vec<String>> {
    let written = written.as_array()?;
    let is_readable = |text: &String| !text.is_empty() && text.len() <= LONGEST_TEXT;
    let texts: Option<Vec<String>> = written
        .iter()
        .map(|one| read(one).filter(is_readable))
        .collect();
    texts.filter(|texts| !texts.is_empty() && texts.len() <= MOST_TEXTS)
}

fn rule(written: &Value) -> Option<String> {
    let tool = written.get("toolName")?.as_str()?;
    match written.get("ruleContent") {
        None | Some(Value::Null) => Some(tool.to_owned()),
        Some(content) => Some(format!("{tool}({})", content.as_str()?)),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn rules(content: &str, behavior: &str) -> Value {
        json!({
            "type": "addRules", "behavior": behavior, "destination": "localSettings",
            "rules": [{ "toolName": "Bash", "ruleContent": content }, { "toolName": "Edit" }],
        })
    }

    #[test]
    fn an_offer_says_what_goes_unasked_and_for_how_long() {
        let mode = json!({ "type": "setMode", "mode": "acceptEdits", "destination": "session" });
        let folders = json!({
            "type": "addDirectories", "directories": ["/b"], "destination": "userSettings",
        });
        let written = vec![rules("npm test *", "allow"), mode, folders];
        let offered = Offered::read(written.clone());
        let is_as_said = offered.shown
            == [
                Offer::Rules {
                    rules: vec!["Bash(npm test *)".into(), "Edit".into()],
                    lasts: Lasts::ForThePersonHere,
                },
                Offer::Mode {
                    mode: "acceptEdits".into(),
                    lasts: Lasts::ThisSession,
                },
                Offer::Folders {
                    folders: vec!["/b".into()],
                    lasts: Lasts::ForThePersonEverywhere,
                },
            ];
        assert!(is_as_said);
        assert_eq!(offered.as_written, written);
    }

    #[test]
    fn nothing_is_passed_on_that_the_person_could_not_read_or_that_ends_all_questions() {
        let mode =
            |mode: &str| json!({ "type": "setMode", "mode": mode, "destination": "session" });
        for written in [
            mode("bypassPermissions"),
            mode("dontAsk"),
            rules("x", "deny"),
            rules(&"x".repeat(LONGEST_TEXT), "allow"),
            json!({ "type": "addRules", "behavior": "allow", "destination": "session", "rules": [] }),
            json!({ "type": "setMode", "mode": "acceptEdits", "destination": "elsewhere" }),
            json!({ "type": "removeRules", "behavior": "allow", "destination": "session" }),
            json!("acceptEdits"),
        ] {
            assert!(
                Offered::read(vec![written.clone()]).shown.is_empty(),
                "{written}"
            );
        }
    }
}
