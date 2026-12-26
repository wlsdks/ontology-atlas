//! How Codex is called for a run whose rules Atlas names.

use agent_talk::TurnLimit;
use agent_talk::program::{Attaches, FilesOfRun, Mode, RULED_FOLDER, RuledWords, Settings, Tools};

/// `None` where its options cannot hold it to that: it reads the person's settings whatever it is told, it
/// always has its shell, its instructions would take the place of the person's own, and a limit is held by a
/// sandbox that is not picked here yet. No option keeps it from taking up what a message names, as a skill.
pub(super) fn ruled_call(run: &RuledWords<'_>) -> Option<String> {
    let FilesOfRun {
        settings,
        servers,
        instructions: None,
    } = run.files
    else {
        return None;
    };
    let is_held = run.settings == Settings::ThePersons
        && run.tools == Tools::TheUsual
        && run.attaches == Attaches::WhatIsNamed
        && run.limit == TurnLimit::Follows;
    if !is_held {
        return None;
    }
    let mut call = format!("'/usr/bin/env' 'codex'{}", run.starts);
    call.push_str(match run.mode {
        Mode::ThePersons => "",
        Mode::Asks => " --sandbox read-only --ask-for-approval on-request",
        Mode::AcceptsEdits => " --sandbox workspace-write --ask-for-approval on-request",
        Mode::Plans => " --sandbox read-only --ask-for-approval never",
        Mode::Auto => " --approve-for-me",
    });
    if let Some(model) = run.model {
        call.push_str(&format!(" --model '{}'", model.as_str()));
    }
    for file in [settings, servers] {
        call.push_str(&format!(
            r#" --config="$(/bin/cat "${RULED_FOLDER}/{file}")""#
        ));
    }
    Some(call)
}
