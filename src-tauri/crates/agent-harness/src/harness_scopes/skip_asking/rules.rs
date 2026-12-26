//! Claude Code's documented rule for each named setting, applied to one settings folder: the
//! organisation's managed file, this repository's Local and Project files, and the folder's own User
//! file. Rules as read on 2026-12-20 at code.claude.com/docs/en/ (`settings`, `settings-reference`,
//! `permission-modes`, `cross-session-messaging`); `docs/specs/2026-12-20-harness-guardrail-rows.md`
//! › Rules holds the table each function encodes.

use super::fields::{Inbound, JsonType, Mode, Named, SkipFields};
use crate::harness_scopes::paths::Scope;
use serde::Serialize;

/// One file as a rule sees it. `fields` is `None` when the file is missing or could not be read.
#[derive(Clone, Copy)]
pub(crate) struct Slot<'a> {
    pub file_id: &'a str,
    pub scope: Scope,
    pub fields: Option<&'a SkipFields>,
    /// `disableAllHooks` as the file sets it; `None` when unset or the file was not read.
    pub disable_all_hooks: Option<bool>,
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
    /// The key whose value the host does not know, and what it does with it.
    pub unknown: Option<(&'static str, UnknownMeaning)>,
}

/// What a value the host does not document holds: capped text, or another JSON type's name.
fn odd<T>(value: &Named<T>) -> (Option<String>, Option<JsonType>) {
    match value {
        Named::Known(_) => (None, None),
        Named::Unknown(text) => (Some(text.clone()), None),
        Named::WrongType(kind) => (None, Some(*kind)),
    }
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
    /// The JSON type of a value of the wrong type that decided it.
    pub unknown_type: Option<JsonType>,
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
            unknown_type: None,
            source,
            skips,
            bypass_warning: None,
            untrusted: None,
        }
    }

    /// Same value from the same kind of source, and the same lines beside it (the bypass warning,
    /// the untrusted reading): what lets several folders show as one.
    pub(crate) fn agrees_with(&self, other: &Self) -> bool {
        let scope = |source: Option<&Source>| source.map(|source| source.scope);
        let warning = |resolved: &Self| {
            resolved
                .bypass_warning
                .as_ref()
                .map(|warning| scope(warning.skipped_by.as_ref()))
        };
        self.value == other.value
            && self.unset == other.unset
            && self.unknown == other.unknown
            && self.unknown_type == other.unknown_type
            && scope(self.source.as_ref()) == scope(other.source.as_ref())
            && warning(self) == warning(other)
            && self.untrusted == other.untrusted
    }
}

pub(crate) struct Answer {
    pub resolved: Resolved,
    pub marks: Vec<Mark>,
}

fn ignored(slot: &Slot, reason: Ignored) -> Mark {
    Mark {
        file_id: slot.file_id.to_string(),
        ignored: Some(reason),
        unknown: None,
    }
}

fn unknown(slot: &Slot, field: &'static str, meaning: UnknownMeaning) -> Mark {
    Mark {
        file_id: slot.file_id.to_string(),
        ignored: None,
        unknown: Some((field, meaning)),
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

/// The file whose `disableAllHooks: true` turns every hook off for this folder's sessions, if any.
/// The highest file that sets the key decides (`settings`, "Settings precedence"), so a User file
/// decides only for the sessions that read it, and a `false` above it keeps hooks on.
pub(crate) fn hooks_off<'a>(folder: &Folder<'a>) -> Option<&'a str> {
    folder
        .in_order(PRECEDENCE)
        .find_map(|slot| slot.disable_all_hooks.map(|off| (slot.file_id, off)))
        .and_then(|(file_id, off)| off.then_some(file_id))
}

/// C1 `permissions.defaultMode`, with C2 beside it.
///
/// - managed > Local > Project > User (`settings`, "Settings precedence").
/// - `auto` and `bypassPermissions` take effect only from User or managed since v2.1.257; a
///   Project-only `bypassPermissions` gives Manual (`permission-modes`, "Which mode a session starts
///   in"). An ignored value leaves the lower files to decide, and Manual when none does.
/// - Unset: [`BUILT_IN`], for a new session; [`built_in_of`] says it for one that a known version ran.
/// - `disableAutoMode: "disable"` in any file, at the top level or under `permissions`, turns an
///   Auto start into Manual (`settings-reference`, `disableAutoMode`).
/// - An unknown word, or a value of another type, decides nothing; its line says so.
pub(crate) fn start_mode(folder: &Folder) -> Answer {
    let Start {
        mode,
        source,
        mut marks,
    } = start_of(folder, BUILT_IN);
    let skips = matches!(
        mode,
        Mode::Auto | Mode::AcceptEdits | Mode::BypassPermissions
    );
    let mut resolved = Resolved::new(mode_word(mode), source, skips);
    let (warning, warning_marks) = bypass_warning(folder);
    resolved.bypass_warning = Some(warning);
    marks.extend(warning_marks);
    Answer { resolved, marks }
}

/// What a terminal starts in where no file decides it, since v2.1.283.
const BUILT_IN: Mode = Mode::Auto;

/// The same for the version `ran`, and Manual where the documented default may be that: before v2.1.283, and
/// from v2.1.285 through v2.1.325 for an organisation under HIPAA, which no file here tells
/// (`permission-modes`, "Which mode a session starts in", read 2026-12-27).
pub(super) fn built_in_of(ran: Option<&str>) -> Mode {
    match ran.and_then(numbers_of) {
        Some([2, 1, 285..=325]) | None => Mode::Manual,
        Some(version) if version < [2, 1, 283] => Mode::Manual,
        Some(_) => BUILT_IN,
    }
}

fn numbers_of(version: &str) -> Option<[u32; 3]> {
    let numbers: Result<Vec<u32>, _> = version.split('.').map(str::parse).collect();
    numbers.ok()?.try_into().ok()
}

pub(super) struct Start {
    pub(super) mode: Mode,
    source: Option<Source>,
    pub(super) marks: Vec<Mark>,
}

pub(super) fn start_of(folder: &Folder, built_in: Mode) -> Start {
    let mut marks = Vec::new();
    let mut winner: Option<(Mode, Source)> = None;
    let mut ignored_by: Option<Source> = None;
    for slot in folder.in_order(PRECEDENCE) {
        let Some(fields) = slot.fields else { continue };
        if fields
            .disable_auto_mode
            .as_ref()
            .is_some_and(|value| value.known().is_none())
        {
            marks.push(unknown(slot, "disableAutoMode", UnknownMeaning::Other));
        }
        match fields.default_mode.as_ref() {
            None => {}
            Some(Named::Known(word)) => {
                let mode = Mode::from(*word);
                let restricted = matches!(mode, Mode::Auto | Mode::BypassPermissions)
                    && matches!(slot.scope, Scope::Local | Scope::Project);
                if restricted {
                    marks.push(ignored(slot, Ignored::ProjectMode));
                    ignored_by.get_or_insert_with(|| Source::of(slot));
                } else if winner.is_none() {
                    winner = Some((mode, Source::of(slot)));
                }
            }
            Some(_) => marks.push(unknown(
                slot,
                "permissions.defaultMode",
                UnknownMeaning::Other,
            )),
        }
    }
    let (mode, source) = match (winner, ignored_by) {
        (Some((mode, source)), _) => (mode, Some(source)),
        (None, Some(source)) => (Mode::Manual, Some(source)),
        (None, None) => (built_in, None),
    };
    let disabled_by = folder
        .in_order(PRECEDENCE)
        .find(|slot| slot.fields.is_some_and(SkipFields::disables_auto));
    let (mode, source) = match (mode, disabled_by) {
        (Mode::Auto, Some(slot)) => (Mode::Manual, Some(Source::of(slot))),
        (mode, _) => (mode, source),
    };
    Start {
        mode,
        source,
        marks,
    }
}

/// C2 `skipDangerousModePermissionPrompt`: skipped when User, Local or managed says `true`;
/// `false` is the same as unset, and the Project file is not read for it (`settings-reference`).
/// A value of another type skips nothing.
fn bypass_warning(folder: &Folder) -> (BypassWarning, Vec<Mark>) {
    let mut marks = Vec::new();
    let mut skipped_by = None;
    for slot in folder.in_order(PRECEDENCE) {
        let Some(value) = slot
            .fields
            .and_then(|fields| fields.skip_bypass_prompt.as_ref())
        else {
            continue;
        };
        if slot.scope == Scope::Project {
            marks.push(ignored(slot, Ignored::ProjectFile));
        } else if value.known().is_none() {
            marks.push(unknown(
                slot,
                "skipDangerousModePermissionPrompt",
                UnknownMeaning::Other,
            ));
        } else if value.known() == Some(&true) && skipped_by.is_none() {
            skipped_by = Some(Source::of(slot));
        }
    }
    (BypassWarning { skipped_by }, marks)
}

/// The first documented boolean in precedence order; a value of another type decides nothing and
/// is marked.
fn first_set<'a>(
    folder: &'a Folder,
    field: &'static str,
    read: impl Fn(&SkipFields) -> Option<&Named<bool>>,
    marks: &mut Vec<Mark>,
) -> Option<(bool, &'a Slot<'a>)> {
    let mut found = None;
    for slot in folder.in_order(PRECEDENCE) {
        match slot.fields.and_then(&read) {
            None => {}
            Some(Named::Known(value)) => {
                found = found.or(Some((*value, slot)));
            }
            Some(_) => marks.push(unknown(slot, field, UnknownMeaning::Other)),
        }
    }
    found
}

/// C4 `sandbox.autoAllowBashIfSandboxed`, read with `sandbox.enabled`: managed > Local > Project >
/// User for each key; unset is `false` since v2.1.324; it has effect only when the sandbox resolves
/// on (`settings-reference`, `sandbox`).
pub(crate) fn sandboxed_commands(folder: &Folder) -> Answer {
    let mut marks = Vec::new();
    let allow = first_set(
        folder,
        "sandbox.autoAllowBashIfSandboxed",
        |fields| fields.auto_allow_sandboxed.as_ref(),
        &mut marks,
    );
    let enabled = first_set(
        folder,
        "sandbox.enabled",
        |fields| fields.sandbox_enabled.as_ref(),
        &mut marks,
    )
    .is_some_and(|(on, _)| on);
    let resolved = match allow {
        Some((true, slot)) if enabled => Resolved::new("on", Some(Source::of(slot)), true),
        Some((true, slot)) => Resolved::new("noEffect", Some(Source::of(slot)), false),
        Some((false, slot)) => Resolved::new("off", Some(Source::of(slot)), false),
        None => Resolved::new("off", None, false),
    };
    Answer { resolved, marks }
}

/// C5 `enableAllProjectMcpServers`. In a trusted folder managed > Local > Project > User, so a
/// higher `false` wins. In an untrusted one a `true` in User, managed or an untracked Local file is
/// enough and Project is not read (`settings-reference`, `enableAllProjectMcpServers`). Atlas cannot
/// see trust: it answers the trusted reading and names the other when they differ.
pub(crate) fn project_mcp(folder: &Folder) -> Answer {
    let word = |on: bool| if on { "on" } else { "off" };
    let mut marks = Vec::new();
    let mut resolved = match first_set(
        folder,
        "enableAllProjectMcpServers",
        |fields| fields.project_mcp.as_ref(),
        &mut marks,
    ) {
        Some((on, slot)) => Resolved::new(word(on), Some(Source::of(slot)), on),
        None => Resolved::new("off", None, false),
    };
    let untrusted = folder
        .in_order(&[Scope::User, Scope::Managed, Scope::Local])
        .filter(|slot| slot.scope != Scope::Local || folder.local_untracked)
        .any(|slot| {
            slot.fields
                .and_then(|fields| fields.project_mcp.as_ref())
                .and_then(Named::known)
                == Some(&true)
        });
    resolved.untrusted = (word(untrusted) != resolved.value).then(|| word(untrusted));
    Answer { resolved, marks }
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
    type Odd = (Option<String>, Option<JsonType>);

    const FIELD: &str = "crossSessionInbound";
    let mut marks = Vec::new();
    // (value, source, the unknown value), in the order ties are decided.
    let mut candidates: Vec<(Inbound, Source, Odd)> = Vec::new();
    let trusted = folder.in_order(INBOUND_TRUSTED).find_map(|slot| {
        slot.fields
            .and_then(|fields| fields.inbound.as_ref())
            .map(|value| (slot, value))
    });
    let base = trusted.map(|(slot, value)| match value {
        Named::Known(word) => (*word, (None, None)),
        _ if slot.scope == Scope::Managed => {
            marks.push(unknown(slot, FIELD, UnknownMeaning::Refused));
            (Inbound::Refuse, odd(value))
        }
        _ => {
            marks.push(unknown(slot, FIELD, UnknownMeaning::Held));
            (Inbound::Hold, odd(value))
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
            // A User value below a managed one is simply not the first trusted value.
            Some(Named::Known(_)) if slot.scope == Scope::User => {}
            Some(Named::Known(word)) => {
                let stricter = floor.map_or(*word != Inbound::Accept, |floor| *word > floor);
                if stricter {
                    candidates.push((*word, Source::of(slot), (None, None)));
                } else {
                    marks.push(ignored(slot, Ignored::NotStricter));
                }
            }
            Some(value) => {
                marks.push(unknown(slot, FIELD, UnknownMeaning::Held));
                candidates.push((Inbound::Hold, Source::of(slot), odd(value)));
            }
        }
    }
    let strictest = candidates.iter().map(|(value, _, _)| *value).max();
    let resolved = match strictest
        .and_then(|max| candidates.into_iter().find(|(value, _, _)| *value == max))
    {
        Some((value, source, (text, kind))) => {
            let word = match value {
                Inbound::Accept => "accept",
                Inbound::Hold => "hold",
                Inbound::Refuse => "refuse",
            };
            let mut resolved = Resolved::new(word, Some(source), value == Inbound::Accept);
            resolved.unknown = text;
            resolved.unknown_type = kind;
            resolved
        }
        None => Resolved::new("accept", None, true),
    };
    Answer { resolved, marks }
}
