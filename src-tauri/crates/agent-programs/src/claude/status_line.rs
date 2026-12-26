//! The status line of a run: it takes the four figures of how much of a plan is used and then runs the
//! person's own on the same data, so only the command is Atlas's.

use std::path::Path;

use agent_talk::program::StatusLineOf;
use serde_json::json;

use super::composed_folder::composed;

/// Reads the data in the shell itself, as a program for each figure would run several times a second.
/// A `"` inside a text of the data has a `\` before it, so none of these names is found in one.
///
/// The person's line gets the data first, to the last byte, and never waits. A line that reads none of it
/// ends that `printf`, in a shell of its own: this one would write what is left into the figures. Each figure is cut to digits and a point. They
/// are written when they are new, or when the conversation grew since: a line that is drawn again and
/// again without an answer must not make them look fresh. Nothing is written of a conversation outside the
/// account's folder: the person's shell opened another account than Atlas shows.
const TAKES: &str = r#"exec 2>/dev/null; atlas_data=$(/bin/cat; echo .); atlas_data=${atlas_data%.}; (printf '%s' "$atlas_data"); umask 077
atlas_figure() { atlas_part=${atlas_data#*"\"$1\":{"}; [ "$atlas_part" != "$atlas_data" ] || atlas_part=; atlas_part=${atlas_part%%\}*}; atlas_one=${atlas_part#*"\"$2\":"}; [ "$atlas_one" != "$atlas_part" ] || atlas_one=; atlas_one=${atlas_one%%[!0-9.]*}; atlas_new="$atlas_new ${atlas_one:--}"; }
case $atlas_data in
*'"rate_limits":{'*) atlas_new=figures; atlas_figure five_hour used_percentage; atlas_figure five_hour resets_at; atlas_figure seven_day used_percentage; atlas_figure seven_day resets_at ;;
*'"total_api_duration_ms":0,'*) atlas_new=waiting ;;
*) atlas_new=none ;;
esac
case $atlas_data in *"\"transcript_path\":\"$atlas_in/projects/"*) ;; *) exit ;; esac
atlas_talk=${atlas_data#*'"transcript_path":"'}; atlas_talk=${atlas_talk%%'"'*}
atlas_old=; IFS= read -r atlas_old < "$atlas_to"
if [ "$atlas_new" != "$atlas_old" ] || [ ! -e "$atlas_talk" ] || [ "$atlas_talk" -nt "$atlas_to" ]; then printf '%s\n' "$atlas_new" > "$atlas_to"; fi"#;

/// The two stand in a pipeline, so the person's command is read by the shell Claude Code gives it, with
/// the data on its input, and its status is the line's. A command that shell cannot read fails alone.
pub(super) fn command(of: &StatusLineOf<'_>) -> Option<String> {
    let StatusLineOf {
        figures,
        account,
        home,
        own,
    } = of;
    let account = account.map_or_else(|| home.join(".claude"), Path::to_path_buf);
    let quoted = |text: &str| format!("'{}'", text.replace('\'', r"'\''"));
    let figures = quoted(figures.to_str()?);
    // As it stands within the data, without the two quotes around it.
    let account = json!(composed(&account)?).to_string();
    let account = quoted(account.strip_prefix('"')?.strip_suffix('"')?);
    let own = quoted(own.unwrap_or(":"));
    Some(format!(
        "{{ atlas_to={figures}; atlas_in={account}; {TAKES}\n}} | eval {own}"
    ))
}
