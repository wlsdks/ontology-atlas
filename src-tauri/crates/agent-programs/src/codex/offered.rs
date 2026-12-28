//! Which models Codex offers the account it is signed in with. Its own server is asked (`codex app-server`), as
//! its source reads at `rust-v0.180.0`: a line of JSON for each question and each answer, in no fixed order.

use std::path::Path;

use serde_json::{Value, json};

/// What it is started with to be asked.
pub const ASKED_BY: &str = "app-server";

const GREETING: u64 = 1;
const MODELS: u64 = 2;
const SETTINGS: u64 = 3;
const ACCOUNT: u64 = 4;
/// The name its settings have for the maker of its own models.
pub(super) const OWN_MAKER: &str = "openai";
/// The kind of account whose models are told by its plan.
const ON_A_PLAN: &str = "chatgpt";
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
    /// How long it can think, by the words its settings take, the shortest first.
    pub efforts: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OfferedModels {
    pub models: Vec<OfferedModel>,
    /// The one the person's settings name for the folder.
    pub named: Option<String>,
    /// Whether the account has these and no other. Without a plan, Codex tells the models it was built with,
    /// whatever the key or the address in the settings leads to.
    pub is_all_it_has: bool,
}

impl OfferedModels {
    /// Whether `model` can think for as long as `effort`, as far as was told of it.
    pub fn takes(&self, model: &str, effort: &str) -> bool {
        let known = self.models.iter().find(|known| known.id == model);
        known.is_none_or(|known| {
            known.efforts.is_empty() || known.efforts.iter().any(|word| word == effort)
        })
    }

    /// The model that answers in the place of `wanted`, which this account does not have. `None` where it has it,
    /// and where nobody can say what would answer.
    pub fn in_place_of(&self, wanted: &str) -> Option<&OfferedModel> {
        let has_it = self.models.iter().any(|model| model.id == wanted);
        let default = self.models.iter().find(|model| model.is_default);
        default.filter(|_| self.is_all_it_has && !has_it)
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
        json!({ "id": ACCOUNT, "method": "account/read", "params": {} }),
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
    /// The kind of the account alone: who it is stays unread.
    account: Option<Value>,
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
        let is_told = self.models.is_some() && self.settings.is_some() && self.account.is_some();
        !is_told && self.read < LONGEST_ANSWER
    }

    fn take_line(&mut self, line: &[u8]) {
        let Ok(mut answer) = serde_json::from_slice::<Value>(line) else {
            return;
        };
        let place = match answer.get("id").and_then(Value::as_u64) {
            Some(MODELS) => &mut self.models,
            Some(SETTINGS) => &mut self.settings,
            Some(ACCOUNT) => {
                let kind = answer.pointer_mut("/result/account/type");
                self.account = Some(kind.map_or(Value::Null, Value::take));
                return;
            }
            _ => return,
        };
        // An error is an answer too, and has no result.
        *place = Some(answer.get_mut("result").map_or(Value::Null, Value::take));
    }

    /// `None` where it did not tell its models and its settings, and where the settings send the person to another maker's models,
    /// which this list does not tell of.
    pub fn offered(self) -> Option<OfferedModels> {
        let (models, settings) = (self.models?, self.settings?);
        let settings = settings.get("config")?;
        let of_settings = |name: &str| settings.get(name).and_then(Value::as_str);
        if of_settings("model_provider").is_some_and(|provider| provider != OWN_MAKER) {
            return None;
        }
        let models: Vec<_> = models
            .get("data")?
            .as_array()?
            .iter()
            .filter_map(model)
            .collect();
        let is_on_a_plan = self.account.is_some_and(|kind| kind == ON_A_PLAN);
        let leads_elsewhere = of_settings("openai_base_url").is_some();
        (!models.is_empty()).then(|| OfferedModels {
            models,
            named: of_settings("model").map(str::to_owned),
            is_all_it_has: is_on_a_plan && !leads_elsewhere,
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
        efforts: efforts(told),
    })
}

fn efforts(told: &Value) -> Vec<String> {
    let efforts = told
        .get("supportedReasoningEfforts")
        .and_then(Value::as_array);
    let words = efforts.into_iter().flatten();
    let words = words.filter_map(|effort| effort.get("reasoningEffort")?.as_str());
    words.map(str::to_owned).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// As a free account of 2026-12-28 was answered, cut to the fields that are read.
    const MODELS_OF_A_FREE_ACCOUNT: &str = r#"{"id":2,"result":{"data":[{"model":"gpt-reserve","displayName":"GPT-Reserve","hidden":true,"isDefault":false},{"model":"gpt-6-luna","displayName":"GPT-6-Luna","hidden":false,"isDefault":true},{"model":"gpt-5.6-luna","displayName":"GPT-5.6-Luna","hidden":false,"isDefault":false}]}}"#;

    const ON_A_PLAN: &str = r#"{"id":4,"result":{"account":{"type":"chatgpt","planType":"free"}}}"#;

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
        let (wants_more, offered) =
            told(&[greeting, &settings, ON_A_PLAN, MODELS_OF_A_FREE_ACCOUNT]);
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
        let of_own = told(&[&own, ON_A_PLAN, MODELS_OF_A_FREE_ACCOUNT]);
        assert_eq!(of_own, (false, None));
        assert_eq!(told(&[&plain, ON_A_PLAN, refused]), (false, None));
        assert_eq!(told(&[&plain]), (true, None));
        let (_, offered) = told(&[&plain, MODELS_OF_A_FREE_ACCOUNT]);
        assert_eq!(offered.unwrap().named, None);
    }

    #[test]
    fn nothing_stands_in_where_the_list_is_not_what_the_account_has() {
        let plain = settings(r#"{"model":"own-model"}"#);
        let elsewhere = r#"{"model":"own-model","openai_base_url":"http://127.0.0.1:9/v1"}"#;
        let elsewhere = settings(elsewhere);
        let by_key = r#"{"id":4,"result":{"account":{"type":"apiKey"}}}"#;
        let signed_out = r#"{"id":4,"result":{"account":null}}"#;
        let refused = r#"{"id":4,"error":{"code":-1,"message":"no"}}"#;
        for (settings, account) in [
            (&plain, by_key),
            (&plain, signed_out),
            (&plain, refused),
            (&elsewhere, ON_A_PLAN),
        ] {
            let (_, offered) = told(&[settings, account, MODELS_OF_A_FREE_ACCOUNT]);
            let offered = offered.unwrap();
            assert_eq!(offered.in_place_of("own-model"), None, "{account}");
        }
    }
}
