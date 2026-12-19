//! Claude Code's documented rule for each named setting, applied to one settings folder: the
//! organisation's managed file, this repository's Local and Project files, and the folder's own User
//! file. Rules as read on 2026-12-20 at code.claude.com/docs/en/ (`settings`, `settings-reference`,
//! `permission-modes`, `cross-session-messaging`); `docs/specs/2026-12-20-harness-guardrail-rows.md`
//! › Rules holds the table each function encodes.

use super::fields::{Inbound, Mode, Named, SkipFields};
use crate::harness_scopes::paths::Scope;
use serde::Serialize;

/// One file as a rule sees it. `fields` is `None` when the file is missing or could not be read.
#[derive(Clone, Copy)]
pub(crate) struct Slot<'a> {
    pub file_id: &'a str,
    pub scope: Scope,
    pub fields: Option<&'a SkipFields>,
}

/// One settings folder's files, highest precedence first: managed, Local, Project, User.
pub(crate) struct Folder<'a> {
    pub slots: Vec<Slot<'a>>,
    /// Git does not track the Local file (or the folder is outside Git).
    pub local_untracked: bool,
}

impl<'a> Folder<'a> {
    fn of(&self, scope: Scope) -> Option<&Slot<'a>> {
        self.slots.iter().find(|slot| slot.scope == scope)
    }

    fn in_order(&self, scopes: &[Scope]) -> impl Iterator<Item = &Slot<'a>> {
        scopes.iter().filter_map(|scope| self.of(*scope))
    }
}

pub(crate) const PRECEDENCE: &[Scope] =
    &[Scope::Managed, Scope::Local, Scope::Project, Scope::User];
/// The sources Claude Code trusts for `crossSessionInbound`, in order (`--settings` sits between).
pub(crate) const INBOUND_TRUSTED: &[Scope] = &[Scope::Managed, Scope::User];

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Source {
    pub scope: Scope,
    pub file_id: String,
}

impl Source {
    fn of(slot: &Slot) -> Self {
        Self {
            scope: slot.scope,
            file_id: slot.file_id.to_string(),
        }
    }
}

/// Why a file's value does not decide the row.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Ignored {
    /// `auto` or `bypassPermissions` outside User and managed.
    ProjectMode,
    /// A repository's `crossSessionInbound` that is not stricter than the trusted one.
    NotStricter,
    /// A key Claude Code does not read from this repository's shared file.
    ProjectFile,
}

/// What the host does with a value it does not know.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum UnknownMeaning {
    Held,
    Refused,
    Other,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Mark {
    pub file_id: String,
    pub ignored: Option<Ignored>,
    pub unknown: Option<UnknownMeaning>,
}

/// The bypass-permissions warning (`skipDangerousModePermissionPrompt`), shown beside the mode.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BypassWarning {
    /// The first file in precedence order that skips it; `None` when it is shown.
    pub skipped_by: Option<Source>,
}

/// One row's answer for one settings folder.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Resolved {
    /// The row's own value word (`auto`, `noEffect`, `hold`, …).
    pub value: &'static str,
    /// No file decides it: the built-in default does.
    pub unset: bool,
    /// The capped text of an unknown value that decided it.
    pub unknown: Option<String>,
    /// `None` for the built-in default.
    pub source: Option<Source>,
    pub skips: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bypass_warning: Option<BypassWarning>,
    /// C5 only: what an untrusted folder reads, when it differs.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub untrusted: Option<&'static str>,
}

impl Resolved {
    fn new(value: &'static str, source: Option<Source>, skips: bool) -> Self {
        Self {
            value,
            unset: source.is_none(),
            unknown: None,
            source,
            skips,
            bypass_warning: None,
            untrusted: None,
        }
    }

    /// Same value from the same kind of source: what lets several folders show as one.
    pub(crate) fn agrees_with(&self, other: &Self) -> bool {
        self.value == other.value
            && self.unset == other.unset
            && self.unknown == other.unknown
            && self.source.as_ref().map(|source| source.scope)
                == other.source.as_ref().map(|source| source.scope)
    }
}

pub(crate) struct Answer {
    pub resolved: Resolved,
    pub marks: Vec<Mark>,
}

fn mark(slot: &Slot, ignored: Option<Ignored>, unknown: Option<UnknownMeaning>) -> Mark {
    Mark {
        file_id: slot.file_id.to_string(),
        ignored,
        unknown,
    }
}

fn mode_word(mode: Mode) -> &'static str {
    match mode {
        Mode::Manual => "manual",
        Mode::AcceptEdits => "acceptEdits",
        Mode::Plan => "plan",
        Mode::Auto => "auto",
        Mode::DontAsk => "dontAsk",
        Mode::BypassPermissions => "bypassPermissions",
    }
}

/// C1 `permissions.defaultMode`, with C2 beside it.
///
/// - managed > Local > Project > User (`settings`, "Settings precedence").
/// - `auto` and `bypassPermissions` take effect only from User or managed since v2.1.257; a
///   Project-only `bypassPermissions` gives Manual (`permission-modes`, "Which mode a session starts
///   in"). An ignored value leaves the lower files to decide, and Manual when none does.
/// - Unset: Auto, the terminal's built-in since v2.1.283.
/// - `disableAutoMode: "disable"` in any file, at the top level or under `permissions`, turns an
///   Auto start into Manual (`settings-reference`, `disableAutoMode`).
/// - An unknown word decides nothing; its line says so.
pub(crate) fn start_mode(folder: &Folder) -> Answer {
    let mut marks = Vec::new();
    let mut winner: Option<(Mode, Source)> = None;
    let mut ignored_by: Option<Source> = None;
    for slot in folder.in_order(PRECEDENCE) {
        match slot.fields.and_then(|fields| fields.default_mode.as_ref()) {
            None => {}
            Some(Named::Unknown(_)) => marks.push(mark(slot, None, Some(UnknownMeaning::Other))),
            Some(Named::Known(word)) => {
                let mode = Mode::from(*word);
                let restricted = matches!(mode, Mode::Auto | Mode::BypassPermissions)
                    && matches!(slot.scope, Scope::Local | Scope::Project);
                if restricted {
                    marks.push(mark(slot, Some(Ignored::ProjectMode), None));
                    ignored_by.get_or_insert_with(|| Source::of(slot));
                } else if winner.is_none() {
                    winner = Some((mode, Source::of(slot)));
                }
            }
        }
    }
    let (mode, source) = match (winner, ignored_by) {
        (Some((mode, source)), _) => (mode, Some(source)),
        (None, Some(source)) => (Mode::Manual, Some(source)),
        (None, None) => (Mode::Auto, None),
    };
    let disabled_by = folder
        .in_order(PRECEDENCE)
        .find(|slot| slot.fields.is_some_and(SkipFields::disables_auto));
    let (mode, source, unset) = match (mode, disabled_by) {
        (Mode::Auto, Some(slot)) => (Mode::Manual, Some(Source::of(slot)), false),
        (mode, _) => (mode, source.clone(), source.is_none()),
    };
    let skips = matches!(
        mode,
        Mode::Auto | Mode::AcceptEdits | Mode::BypassPermissions
    );
    let mut resolved = Resolved::new(mode_word(mode), source, skips);
    resolved.unset = unset;
    let (warning, warning_marks) = bypass_warning(folder);
    resolved.bypass_warning = Some(warning);
    marks.extend(warning_marks);
    Answer { resolved, marks }
}

/// C2 `skipDangerousModePermissionPrompt`: skipped when User, Local or managed says `true`;
/// `false` is the same as unset, and the Project file is not read for it (`settings-reference`).
fn bypass_warning(folder: &Folder) -> (BypassWarning, Vec<Mark>) {
    let mut marks = Vec::new();
    let mut skipped_by = None;
    for slot in folder.in_order(PRECEDENCE) {
        let Some(value) = slot.fields.and_then(|fields| fields.skip_bypass_prompt) else {
            continue;
        };
        if slot.scope == Scope::Project {
            marks.push(mark(slot, Some(Ignored::ProjectFile), None));
        } else if value && skipped_by.is_none() {
            skipped_by = Some(Source::of(slot));
        }
    }
    (BypassWarning { skipped_by }, marks)
}

fn first_set<'a, T: Copy>(
    folder: &'a Folder,
    read: impl Fn(&SkipFields) -> Option<T>,
) -> Option<(T, &'a Slot<'a>)> {
    folder
        .in_order(PRECEDENCE)
        .find_map(|slot| slot.fields.and_then(&read).map(|value| (value, slot)))
}

/// C4 `sandbox.autoAllowBashIfSandboxed`, read with `sandbox.enabled`: managed > Local > Project >
/// User for each key; unset is `false` since v2.1.324; it has effect only when the sandbox resolves
/// on (`settings-reference`, `sandbox`).
pub(crate) fn sandboxed_commands(folder: &Folder) -> Answer {
    let enabled = first_set(folder, |fields| fields.sandbox_enabled).is_some_and(|(on, _)| on);
    let resolved = match first_set(folder, |fields| fields.auto_allow_sandboxed) {
        Some((true, slot)) if enabled => Resolved::new("on", Some(Source::of(slot)), true),
        Some((true, slot)) => Resolved::new("noEffect", Some(Source::of(slot)), false),
        Some((false, slot)) => Resolved::new("off", Some(Source::of(slot)), false),
        None => Resolved::new("off", None, false),
    };
    Answer {
        resolved,
        marks: Vec::new(),
    }
}

/// C5 `enableAllProjectMcpServers`. In a trusted folder managed > Local > Project > User, so a
/// higher `false` wins. In an untrusted one a `true` in User, managed or an untracked Local file is
/// enough and Project is not read (`settings-reference`, `enableAllProjectMcpServers`). Atlas cannot
/// see trust: it answers the trusted reading and names the other when they differ.
pub(crate) fn project_mcp(folder: &Folder) -> Answer {
    let word = |on: bool| if on { "on" } else { "off" };
    let mut resolved = match first_set(folder, |fields| fields.project_mcp) {
        Some((on, slot)) => Resolved::new(word(on), Some(Source::of(slot)), on),
        None => Resolved::new("off", None, false),
    };
    let untrusted = folder
        .in_order(&[Scope::User, Scope::Managed, Scope::Local])
        .filter(|slot| slot.scope != Scope::Local || folder.local_untracked)
        .any(|slot| slot.fields.and_then(|fields| fields.project_mcp) == Some(true));
    resolved.untrusted = (word(untrusted) != resolved.value).then(|| word(untrusted));
    Answer {
        resolved,
        marks: Vec::new(),
    }
}

/// C6 `crossSessionInbound` (`cross-session-messaging`, "Control inbound messages").
///
/// - The trusted sources, managed then User: the first value found applies.
/// - A Project or Local value applies only when stricter (`accept` < `hold` < `refuse`); with no
///   trusted value, a Project or Local `hold` or `refuse` applies.
/// - An unknown value in User, Project or Local means `hold`, even over an `accept` above it; a
///   `refuse` elsewhere still wins. An unknown value in managed means `refuse`.
/// - Unset: delivered while the receiving session prompts for permissions.
pub(crate) fn inbound(folder: &Folder) -> Answer {
    let mut marks = Vec::new();
    // (value, source, unknown text), in the order ties are decided.
    let mut candidates: Vec<(Inbound, Source, Option<String>)> = Vec::new();
    let trusted = folder.in_order(INBOUND_TRUSTED).find_map(|slot| {
        slot.fields
            .and_then(|fields| fields.inbound.as_ref())
            .map(|value| (slot, value))
    });
    let base = trusted.map(|(slot, value)| match value {
        Named::Known(word) => (*word, None),
        Named::Unknown(text) if slot.scope == Scope::Managed => {
            marks.push(mark(slot, None, Some(UnknownMeaning::Refused)));
            (Inbound::Refuse, Some(text.clone()))
        }
        Named::Unknown(text) => {
            marks.push(mark(slot, None, Some(UnknownMeaning::Held)));
            (Inbound::Hold, Some(text.clone()))
        }
    });
    if let (Some((slot, _)), Some((value, text))) = (trusted, &base) {
        candidates.push((*value, Source::of(slot), text.clone()));
    }
    let floor = base.as_ref().map(|(value, _)| *value);
    for slot in folder.in_order(&[Scope::Local, Scope::Project, Scope::User]) {
        if trusted.is_some_and(|(winner, _)| winner.file_id == slot.file_id) {
            continue;
        }
        match slot.fields.and_then(|fields| fields.inbound.as_ref()) {
            None => {}
            Some(Named::Unknown(text)) => {
                marks.push(mark(slot, None, Some(UnknownMeaning::Held)));
                candidates.push((Inbound::Hold, Source::of(slot), Some(text.clone())));
            }
            // A User value below a managed one is simply not the first trusted value.
            Some(Named::Known(_)) if slot.scope == Scope::User => {}
            Some(Named::Known(word)) => {
                let stricter = floor.map_or(*word != Inbound::Accept, |floor| *word > floor);
                if stricter {
                    candidates.push((*word, Source::of(slot), None));
                } else {
                    marks.push(mark(slot, Some(Ignored::NotStricter), None));
                }
            }
        }
    }
    let strictest = candidates.iter().map(|(value, _, _)| *value).max();
    let resolved = match strictest
        .and_then(|max| candidates.into_iter().find(|(value, _, _)| *value == max))
    {
        Some((value, source, unknown)) => {
            let word = match value {
                Inbound::Accept => "accept",
                Inbound::Hold => "hold",
                Inbound::Refuse => "refuse",
            };
            let mut resolved = Resolved::new(word, Some(source), value == Inbound::Accept);
            resolved.unknown = unknown;
            resolved
        }
        None => Resolved::new("accept", None, true),
    };
    Answer { resolved, marks }
}
