//! Guardrails › Settings that skip asking: what a new Claude Code terminal session starts with for
//! each named setting, which file or built-in default decides it, and whether it lets the session
//! act or take input without the prompt the person would otherwise see. Every settings folder
//! (`~/.claude`, the app's `CLAUDE_CONFIG_DIR`, each terminal-profile home, a picked file's folder)
//! is resolved with the same managed and repository files. Nothing here writes.

pub(crate) mod fields;
mod rules;
#[cfg(test)]
mod tests;

use super::FileStatus;
use super::paths::Scope;
use fields::{JsonType, Mode, Named, SkipFields, Word};
use rules::{Answer, Folder, Ignored, Mark, Resolved, Slot, UnknownMeaning};
use serde::Serialize;

/// The date the rules in `rules.rs` were read from the host's documentation.
pub(crate) const RULES_READ_ON: &str = "2026-12-20";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum RowKey {
    Mode,
    Sandbox,
    ProjectMcp,
    Inbound,
}

struct RowRule {
    key: RowKey,
    /// The keys its file lines show, as a file spells them.
    fields: &'static [&'static str],
    /// The page and heading the rule was read from.
    docs: &'static str,
    /// The precedence the row names; Local and Project lines say when they do not apply.
    order: &'static [Scope],
    resolve: fn(&Folder) -> Answer,
}

const ROWS: &[RowRule] = &[
    RowRule {
        key: RowKey::Mode,
        fields: &[
            "permissions.defaultMode",
            "disableAutoMode",
            "skipDangerousModePermissionPrompt",
        ],
        docs: "https://code.claude.com/docs/en/permission-modes#which-mode-a-session-starts-in",
        order: rules::PRECEDENCE,
        resolve: rules::start_mode,
    },
    RowRule {
        key: RowKey::Sandbox,
        fields: &["sandbox.autoAllowBashIfSandboxed", "sandbox.enabled"],
        docs: "https://code.claude.com/docs/en/settings-reference",
        order: rules::PRECEDENCE,
        resolve: rules::sandboxed_commands,
    },
    RowRule {
        key: RowKey::ProjectMcp,
        fields: &["enableAllProjectMcpServers"],
        docs: "https://code.claude.com/docs/en/settings-reference",
        order: rules::PRECEDENCE,
        resolve: rules::project_mcp,
    },
    RowRule {
        key: RowKey::Inbound,
        fields: &["crossSessionInbound"],
        docs: "https://code.claude.com/docs/en/cross-session-messaging#control-inbound-messages",
        order: rules::INBOUND_TRUSTED,
        resolve: rules::inbound,
    },
];

/// One Claude Code settings file as the rows see it.
pub(crate) struct SkipFile<'a> {
    pub id: &'a str,
    pub scope: Scope,
    pub status: FileStatus,
    /// `None` unless the file was read and parsed.
    pub fields: Option<&'a SkipFields>,
    pub disable_all_hooks: Option<bool>,
}

/// A settings folder: the User file a session there reads in place of `~/.claude/settings.json`.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SettingsFolder {
    /// The User file's id in `files`.
    pub id: String,
    /// The folder as shown on screen.
    pub path: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct FieldShown {
    field: &'static str,
    /// The value as JSON spells it; `None` when the file does not set the key or sets it to a
    /// value of another type.
    literal: Option<String>,
    /// The JSON type of a value of the wrong type; its content is not kept.
    wrong_type: Option<JsonType>,
    /// What the host does with this value, when it does not document it.
    unknown: Option<UnknownMeaning>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct FileLine {
    file_id: String,
    values: Vec<FieldShown>,
    ignored: Vec<Ignored>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct FolderAnswer {
    /// `None` when no home folder is known, so no User file was looked for.
    folder_id: Option<String>,
    #[serde(flatten)]
    resolved: Resolved,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Row {
    key: RowKey,
    fields: &'static [&'static str],
    docs: &'static str,
    order: &'static [Scope],
    /// Any folder lets a session skip asking by it.
    skips: bool,
    /// Every folder resolves to the same value from the same kind of source.
    agree: bool,
    folders: Vec<FolderAnswer>,
    files: Vec<FileLine>,
    /// Files the row needed that could not be read: invalid or unreadable.
    left_out: Vec<String>,
}

/// A settings folder whose sessions start with every hook off, and the file that decides it.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct HooksOff {
    /// `None` when no home folder is known, so no User file was looked for.
    folder_id: Option<String>,
    file_id: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SkipAsking {
    folders: Vec<SettingsFolder>,
    /// The folders where `disableAllHooks` turns every hook off, in `folders` order.
    hooks_off: Vec<HooksOff>,
    /// Terminal-profile homes past the cap, counted and not read.
    homes_not_read: usize,
    count: usize,
    on: usize,
    unresolved: usize,
    rules_read_on: &'static str,
    rows: Vec<Row>,
}

/// A value as JSON spells it, or the type of a value of the wrong type.
type Shown = (Option<String>, Option<JsonType>);

fn json_bool(value: &Named<bool>) -> Shown {
    match value {
        Named::Known(on) => (Some(on.to_string()), None),
        Named::Unknown(text) => (
            Some(serde_json::Value::String(text.clone()).to_string()),
            None,
        ),
        Named::WrongType(kind) => (None, Some(*kind)),
    }
}

fn json_text<T: Word>(value: &Named<T>) -> Shown {
    let text = match value {
        Named::Known(word) => word.literal(),
        Named::Unknown(text) => text.as_str(),
        Named::WrongType(kind) => return (None, Some(*kind)),
    };
    (
        Some(serde_json::Value::String(text.to_string()).to_string()),
        None,
    )
}

fn shown_value(fields: &SkipFields, field: &str) -> Shown {
    let value = match field {
        "permissions.defaultMode" => fields.default_mode.as_ref().map(json_text),
        "disableAutoMode" => fields.disable_auto_mode.as_ref().map(json_text),
        "skipDangerousModePermissionPrompt" => fields.skip_bypass_prompt.as_ref().map(json_bool),
        "sandbox.autoAllowBashIfSandboxed" => fields.auto_allow_sandboxed.as_ref().map(json_bool),
        "sandbox.enabled" => fields.sandbox_enabled.as_ref().map(json_bool),
        "enableAllProjectMcpServers" => fields.project_mcp.as_ref().map(json_bool),
        "crossSessionInbound" => fields.inbound.as_ref().map(json_text),
        _ => None,
    };
    value.unwrap_or_default()
}

/// The mode of a new session by `files`, for the version `ran`. `None` where one names what is not known here.
pub(super) fn mode_of_a_start(
    files: &[(Scope, Option<SkipFields>)],
    ran: Option<&str>,
) -> Option<Mode> {
    let slots = files.iter().map(|(scope, fields)| Slot {
        file_id: "",
        scope: *scope,
        fields: fields.as_ref(),
        disable_all_hooks: None,
    });
    let folder = Folder {
        slots: slots.collect(),
        local_untracked: true,
    };
    let start = rules::start_of(&folder, rules::built_in_of(ran));
    let is_known = start.marks.iter().all(|mark| mark.unknown.is_none());
    is_known.then_some(start.mode)
}

fn slot<'a>(file: &SkipFile<'a>) -> Slot<'a> {
    Slot {
        file_id: file.id,
        scope: file.scope,
        fields: file.fields,
        disable_all_hooks: file.disable_all_hooks,
    }
}

/// What the host does with each unknown value of one file, by key.
type Unknowns = Vec<(&'static str, UnknownMeaning)>;

/// The ignored marks a file keeps: only those every folder gives it. An unknown value means the
/// same in every folder, so the first folder's meaning stands.
fn shared_marks(marks: &[Vec<Mark>], file_id: &str) -> (Vec<Ignored>, Unknowns) {
    let of = |folder: &Vec<Mark>| -> Vec<Mark> {
        folder
            .iter()
            .filter(|mark| mark.file_id == file_id)
            .cloned()
            .collect()
    };
    let found: Vec<Vec<Mark>> = marks.iter().map(of).collect();
    let mut ignored: Vec<Ignored> = Vec::new();
    for mark in found.first().into_iter().flatten() {
        let Some(reason) = mark.ignored else { continue };
        let everywhere = found
            .iter()
            .all(|folder| folder.iter().any(|other| other.ignored == Some(reason)));
        if everywhere && !ignored.contains(&reason) {
            ignored.push(reason);
        }
    }
    let mut unknown: Unknowns = Vec::new();
    for (field, meaning) in found.iter().flatten().filter_map(|mark| mark.unknown) {
        if !unknown.iter().any(|(seen, _)| *seen == field) {
            unknown.push((field, meaning));
        }
    }
    (ignored, unknown)
}

fn folder_with<'a>(
    shared: &[SkipFile<'a>],
    user: Option<&SkipFile<'a>>,
    local_untracked: bool,
) -> Folder<'a> {
    Folder {
        slots: shared.iter().chain(user).map(slot).collect(),
        local_untracked,
    }
}

fn failed(file: &SkipFile) -> bool {
    matches!(file.status, FileStatus::Invalid | FileStatus::Unreadable)
}

/// `shared` holds the managed, Local and Project files; `users` each folder's User file, in the
/// order of `folders`. O(rows × folders × files).
pub(crate) fn skip_asking<'a>(
    shared: &[SkipFile<'a>],
    folders: Vec<SettingsFolder>,
    users: &[SkipFile<'a>],
    homes_not_read: usize,
    local_untracked: bool,
) -> SkipAsking {
    let resolve_in = |user: Option<&SkipFile<'a>>| folder_with(shared, user, local_untracked);
    let left_out: Vec<String> = shared
        .iter()
        .chain(users)
        .filter(|file| failed(file))
        .map(|file| file.id.to_string())
        .collect();
    let hooks_off: Vec<HooksOff> = if users.is_empty() {
        vec![(None, resolve_in(None))]
    } else {
        users
            .iter()
            .map(|user| (Some(user.id.to_string()), resolve_in(Some(user))))
            .collect()
    }
    .iter()
    .filter_map(|(folder_id, folder)| {
        rules::hooks_off(folder).map(|file_id| HooksOff {
            folder_id: folder_id.clone(),
            file_id: file_id.to_string(),
        })
    })
    .collect();
    let rows: Vec<Row> = ROWS
        .iter()
        .map(|rule| {
            let answers: Vec<(Option<String>, Answer)> = if users.is_empty() {
                vec![(None, (rule.resolve)(&resolve_in(None)))]
            } else {
                users
                    .iter()
                    .map(|user| {
                        (
                            Some(user.id.to_string()),
                            (rule.resolve)(&resolve_in(Some(user))),
                        )
                    })
                    .collect()
            };
            let marks: Vec<Vec<Mark>> = answers
                .iter()
                .map(|(_, answer)| answer.marks.clone())
                .collect();
            let mut files: Vec<FileLine> = Vec::new();
            for file in shared {
                let (ignored, unknown) = shared_marks(&marks, file.id);
                files.push(file_line(rule, file, ignored, unknown));
            }
            for (index, user) in users.iter().enumerate() {
                let own = marks.get(index..=index).unwrap_or_default();
                let (ignored, unknown) = shared_marks(own, user.id);
                files.push(file_line(rule, user, ignored, unknown));
            }
            // `answers` holds one answer at least: one per folder, or one with no folder.
            let agree = answers.first().is_some_and(|(_, first)| {
                answers
                    .iter()
                    .all(|(_, answer)| answer.resolved.agrees_with(&first.resolved))
            });
            Row {
                key: rule.key,
                fields: rule.fields,
                docs: rule.docs,
                order: rule.order,
                skips: answers.iter().any(|(_, answer)| answer.resolved.skips),
                agree,
                folders: answers
                    .into_iter()
                    .map(|(folder_id, answer)| FolderAnswer {
                        folder_id,
                        resolved: answer.resolved,
                    })
                    .collect(),
                files,
                left_out: left_out.clone(),
            }
        })
        .collect();
    SkipAsking {
        folders,
        hooks_off,
        homes_not_read,
        count: rows.len(),
        on: rows.iter().filter(|row| row.skips).count(),
        unresolved: rows.iter().filter(|row| !row.left_out.is_empty()).count(),
        rules_read_on: RULES_READ_ON,
        rows,
    }
}

fn file_line(
    rule: &RowRule,
    file: &SkipFile,
    ignored: Vec<Ignored>,
    unknown: Unknowns,
) -> FileLine {
    let values = rule
        .fields
        .iter()
        .map(|field| {
            let (literal, wrong_type) = file
                .fields
                .map_or_default(|fields| shown_value(fields, field));
            FieldShown {
                field,
                literal,
                wrong_type,
                unknown: unknown
                    .iter()
                    .find(|(key, _)| key == field)
                    .map(|(_, meaning)| *meaning),
            }
        })
        .collect();
    FileLine {
        file_id: file.id.to_string(),
        values,
        ignored,
    }
}
