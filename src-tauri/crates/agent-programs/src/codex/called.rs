//! How Codex is called for a run whose rules Atlas names.

use agent_talk::TurnLimit;
use agent_talk::program::{Attaches, FilesOfRun, Mode, RULED_FOLDER, RuledWords, Settings, Tools};

const READS_ONLY: &str = " --sandbox read-only --ask-for-approval never";
/// Their settings may have a model answer in their place.
const ASKS_THE_PERSON: &str =
    r#" --sandbox read-only --ask-for-approval on-request --config='approvals_reviewer="user"'"#;
const ACCEPTS_EDITS: &str = r#" --sandbox workspace-write --ask-for-approval on-request --config='approvals_reviewer="user"'"#;

/// `None` where its options cannot hold it to that: it reads the person's settings whatever it is told, it
/// always has its shell, and its instructions would take the place of the person's own. No option keeps it from taking up what a message names, as a skill.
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
        && run.attaches == Attaches::WhatIsNamed;
    if !is_held {
        return None;
    }
    let mut call = format!("'/usr/bin/env' 'codex'{}", run.starts);
    call.push_str(match (run.limit, run.mode) {
        (TurnLimit::ReadsOnly, _) | (_, Mode::Plans) => READS_ONLY,
        // Codex has no mode of the last two, so each asks.
        (TurnLimit::AsksEachWrite, _)
        | (_, Mode::Asks | Mode::DeniesWhatWouldAsk | Mode::BypassesPermissions) => ASKS_THE_PERSON,
        (TurnLimit::Follows, Mode::ThePersons) => "",
        (TurnLimit::Follows, Mode::AcceptsEdits) => ACCEPTS_EDITS,
        (TurnLimit::Follows, Mode::Auto) => " --approve-for-me",
    });
    if let Some(model) = run.model {
        call.push_str(&format!(" --model '{}'", model.as_str()));
    }
    for file in [settings, servers] {
        call.push_str(&format!(
            r#" --config="$(/bin/cat "${RULED_FOLDER}/{file}")""#
        ));
    }
    // Its sandbox holds no server, so the tools of ours that write ask as well. It stands behind the servers,
    // since Codex takes these in order and a whole table takes the place of what stood.
    if let Some(server) = run.atlas_server.filter(|_| run.limit > TurnLimit::Follows) {
        let is_plain = |letter: char| letter.is_ascii_alphanumeric() || matches!(letter, '-' | '_');
        if !server.chars().all(is_plain) {
            return None;
        }
        call.push_str(&format!(
            r#" --config='mcp_servers.{server}.default_tools_approval_mode="writes"'"#
        ));
    }
    Some(call)
}
