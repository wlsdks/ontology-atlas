//! The line the agent runs for each report, as what one run is handed names it.

use std::io;
use std::path::{Path, PathBuf};

use agent_talk::program::{HookLine, HookWay, IsJudged, ReportsBy, TalkProgram};
#[cfg(unix)]
pub(super) use hook_relay::SOCKET;
pub(super) use hook_relay::{NOT_HEARD, NOTHING_TO_SAY};
use machine_calls::bundled_server::{is_built, resolve_bundled_binary};
use serde_json::{Map, Value};

/// It speaks to a socket itself, so a report starts one program.
#[cfg(unix)]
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
#[cfg(unix)]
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

/// What this computer has to carry a report.
#[derive(Clone)]
pub(crate) struct Reporter(ReportsBy);

impl Reporter {
    #[cfg(all(test, unix))]
    pub(crate) fn here() -> Self {
        Self::of_this_system(None).expect("a way to report")
    }

    /// `ours` in the place of the program that lies beside the app. An error where a hook could not start,
    /// which would be told to the person as one that failed.
    pub(crate) fn of_this_system(ours: Option<PathBuf>) -> io::Result<Self> {
        if let Some(ours) = ours {
            return Self::of_atlas(ours);
        }
        let beside_the_app = || resolve_bundled_binary().map_err(io::Error::other);
        #[cfg(unix)]
        return Self::where_the_shell_is(Path::new(SHELL), beside_the_app);
        #[cfg(windows)]
        return Self::of_atlas(beside_the_app()?);
    }

    /// Many a Linux has no zsh. On macOS one is part of the system.
    #[cfg(unix)]
    fn where_the_shell_is(
        shell: &Path,
        beside_the_app: impl FnOnce() -> io::Result<PathBuf>,
    ) -> io::Result<Self> {
        match std::fs::metadata(shell) {
            Ok(_) => Ok(Self(ReportsBy::AShell {
                shell: SHELL,
                script: HOOK,
            })),
            Err(gone) if cfg!(target_os = "macos") => Err(gone),
            Err(_) => Self::of_atlas(beside_the_app()?),
        }
    }

    fn of_atlas(program: PathBuf) -> io::Result<Self> {
        if !is_built(&program) {
            return Err(io::ErrorKind::NotFound.into());
        }
        let program = program.into_os_string().into_string();
        Ok(Self(ReportsBy::OfAtlas {
            program: program.map_err(|_| io::ErrorKind::InvalidFilename)?,
            option: hook_relay::WITH_ITS_FOLDER,
            option_of_the_run: hook_relay::IN_THE_FOLDER_NAMED,
            in_plain_letters: hook_relay::in_plain_letters,
        }))
    }

    /// The program that the text of a hook names by a variable, since that text may not change with its place.
    pub(crate) fn program(&self) -> Option<&str> {
        match &self.0 {
            ReportsBy::OfAtlas { program, .. } => Some(program),
            ReportsBy::AShell { .. } => None,
        }
    }
}

/// How the program declares them. None for a folder whose name is no text.
pub(super) fn hooks(
    program: &dyn TalkProgram,
    Reporter(by): &Reporter,
    folder: &Path,
    judged: IsJudged,
) -> Option<Map<String, Value>> {
    let folder = folder.to_str()?;
    let refusal = match judged {
        IsJudged::WaitsAlone => String::new(),
        IsJudged::Yes | IsJudged::No => program.refuses_a_call(NOT_ANSWERED),
    };
    let line = |way| HookLine {
        by: by.clone(),
        folder: folder.to_owned(),
        way: word(way),
        refusal: refusal.clone(),
    };
    Some(program.hooks(&line, judged))
}

#[cfg(test)]
#[cfg(unix)]
#[path = "hook_tests.rs"]
mod tests;
