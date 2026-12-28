//! Which models Codex offers the account it is signed in with. Its own server is asked (`codex app-server`), as
//! its source reads at `rust-v0.180.0`: a line of JSON for each question and each answer, in no fixed order.

use std::path::Path;

use serde_json::{Value, json};

/// What it is started with to be asked.
pub const ASKED_BY: &str = "app-server";

const GREETING: u64 = 1;
const MODELS: u64 = 2;
const SETTINGS: u64 = 3;
/// More than any answer to these is long.
const LONGEST_ANSWER: usize = 4 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OfferedModel {
    pub id: String,
    /// As its maker writes it.
    pub name: String,
    /// The one it takes where nobody names any.
    pub is_default: bool,
    /// It answers by this name and is on no list a person picks from.
    pub is_unlisted: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OfferedModels {
    pub models: Vec<OfferedModel>,
    /// The one the person's settings name for the folder.
    pub named: Option<String>,
}

impl OfferedModels {
    /// The model that answers in the place of `wanted`, which this account does not have. `None` where it has it,
    /// and where nobody can say what would answer.
    pub fn in_place_of(&self, wanted: &str) -> Option<&OfferedModel> {
        let has_it = self.models.iter().any(|model| model.id == wanted);
        let default = self.models.iter().find(|model| model.is_default);
        default.filter(|_| !has_it)
    }
}

/// What is written to it, for a conversation in `folder`.
pub fn questions(folder: &Path) -> Vec<u8> {
    let client = json!({ "name": "ontology-atlas", "version": env!("CARGO_PKG_VERSION") });
    let lines = [
        json!({ "id": GREETING, "method": "initialize", "params": { "clientInfo": client } }),
        json!({ "method": "initialized" }),
        json!({ "id": MODELS, "method": "model/list", "params": { "includeHidden": true } }),
        json!({ "id": SETTINGS, "method": "config/read", "params": { "includeLayers": false, "cwd": folder } }),
    ];
    let lines = lines.iter().map(|line| format!("{line}\n"));
    lines.collect::<String>().into_bytes()
}

/// What it printed so far.
#[derive(Default)]
pub struct Answers {
    line: Vec<u8>,
    models: Option<Value>,
    settings: Option<Value>,
    read: usize,
}

impl Answers {
    /// Whether more is waited for.
    pub fn take(&mut self, printed: &[u8]) -> bool {
        self.read += printed.len();
        for part in printed.split_inclusive(|byte| *byte == b'\n') {
            self.line.extend_from_slice(part);
            if part.ends_with(b"\n") {
                let line = std::mem::take(&mut self.line);
                self.take_line(&line);
            }
        }
        (self.models.is_none() || self.settings.is_none()) && self.read < LONGEST_ANSWER
    }

    fn take_line(&mut self, line: &[u8]) {
        let Ok(mut answer) = serde_json::from_slice::<Value>(line) else {
            return;
        };
        let place = match answer.get("id").and_then(Value::as_u64) {
            Some(MODELS) => &mut self.models,
            Some(SETTINGS) => &mut self.settings,
            _ => return,
        };
        // An error is an answer too, and has no result.
        *place = Some(answer.get_mut("result").map_or(Value::Null, Value::take));
    }

    /// `None` where it did not answer both, and where the settings send the person to another maker's models,
    /// which this list does not tell of.
    pub fn offered(self) -> Option<OfferedModels> {
        let (models, settings) = (self.models?, self.settings?);
        let settings = settings.get("config")?;
        let of_settings = |name: &str| settings.get(name).and_then(Value::as_str);
        if of_settings("model_provider").is_some_and(|provider| provider != "openai") {
            return None;
        }
        let models: Vec<_> = models
            .get("data")?
            .as_array()?
            .iter()
            .filter_map(model)
            .collect();
        (!models.is_empty()).then(|| OfferedModels {
            models,
            named: of_settings("model").map(str::to_owned),
        })
    }
}

fn model(told: &Value) -> Option<OfferedModel> {
    let is = |name: &str| told.get(name).and_then(Value::as_bool) == Some(true);
    let id = told.get("model")?.as_str()?;
    let name = told.get("displayName").and_then(Value::as_str);
    Some(OfferedModel {
        id: id.to_owned(),
        name: name
            .filter(|name| !name.is_empty())
            .unwrap_or(id)
            .to_owned(),
        is_default: is("isDefault"),
        is_unlisted: is("hidden"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// As a free account of 2026-12-28 was answered, cut to the fields that are read.
    const MODELS_OF_A_FREE_ACCOUNT: &str = r#"{"id":2,"result":{"data":[{"model":"gpt-reserve","displayName":"GPT-Reserve","hidden":true,"isDefault":false},{"model":"gpt-6-luna","displayName":"GPT-6-Luna","hidden":false,"isDefault":true},{"model":"gpt-5.6-luna","displayName":"GPT-5.6-Luna","hidden":false,"isDefault":false}]}}"#;

    fn told(lines: &[&str]) -> (bool, Option<OfferedModels>) {
        let mut answers = Answers::default();
        let printed = lines.iter().map(|line| format!("{line}\n"));
        let printed = printed.collect::<String>();
        // It comes in pieces that end anywhere.
        let mut wants_more = true;
        for piece in printed.as_bytes().chunks(7) {
            wants_more = answers.take(piece);
        }
        (wants_more, answers.offered())
    }

    fn settings(config: &str) -> String {
        format!(r#"{{"id":3,"result":{{"config":{config}}}}}"#)
    }

    #[test]
    fn a_model_the_account_lacks_gives_way_to_the_one_it_takes_by_itself() {
        let settings = settings(r#"{"model":"gpt-6-astra","model_provider":null}"#);
        let greeting = r#"{"id":1,"result":{}}"#;
        let (wants_more, offered) = told(&[greeting, &settings, MODELS_OF_A_FREE_ACCOUNT]);
        assert!(!wants_more);
        let offered = offered.unwrap();
        let named = offered.named.as_deref().unwrap();
        assert_eq!(named, "gpt-6-astra");
        assert_eq!(offered.in_place_of(named).unwrap().id, "gpt-6-luna");
        for has in ["gpt-5.6-luna", "gpt-reserve"] {
            assert_eq!(offered.in_place_of(has), None, "{has}");
        }
    }

    #[test]
    fn nothing_is_said_where_it_did_not_say_enough() {
        let own = settings(r#"{"model":"gpt-6-astra","model_provider":"ollama"}"#);
        let plain = settings("{}");
        let refused = r#"{"id":2,"error":{"code":-1,"message":"no"}}"#;
        assert_eq!(told(&[&own, MODELS_OF_A_FREE_ACCOUNT]), (false, None));
        assert_eq!(told(&[&plain, refused]), (false, None));
        assert_eq!(told(&[&plain]), (true, None));
        let (_, offered) = told(&[&plain, MODELS_OF_A_FREE_ACCOUNT]);
        assert_eq!(offered.unwrap().named, None);
    }
}
