//! One report of a hook as Codex writes it (`rust-v0.180.0`, `codex-rs/hooks/schema/generated`). What it holds
//! beside these fields is not read.

use agent_talk::Earlier;
use agent_talk::program::Report;
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(tag = "hook_event_name")]
enum Written {
    SessionStart {
        source: String,
    },
    SessionEnd {},
    #[serde(other)]
    Another,
}

pub(super) fn report(written: &[u8]) -> Option<Report> {
    Some(match serde_json::from_slice(written).ok()? {
        Written::SessionStart { source } => Report::Opened {
            earlier: match source.as_str() {
                "resume" | "fork" => Earlier::NotHeard,
                _ => Earlier::Nothing,
            },
        },
        Written::SessionEnd {} => Report::Ends,
        Written::Another => Report::Another,
    })
}
