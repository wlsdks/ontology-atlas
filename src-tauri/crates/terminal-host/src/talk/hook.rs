//! The line Claude Code runs for each report, as the settings file of one run names it.

use std::path::Path;

use serde_json::{Map, Value, json};

/// In the folder of the terminal's own, which only this account can open.
pub(super) const SOCKET: &str = "talk";
/// The times of the reports that did not reach Atlas, one a line.
pub(super) const NOT_HEARD: &str = "not-heard";
/// Is there while a tool may be held back.
pub(super) const LIMIT: &str = "limit";
/// What a hook is answered that has nothing to say of a call.
pub(super) const NOTHING_TO_SAY: &str = "-";
/// It speaks to a socket itself, so a report starts one program.
pub(super) const SHELL: &str = "/bin/zsh";

const TOLD: [&str; 12] = [
    "SessionStart",
    "UserPromptSubmit",
    "MessageDisplay",
    "PreToolUse",
    "PostToolUse",
    "PostToolUseFailure",
    "PermissionDenied",
    "Notification",
    "Stop",
    "StopFailure",
    "Interrupt",
    "SessionEnd",
];
/// Claude Code waits for a report, and ends one of an Atlas that hangs after so many seconds.
const TELLS_FOR: u64 = 5;
/// The longest of these is how long Claude Code may take to quit.
const ENDS_FOR: u64 = 1;
/// The hook gives up on Atlas after half of it, and then says so itself.
const JUDGES_FOR: u64 = 10;
/// Claude Code would end one that waits after ten minutes, and the person may be away for longer.
const ASKS_FOR: u64 = 24 * 60 * 60;

/// Whether each call waits until Atlas judged it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum IsJudged {
    Yes,
    No,
}

/// First `says`, `asks` or `judges` and the time, a line; then what Claude Code wrote; then a zero byte, without
/// which a report was cut off. A part goes out only once there is room for it, within a second, so
/// Claude Code goes on beside an Atlas that hangs. It goes to the folder first, as `zsocket` finds no
/// name with a Korean letter in it. It prints nothing but an answer, as Claude Code would hand that to
/// Claude, and ends well whatever happens, or the person would be told of a hook that failed. One that
/// gives up reads its input to the end first, or Claude Code would write into a closed pipe. A name of the
/// environment that a module would set keeps that module from loading, so those are unset.
///
/// Claude Code draws the question of an agent beside the conversation only once every hook of it ended,
/// so that one is told and never waited for. The name it is known by may stand in what a tool is given
/// too, and then the question is on the terminal alone.
///
/// One that `judges` holds its call back wherever Atlas does not answer, as long as the file of the limits is
/// there: until the folder was looked at, it counts as there. It says back that it read the answer, since one
/// that gave up before lets its call go.
const HOOK: &str = r#"exec 2>/dev/null; trap '' PIPE; unset EPOCHREALTIME EPOCHSECONDS epochtime sysparams errnos
atlas_quit() { (( atlas_held )) && print -r -- '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"Atlas did not answer, and the limit the person set may forbid this. It was not done."}}'; exec /bin/cat >/dev/null }
atlas_miss() { print -r -- $atlas_at >>not-heard; atlas_quit }
atlas_way=$2; atlas_held=0; [[ $atlas_way = judges ]] && atlas_held=1; cd -q -- "$1" || atlas_quit; [[ -e limit ]] || atlas_held=0; atlas_clock='%D{%s.%6.}'; atlas_at=${(%)atlas_clock}
zmodload zsh/datetime zsh/net/socket zsh/system zsh/zselect || atlas_miss; atlas_at=$EPOCHREALTIME
atlas_put() { zselect -t 100 -w $atlas_to && syswrite -o $atlas_to -- "$1" || atlas_miss }
atlas_parts=(); if [[ $atlas_way = asks ]]; then
while sysread -s 65536 atlas_part; do atlas_parts+=("$atlas_part"); done
case ${(j::)atlas_parts} in (*'"agent_id":'*) atlas_way=says ;; esac; fi
zsocket talk || atlas_miss; atlas_to=$REPLY; atlas_put "$atlas_way $atlas_at"$'\n'
setopt no_multibyte; for atlas_part in "${atlas_parts[@]}"; do while [[ -n $atlas_part ]]; do
atlas_put "${atlas_part[1,2048]}"; atlas_part=${atlas_part[2049,-1]}; done; done
while sysread -s 2048 atlas_part; do atlas_put "$atlas_part"; done; atlas_put $'\0'
if [[ $atlas_way = judges ]]; then IFS= read -r -t 5 -u $atlas_to atlas_answer || atlas_quit
syswrite -o $atlas_to -- +
case $atlas_answer in (-) ;; ('{'*'}') print -r -- "$atlas_answer" ;; (*) atlas_quit ;; esac; exit 0; fi
[[ $atlas_way = asks ]] && IFS= read -r -u $atlas_to atlas_answer && print -r -- "$atlas_answer"; exit 0"#;

/// The entries of the settings file. None for a folder whose name is no text.
pub(super) fn hooks(folder: &Path, judged: IsJudged) -> Option<Map<String, Value>> {
    let folder = folder.to_str()?;
    let entry = |way: &str, limit: u64| {
        // Without a matcher: one that names a tool would change how Claude Code plans.
        json!([{ "hooks": [{
            "type": "command",
            "command": SHELL,
            "args": ["-fc", HOOK, "atlas", folder, way],
            "timeout": limit,
        }] }])
    };
    let told = TOLD.map(|name| {
        let limit = if name == "SessionEnd" {
            ENDS_FOR
        } else {
            TELLS_FOR
        };
        let is_judged = judged == IsJudged::Yes && name == "PreToolUse";
        let entry = if is_judged {
            let mut entry = entry("judges", JUDGES_FOR);
            if let Some(hook) = entry
                .pointer_mut("/0/hooks/0")
                .and_then(Value::as_object_mut)
            {
                hook.insert("onFailure".into(), "block".into());
            }
            entry
        } else {
            entry("says", limit)
        };
        (name.to_owned(), entry)
    });
    let asked = ("PermissionRequest".to_owned(), entry("asks", ASKS_FOR));
    Some(told.into_iter().chain([asked]).collect())
}
