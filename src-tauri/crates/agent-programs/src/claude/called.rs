//! How Claude Code is called for a run whose rules Atlas names.

use agent_talk::program::{Attaches, FilesOfRun, Mode, RULED_FOLDER, RuledWords, Settings, Tools};

const CLAUDE: &str = "'/usr/bin/env' 'claude'";
const CLAUDE_ATTACHING_NOTHING: &str = "'/usr/bin/env' CLAUDE_CODE_DISABLE_ATTACHMENTS=1 'claude'";
/// Without a tool it answers from the message alone and leaves nothing behind: it opens no file that an
/// `@path` in the message names, reads no notes for the agent, and writes no record of what was said.
const CLAUDE_ALONE: &str = "'/usr/bin/env' CLAUDE_CODE_DISABLE_ATTACHMENTS=1 CLAUDE_CODE_DISABLE_CLAUDE_MDS=1 CLAUDE_CODE_SKIP_PROMPT_HISTORY=1 'claude'";

/// The settings come last, so that no list of another option takes in what follows.
pub(super) fn ruled_call(run: &RuledWords<'_>) -> String {
    let mut call = match (run.tools, run.attaches) {
        (Tools::TheUsual, Attaches::WhatIsNamed) => CLAUDE,
        (Tools::TheUsual, Attaches::Nothing) => CLAUDE_ATTACHING_NOTHING,
        (Tools::None, _) => CLAUDE_ALONE,
    }
    .to_owned();
    call.push_str(run.starts);
    call.push_str(match run.mode {
        Mode::ThePersons => "",
        Mode::Asks => " --permission-mode default",
        Mode::AcceptsEdits => " --permission-mode acceptEdits",
        Mode::Plans => " --permission-mode plan",
        Mode::Auto => " --permission-mode auto",
        Mode::DeniesWhatWouldAsk => " --permission-mode dontAsk",
        Mode::BypassesPermissions => " --permission-mode bypassPermissions",
    });
    if let Some(model) = run.model {
        call.push_str(&format!(" --model '{}'", model.as_str()));
    }
    if run.settings == Settings::TheRulesAlone {
        call.push_str(r#" --setting-sources """#);
    }
    if run.tools == Tools::None {
        call.push_str(r#" --tools "" --strict-mcp-config --disable-slash-commands --disallowedTools "mcp__*""#);
    }
    if let Some(instructions) = run.files.instructions {
        call.push_str(&format!(
            r#" --append-system-prompt-file "${RULED_FOLDER}/{instructions}""#
        ));
    }
    let FilesOfRun {
        settings, servers, ..
    } = run.files;
    call.push_str(&format!(
        r#" --mcp-config "${RULED_FOLDER}/{servers}" --settings="${RULED_FOLDER}/{settings}""#
    ));
    call
}
