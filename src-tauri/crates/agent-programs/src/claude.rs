//! Claude, through `claude-agent-acp`. Recorded with 0.119.2.

use agent_protocol::{Meta, PermissionRequest, SessionId, ToolCall, Unknown};
use atlas_contract::{Fraction, Moment};
use serde_json::Value;

use crate::conversation::{Adapter, LimitUse, Limits, OpensIn, RunningTurn, ToldWork, WorkWord};
use crate::modes::{ModeHabits, ModeNews};
use crate::requests::{Requests, TitleIs};
use crate::{Program, SignsIn};

pub(crate) const PROGRAM: Program = Program {
    id: "claude-acp",
    name: "Claude",
    provider: "Anthropic",
    command: "claude",
    signs_in: SignsIn::InAtlas,
    settings_make_it_ask: true,
    reads_servers_from: None,
    adapter: Adapter {
        modes: ModeHabits {
            news: ModeNews::BeforeTheAnswer,
            asks: &["default", "plan"],
            // `auto` approves for itself and may move the session to `acceptEdits` without a word.
            never_asks: &["acceptEdits", "auto", "bypassPermissions"],
        },
        asking_mode: Some("default"),
        opens_in: OpensIn::LastSeen,
        running_turn: RunningTurn::AsksFromNowOn,
        tool_name: |call| told(call)?.member("toolName")?.word(),
        never_ran: |_| false,
        limits,
        told_work,
        marks_a_stop: |text| {
            matches!(
                text,
                "[Request interrupted by user]" | "[Request interrupted by user for tool use]"
            )
        },
        requests: Requests {
            title: TitleIs::MaybeAName,
            is_from_settings,
            offered_tool,
            ..Requests::UNKNOWN
        },
    },
};

/// What it adds to a tool call.
fn told(call: &ToolCall) -> Option<Meta> {
    call.meta.as_ref()?.member("claudeCode")
}

/// Where it says a server's definition came from when a settings file defined it.
const SETTINGS_FILES: [&str; 7] = [
    "project",
    "local",
    "user",
    "plugin",
    "managed",
    "enterprise",
    "claudeai",
];

fn is_from_settings(call: &ToolCall) -> bool {
    let server = told(call).and_then(|told| told.member("mcpServer"));
    let source = server.and_then(|server| server.member("source")?.word());
    source.is_some_and(|source| SETTINGS_FILES.contains(&source.as_str()))
}

fn offered_tool(request: &PermissionRequest) -> Option<String> {
    let options = request.options.iter().flatten();
    let changes = options.filter_map(|option| {
        let permission = option.meta.as_ref()?.member("permission")?;
        permission.member("changes")
    });
    let targets = changes.flat_map(|changes| changes.rows());
    let targets = targets.filter_map(|change| change.member("targets"));
    let mut targets = targets.flat_map(|targets| targets.rows());
    targets.find_map(|target| {
        let is_tool = target.member("type")?.word()? == "tool";
        target.member("toolName")?.word().filter(|_| is_tool)
    })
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
    let used_fraction = window.member("utilization")?.number()?.as_f64()?;
    let resets_at = window.member("resetsAt")?.number()?.as_i64()?;
    let is_plain =
        (0.0..=10.0).contains(&used_fraction) && (1..100_000_000_000).contains(&resets_at);
    Some(LimitUse {
        used_fraction: Fraction::of(used_fraction).filter(|_| is_plain)?,
        resets_at: Moment::at_epoch_ms(resets_at * 1000)?,
    })
}

fn told_work(told: &Unknown) -> Option<ToldWork> {
    if told.method != "_claude/sdkMessage" {
        return None;
    }
    let params: Value = told.params.parse().ok()?;
    let message = params.get("message")?;
    let word_of = |name: &str| message.get(name).and_then(Value::as_str);
    if word_of("type") != Some("system") {
        return None;
    }
    let word = match word_of("subtype")? {
        "session_state_changed" if word_of("state") == Some("idle") => WorkWord::Rests,
        "session_state_changed" => WorkWord::Works,
        "background_tasks_changed" => {
            let tasks = message.get("tasks")?.as_array()?.iter();
            let words = tasks.map(|task| task.get("description").and_then(Value::as_str));
            WorkWord::WaitsFor(
                words
                    .map(|word| word.unwrap_or_default().to_string())
                    .collect(),
            )
        }
        _ => return None,
    };
    Some(ToldWork {
        session: SessionId::new(params.get("sessionId")?.as_str()?),
        word,
    })
}
