//! A recording as a script a test can play.

use std::collections::HashMap;

use serde_json::Value;

use super::SESSION;
use agent_protocol::test_goldens::{Entry, entries};

/// A recording split into how its program opens and what came then.
pub(super) struct Script {
    pub(super) opens_as: Option<Value>,
    pub(super) session: String,
    pub(super) load: Option<Load>,
    pub(super) rest: Vec<Said>,
}

pub(super) struct Load {
    pub(super) told: Vec<String>,
    /// The result or the error.
    pub(super) answer: Value,
}

pub(super) enum Said {
    Atlas(Value),
    Agent(String),
}

impl Script {
    pub(super) fn read(golden: &str) -> Self {
        let mut script = Self {
            opens_as: None,
            session: SESSION.to_string(),
            load: None,
            rest: Vec::new(),
        };
        let mut methods: HashMap<String, String> = HashMap::new();
        let mut loading = None;
        let mut is_named = false;
        for entry in entries(golden) {
            let (is_atlas, line): (bool, String) = match entry {
                Entry::FromAtlas(line) => (true, line.to_string()),
                Entry::FromAgent(line) => (false, line),
                Entry::Reading(_) => continue,
            };
            let message: Value = serde_json::from_str(&line).unwrap_or_default();
            let told = &message["params"]["sessionId"];
            let named = told
                .as_str()
                .or_else(|| message["result"]["sessionId"].as_str());
            if let Some(session) = named.filter(|_| !is_named) {
                script.session = session.to_string();
                is_named = true;
            }
            let key = message["id"].to_string();
            if is_atlas {
                if let (Some(method), Some(_)) = (message["method"].as_str(), message.get("id")) {
                    methods.insert(key.clone(), method.to_string());
                    if method == "session/load" {
                        loading = Some(Vec::new());
                        continue;
                    }
                }
                if !message.is_null() {
                    script.rest.push(Said::Atlas(message));
                }
                continue;
            }
            let is_answer = message.get("id").is_some() && message.get("method").is_none();
            match methods.get(&key).map(String::as_str).filter(|_| is_answer) {
                Some("session/load") => {
                    methods.remove(&key);
                    script.load = Some(Load {
                        told: loading.take().unwrap_or_default(),
                        answer: message,
                    });
                }
                Some("session/new") if message.get("error").is_none() => {
                    methods.remove(&key);
                    script.opens_as = Some(message["result"].clone());
                }
                _ => match &mut loading {
                    Some(told) => told.push(line),
                    None => script.rest.push(Said::Agent(line)),
                },
            }
        }
        script
    }
}
