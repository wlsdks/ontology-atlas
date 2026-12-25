//! What the control tower is told of the Claude Code sessions with no page asking: for each settings
//! folder, every session of its list with its process, folder and state. It is the same program run
//! the same way under the same switch, beside the pages' own reads, whose held list it leaves alone.
//! No name, session id or session file is read for it.

use std::cell::RefCell;
use std::path::{Path, PathBuf};
use std::time::Instant;

use control_tower::Doing;
use tower_watch::{NotAsked, ToldHome, ToldSession};

use super::parse::{SessionState, session_state};
use super::{
    READ_DEADLINE, ReadBounds, call, config_homes, list_is_on, listed_across, normalize,
    switch_is_told,
};

/// Asks for the list of every settings folder now. Nothing is run unless the person has the read of
/// the list on.
pub(crate) fn every_home(working_folder: &Path) -> Result<Vec<ToldHome>, NotAsked> {
    may_ask()?;
    let settings = config_homes();
    let place = crate::home::home_folder();
    let place = place.and_then(|home| Some((call::installed_program(&home)?, home)));
    let Some((program, home)) = place else {
        // The program lies where we do not look. What a session left there is not read then, and a
        // folder that holds nothing of one has nobody.
        let unlisted = |settings: PathBuf| ToldHome {
            sessions: holds_nobody(&settings).then(Vec::new),
            settings,
        };
        return Ok(settings.into_iter().map(unlisted).collect());
    };
    let default_home = home.join(".claude");
    let bounds = ReadBounds {
        deadline: Instant::now() + READ_DEADLINE,
        switched_off: &|| !list_is_on(),
    };
    let printed: RefCell<Vec<(PathBuf, Vec<ToldSession>)>> = RefCell::default();
    let list = listed_across(&settings, false, &bounds, |folder, time_limit| {
        let config_dir = (folder != default_home).then_some(folder);
        let command = call::list_command(&program, &home, config_dir, working_folder);
        let output = call::run_capped(command, time_limit, call::OUTPUT_CAP_BYTES)?;
        let sessions = std::str::from_utf8(&output).ok().and_then(told_sessions);
        printed
            .borrow_mut()
            .extend(sessions.map(|sessions| (folder.to_path_buf(), sessions)));
        Ok(output)
    });
    may_ask()?;
    let mut printed = printed.into_inner();
    let told = settings.into_iter().map(|settings| {
        let was_asked = list.homes.iter().any(|read| read.home == settings);
        let at = printed.iter().position(|(folder, _)| *folder == settings);
        let sessions = match at {
            Some(at) => Some(printed.swap_remove(at).1),
            // Nothing was asked where no session left a file, so nobody runs there; and nothing past
            // the most folders that are asked, which says nothing of who does.
            None => (!was_asked && holds_nobody(&settings)).then(Vec::new),
        };
        ToldHome { settings, sessions }
    });
    Ok(told.collect())
}

/// Whether the person has the read of the lists on. Never waits.
pub(crate) fn may_ask() -> Result<(), NotAsked> {
    if list_is_on() {
        Ok(())
    } else if switch_is_told() {
        Err(NotAsked::SwitchedOff)
    } else {
        Err(NotAsked::NotToldYet)
    }
}

fn holds_nobody(settings: &Path) -> bool {
    super::holds_session_files(settings) == Ok(false)
}

/// Every session of a printed list that still runs, one in unknown words included; `None` when the
/// text is not a list, or an entry does not even say which process and folder it is.
fn told_sessions(text: &str) -> Option<Vec<ToldSession>> {
    use serde_json::Value;

    let entries: Vec<Value> = serde_json::from_str(text).ok()?;
    let word = |entry: &Value, field: &str| entry.get(field)?.as_str().map(str::to_string);
    let mut told = Vec::new();
    for entry in &entries {
        let (status, state) = (word(entry, "status"), word(entry, "state"));
        // A process number alone tells one that runs from a background session kept for its result.
        let has_no_process = entry.get("pid").is_none_or(Value::is_null);
        match state.as_deref() {
            Some("stopped") => continue,
            Some("done" | "failed") if has_no_process => continue,
            _ => {}
        }
        let waiting_for = word(entry, "waitingFor");
        let said = session_state(status.as_deref(), waiting_for.as_deref(), state.as_deref());
        told.push(ToldSession {
            process: u32::try_from(entry.get("pid")?.as_u64()?).ok()?,
            started_at_ms: entry.get("startedAt")?.as_i64()?,
            folder: normalize(&word(entry, "cwd")?),
            doing: doing_of(said),
            is_in_background: word(entry, "kind").as_deref() == Some("background"),
        });
    }
    Some(told)
}

const fn doing_of(said: Option<SessionState>) -> Doing {
    match said {
        Some(SessionState::WaitingApproval) => Doing::WaitsForLeave,
        Some(SessionState::WaitingAnswer) => Doing::WaitsForAnswer,
        Some(SessionState::Working) => Doing::Works,
        Some(SessionState::Replied) => Doing::Replied,
        Some(SessionState::Failed) => Doing::Failed,
        None => Doing::Unclear,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn states(text: &str) -> Option<Vec<(u32, Doing)>> {
        let told = told_sessions(text)?;
        Some(told.iter().map(|told| (told.process, told.doing)).collect())
    }

    #[test]
    fn a_session_in_words_we_do_not_know_is_told_and_not_left_out() {
        let of = |words: &str| {
            format!(
                r#"[{{"pid":7,"cwd":"/code/shop","startedAt":1,"kind":"interactive",{words}}}]"#
            )
        };
        for (words, state) in [
            (
                r#""status":"waiting","waitingFor":"permission prompt""#,
                Doing::WaitsForLeave,
            ),
            (r#""status":"busy""#, Doing::Works),
            (r#""status":"busy","newField":1"#, Doing::Works),
            (r#""status":"waiting""#, Doing::Unclear),
            (
                r#""status":"waiting","waitingFor":"a new reason""#,
                Doing::Unclear,
            ),
            (r#""status":"paused""#, Doing::Unclear),
        ] {
            assert_eq!(states(&of(words)), Some(vec![(7, state)]), "{words}");
        }
    }

    #[test]
    fn a_session_with_no_terminal_is_told_as_one_in_the_background() {
        let of = |kind: &str| {
            let told = told_sessions(&format!(
                r#"[{{"pid":7,"cwd":"/code","startedAt":1,"kind":"{kind}","state":"blocked"}}]"#
            ));
            told.expect("a list")[0].is_in_background
        };
        assert!(of("background"));
        assert!(!of("interactive"));
    }

    #[test]
    fn a_session_that_runs_no_more_is_left_out() {
        let text = r#"[{"cwd":"/code","startedAt":1,"state":"done"},
            {"pid":null,"cwd":"/code","startedAt":1,"state":"failed"},
            {"pid":8,"cwd":"/code","startedAt":1,"state":"stopped"}]"#;
        assert_eq!(states(text), Some(vec![]));
    }

    #[test]
    fn a_list_that_does_not_say_which_session_runs_where_is_no_list() {
        for text in [
            "",
            "{}",
            r#"[{"pid":7,"startedAt":1,"status":"busy"}]"#,
            r#"[{"cwd":"/code","startedAt":1,"status":"waiting"}]"#,
            r#"[{"pid":"7","cwd":"/code","startedAt":1,"status":"busy"}]"#,
        ] {
            assert_eq!(states(text), None, "{text}");
        }
    }
}
