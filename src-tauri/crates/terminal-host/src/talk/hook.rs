//! The line the agent runs for each report, as what one run is handed names it.

use std::path::Path;

use agent_talk::program::{HookLine, HookWay, IsJudged, TalkProgram};
use serde_json::{Map, Value};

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

/// First `says`, `asks` or `judges` and the time, a line; then what the agent wrote; then a zero byte, without
/// which a report was cut off. A part goes out only once there is room for it, within a second, so
/// the agent goes on beside an Atlas that hangs. It goes to the folder first, as `zsocket` finds no
/// name with a Korean letter in it. It prints nothing but an answer, as the program would hand that to
/// its model, and ends well whatever happens, or the person would be told of a hook that failed. One that
/// gives up reads its input to the end first, or the agent would write into a closed pipe. A name of the
/// environment that a module would set keeps that module from loading, so those are unset.
///
/// A program may draw the question of an agent beside the conversation only once every hook of it ended,
/// so that one is told and never waited for. The name it is known by may stand in what a tool is given
/// too, and then the question is on the terminal alone.
///
/// One that `judges` holds its call back wherever Atlas does not answer, as long as the file of the limits is
/// there: until the folder was looked at, it counts as there. It says back that it read the answer, since one
/// that gave up before lets its call go. It may be told what a report says of an agent that asks nobody by
/// itself: such a call is held back as well where Atlas does not answer, whatever the limits.
const HOOK: &str = r#"exec 2>/dev/null; trap '' PIPE; unset EPOCHREALTIME EPOCHSECONDS epochtime sysparams errnos
atlas_look() { [[ -z $atlas_unasked || $1 = *"$atlas_unasked"* ]] || atlas_held=0; atlas_unasked= }
atlas_quit() { [[ -n $atlas_unasked ]] && atlas_look "$(/bin/cat)"; (( atlas_held )) && print -r -- "$atlas_refusal"; exec /bin/cat >/dev/null }
atlas_miss() { print -r -- $atlas_at >>not-heard; atlas_quit }
atlas_way=$2; atlas_refusal=$3; atlas_held=0; [[ $atlas_way = judges ]] && atlas_held=1; [[ -n $1 ]] && cd -q -- "$1" || atlas_quit; if [[ -e limit ]]; then atlas_unasked=; else atlas_unasked=$4; [[ -n $4 ]] || atlas_held=0; fi; atlas_clock='%D{%s.%6.}'; atlas_at=${(%)atlas_clock}
zmodload zsh/datetime zsh/net/socket zsh/system zsh/zselect || atlas_miss; atlas_at=$EPOCHREALTIME
atlas_put() { zselect -t 100 -w $atlas_to && syswrite -o $atlas_to -- "$1" || atlas_miss }
atlas_parts=(); if [[ $atlas_way = asks || -n $atlas_unasked ]]; then
while sysread -s 65536 atlas_part; do atlas_parts+=("$atlas_part"); done
case $atlas_way${(j::)atlas_parts} in (asks*'"agent_id":'*) atlas_way=says ;; esac; atlas_look "${(j::)atlas_parts}"; fi
zsocket talk || atlas_miss; atlas_to=$REPLY; atlas_put "$atlas_way $atlas_at"$'\n'
setopt no_multibyte; for atlas_part in "${atlas_parts[@]}"; do while [[ -n $atlas_part ]]; do
atlas_put "${atlas_part[1,2048]}"; atlas_part=${atlas_part[2049,-1]}; done; done
while sysread -s 2048 atlas_part; do atlas_put "$atlas_part"; done; atlas_put $'\0'
if [[ $atlas_way = judges ]]; then IFS= read -r -t 5 -u $atlas_to atlas_answer || atlas_quit
syswrite -o $atlas_to -- +
case $atlas_answer in (-) ;; ('{'*'}') print -r -- "$atlas_answer" ;; (*) atlas_quit ;; esac; exit 0; fi
[[ $atlas_way = asks ]] && IFS= read -r -u $atlas_to atlas_answer && print -r -- "$atlas_answer"; exit 0"#;

/// What a call is refused with whose hook hears nothing of Atlas.
const NOT_ANSWERED: &str =
    "Atlas did not answer, and the limit the person set may forbid this. It was not done.";

const fn word(way: HookWay) -> &'static str {
    match way {
        HookWay::Says => "says",
        HookWay::Asks => "asks",
        HookWay::Judges => "judges",
    }
}

/// How the program declares them. None for a folder whose name is no text.
pub(super) fn hooks(
    program: &dyn TalkProgram,
    folder: &Path,
    judged: IsJudged,
) -> Option<Map<String, Value>> {
    let folder = folder.to_str()?;
    let refusal = program.refuses_a_call(NOT_ANSWERED);
    let line = |way| HookLine {
        shell: SHELL,
        script: HOOK,
        folder: folder.to_owned(),
        way: word(way),
        refusal: refusal.clone(),
    };
    Some(program.hooks(&line, judged))
}

#[cfg(test)]
#[path = "hook_tests.rs"]
mod tests;
