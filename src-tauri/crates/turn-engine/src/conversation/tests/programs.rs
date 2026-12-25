//! What the page knows of the two recorded programs, as adapters a test hands in.

use serde_json::{Value, json};

use crate::conversation::{
    Adapter, LimitUse, Limits, ModeKind, OpensIn, RunningTurn, ToldWork, WorkWord,
};
use crate::protocol::client::{ModeHabits, ModeNews};
use crate::protocol::wire::{Meta, ModeChoice, ModeId, SessionId, ToolCall, Unknown};

pub(super) fn claude() -> Adapter {
    Adapter {
        modes: ModeHabits {
            news: ModeNews::BeforeTheAnswer,
            asks: |offered, mode| mode_kind(offered, mode) == ModeKind::Asks,
        },
        mode_kind,
        asking_mode: Some("default"),
        opens_in: OpensIn::LastSeen,
        running_turn: RunningTurn::AsksFromNowOn,
        tool_name: |call| {
            let program = call.meta.as_ref()?.member("claudeCode")?;
            program.member("toolName")?.word()
        },
        limits,
        told_work,
        marks_a_stop: |text| {
            matches!(
                text,
                "[Request interrupted by user]" | "[Request interrupted by user for tool use]"
            )
        },
    }
}

pub(super) fn codex() -> Adapter {
    Adapter {
        modes: ModeHabits {
            news: ModeNews::MaybeNone,
            asks: |offered, mode| mode_kind(offered, mode) == ModeKind::Asks,
        },
        mode_kind,
        asking_mode: Some("read-only"),
        opens_in: OpensIn::AskingMode,
        running_turn: RunningTurn::GoesOnUnasked,
        tool_name: |_: &ToolCall| None,
        limits: |_| Limits::default(),
        told_work: |_| None,
        marks_a_stop: |_| false,
    }
}

/// The page's `partitionModes`.
fn mode_kind(offered: &[ModeChoice], mode: &ModeId) -> ModeKind {
    let wanted = plain(mode.as_str());
    if wanted.starts_with("permission-profile:") {
        return ModeKind::Profile;
    }
    let listed = offered.iter().filter(|choice| {
        choice
            .id
            .as_ref()
            .is_some_and(|id| plain(id.as_str()) == wanted)
    });
    let kinds: Vec<Option<String>> = listed.map(kind_told).collect();
    let is_kind = |kind: &Option<String>, among: &[&str]| {
        kind.as_deref().is_some_and(|kind| among.contains(&kind))
    };
    let never_asks = [
        "bypasspermissions",
        "acceptedits",
        "agent-full-access",
        "workspace-write",
        "agent",
        "auto",
    ];
    if never_asks.contains(&wanted.as_str())
        || kinds
            .iter()
            .any(|kind| is_kind(kind, &["auto_review", "full_access"]))
    {
        return ModeKind::NeverAsks;
    }
    let is_measured =
        ["default", "read-only", "readonly", "plan", "ask"].contains(&wanted.as_str());
    match kinds.as_slice() {
        [kind] if is_measured && (kind.is_none() || is_kind(kind, &["standard", "plan"])) => {
            ModeKind::Asks
        }
        _ => ModeKind::Unchecked,
    }
}

fn plain(id: &str) -> String {
    id.trim().to_lowercase()
}

fn kind_told(choice: &ModeChoice) -> Option<String> {
    let kind = choice.meta.as_ref()?.member("kind")?.word()?;
    Some(plain(&kind))
}

fn limits(meta: &Meta) -> Limits {
    let Some(told) = meta.member("_claude/rateLimit") else {
        return Limits::default();
    };
    let windows = told.member("unifiedWindows");
    let read = |name: &str| {
        let window = windows.as_ref().and_then(|windows| windows.member(name));
        window.as_ref().and_then(limit).or_else(|| {
            let is_limiting = told.member("rateLimitType")?.word()? == name;
            is_limiting.then(|| limit(&told))?
        })
    };
    Limits {
        five_hours: read("five_hour"),
        week: read("seven_day"),
    }
}

fn limit(window: &Meta) -> Option<LimitUse> {
    let number = |name: &str| -> Option<Value> { serde_json::to_value(window.member(name)?).ok() };
    let used_fraction = number("utilization")?.as_f64()?;
    let resets_at = number("resetsAt")?.as_i64()?;
    let is_plain =
        (0.0..=10.0).contains(&used_fraction) && (1..100_000_000_000).contains(&resets_at);
    is_plain.then_some(LimitUse {
        used_fraction,
        resets_at_ms: resets_at * 1000,
    })
}

fn told_work(told: &Unknown) -> Option<ToldWork> {
    if told.method != "_claude/sdkMessage" {
        return None;
    }
    let params: Value = told.params.parse().ok()?;
    let message = &params["message"];
    if message["type"] != "system" {
        return None;
    }
    let word = match message["subtype"].as_str()? {
        "session_state_changed" if message["state"] == "idle" => WorkWord::Rests,
        "session_state_changed" => WorkWord::Works,
        "background_tasks_changed" => {
            let tasks = message["tasks"].as_array()?.iter();
            let words =
                tasks.map(|task| task["description"].as_str().unwrap_or_default().to_string());
            WorkWord::WaitsFor(words.collect())
        }
        _ => return None,
    };
    let session = params["sessionId"].as_str()?;
    Some(ToldWork {
        session: SessionId::new(session),
        word,
    })
}

/// The answer to an opening, with the modes the recorded program lists.
pub(super) fn claude_opens_in(mode: &str) -> Value {
    let modes = ["default", "acceptEdits", "plan", "bypassPermissions"];
    opens_in(mode, &modes)
}

pub(super) fn opens_in(mode: &str, offered: &[&str]) -> Value {
    let offered: Vec<Value> = offered
        .iter()
        .map(|id| json!({ "id": id, "name": id }))
        .collect();
    json!({
        "sessionId": super::SESSION,
        "modes": { "currentModeId": mode, "availableModes": offered },
    })
}

/// The program's own word that it works or rests.
pub(super) fn state_told(state: &str) -> Value {
    sdk_told(json!({ "type": "system", "subtype": "session_state_changed", "state": state }))
}

pub(super) fn tasks_told(descriptions: &[&str]) -> Value {
    let tasks: Vec<Value> = descriptions
        .iter()
        .map(|words| json!({ "description": words }))
        .collect();
    sdk_told(json!({ "type": "system", "subtype": "background_tasks_changed", "tasks": tasks }))
}

fn sdk_told(message: Value) -> Value {
    json!({
        "jsonrpc": "2.0",
        "method": "_claude/sdkMessage",
        "params": { "sessionId": super::SESSION, "message": message },
    })
}
