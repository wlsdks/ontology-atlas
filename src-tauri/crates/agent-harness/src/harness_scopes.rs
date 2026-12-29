//! Agent settings files from every scope: User, Project, Local, Managed and System, plus files the
//! person picked. Fixed names only, never a path the page sends; the one listing is the fixed
//! terminal-profile root (`machine_calls::terminal_profiles`: at most 16 homes, sorted, no link followed). Each
//! file is reduced to the fields `parse.rs` names before anything is returned. The same read carries
//! the repository's push-times record (`push_times.rs`) and Guardrails' settings that skip asking
//! (`skip_asking/`).
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

mod denied_reads;
mod git;
mod open;
mod parse;
mod paths;
mod picked;
mod push_times;
mod skip_asking;
mod start_mode;
mod status_line;
#[cfg(test)]
mod tests;

use crate::harness_improve::contract::SystemConfigFs;
use connected_code::harness_source::authorized_source_root;
pub use denied_reads::denied_reads;
use open::{OpenFailure, read_settings_below};
use parse::{
    PermissionCounts, ScopeHook, inline_hook_events, parse_claude_settings, parse_codex_hooks,
};
use paths::{Base, Format, Location, display_path, local_checkout, scope_locations, system_base};
use paths::{Platform, Scope, Tool};
use picked::{PickOutcome, PickedFile, held_files, hold_picked, picked_id};
use serde::Serialize;
use skip_asking::fields::SkipFields;
use skip_asking::{SettingsFolder, SkipAsking, SkipFile};
pub use start_mode::{StartMode, own_start_mode};
pub use status_line::own_status_line;
use std::path::{Path, PathBuf};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum FileStatus {
    Read,
    Missing,
    /// Not a JSON object of the expected shape; nothing from it is returned.
    Invalid,
    Unreadable,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ScopeFile {
    id: String,
    tool: Tool,
    scope: Scope,
    /// The path as shown: a profile folder's name loses bidirectional and format characters.
    path: String,
    /// The path on disk, for copying; it can hold bidirectional and format characters `path`
    /// leaves out. `None` when it holds a control character, which a paste could run.
    real_path: Option<String>,
    picked: bool,
    status: FileStatus,
    failure: Option<OpenFailure>,
    bytes: Option<u64>,
    modified_ms: Option<u64>,
    hooks: Vec<ScopeHook>,
    /// Handlers past the per-file cap, counted and not returned.
    hooks_truncated: usize,
    /// Event keys not on the tool's documented list; their text is never returned.
    unknown_events: usize,
    disable_all_hooks: Option<bool>,
    allow_managed_hooks_only: Option<bool>,
    permission_counts: Option<PermissionCounts>,
    /// The named settings `skip_asking` resolves; returned only through its rows.
    #[serde(skip)]
    skip: Option<SkipFields>,
}

/// Codex hooks defined in a `config.toml`, named by event only.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct InlineHooks {
    id: &'static str,
    tool: Tool,
    scope: Scope,
    path: String,
    status: FileStatus,
    failure: Option<OpenFailure>,
    events: Vec<&'static str>,
    /// Header names not on Codex's documented list; their text is never returned.
    unknown_events: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorktreeFacts {
    linked: bool,
    /// The connected worktree's own Local file, when it exists and Claude Code reads another.
    unused_local_file: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HarnessScopes {
    platform: Platform,
    repository: String,
    files: Vec<ScopeFile>,
    inline_hooks: Vec<InlineHooks>,
    worktree: WorktreeFacts,
    /// Git's view of the Local file Claude Code reads; `None` outside a work tree.
    local_file_git: Option<git::LocalFileGit>,
    /// `atlas-push-times.tsv` in the repository's common Git folder, for Checks › Push.
    push_times: push_times::PushTimes,
    /// Claude Code's settings that let a session skip asking, for Guardrails.
    skip_asking: SkipAsking,
}

/// The machine the app runs on; tests point the system folders at a scratch folder.
pub(super) struct Host {
    platform: Platform,
    home: Option<PathBuf>,
    /// The app's own `CLAUDE_CONFIG_DIR`, when it names an absolute folder.
    claude_config_dir: Option<PathBuf>,
    claude_managed: Option<PathBuf>,
    codex_system: Option<PathBuf>,
}

impl Host {
    fn current() -> Self {
        let platform = Platform::current();
        let home = machine_calls::home::home_folder();
        let program_data = std::env::var("ProgramData")
            .ok()
            .filter(|_| platform == Platform::Windows);
        let system = |base| system_base(platform, base, program_data.as_deref()).map(PathBuf::from);
        let claude_config_dir = std::env::var_os("CLAUDE_CONFIG_DIR")
            .map(PathBuf::from)
            .filter(|path| path.is_absolute());
        Self {
            platform,
            home,
            claude_config_dir,
            claude_managed: system(Base::ClaudeManaged),
            codex_system: system(Base::CodexSystem),
        }
    }

    fn user_settings_paths(&self) -> Vec<PathBuf> {
        let Some(home) = &self.home else {
            return Vec::new();
        };
        let mut paths: Vec<PathBuf> = scope_locations(self.platform)
            .iter()
            .filter(|location| location.base == Base::Home)
            .filter_map(|location| {
                let mut path = home.clone();
                path.extend(location.relative);
                confined_files::verbatim::canonicalize(path).ok()
            })
            .collect();
        paths.extend(self.claude_homes().homes.iter().filter_map(|folder| {
            confined_files::verbatim::canonicalize(folder.join(CLAUDE_HOME_FILE)).ok()
        }));
        paths
    }

    /// Claude Code settings folders beside `~/.claude`: the app's `CLAUDE_CONFIG_DIR`, then each
    /// terminal-profile home, each once and none that is `~/.claude` itself.
    fn claude_homes(&self) -> ClaudeHomes {
        let default = self.home.as_ref().map(|home| home.join(".claude"));
        let profiles = self
            .home
            .as_deref()
            .map_or_else(ClaudeHomes::default, profile_homes);
        let real = |path: &Path| {
            confined_files::verbatim::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
        };
        let mut seen: Vec<PathBuf> = default.iter().map(|path| real(path)).collect();
        let mut homes = Vec::new();
        for folder in self.claude_config_dir.iter().chain(&profiles.homes) {
            let resolved = real(folder);
            if !seen.contains(&resolved) {
                seen.push(resolved);
                homes.push(folder.clone());
            }
        }
        ClaudeHomes {
            homes,
            not_read: profiles.not_read,
        }
    }
}

/// Settings folders read as User beside `~/.claude`, and the terminal profiles past the cap.
#[derive(Default)]
struct ClaudeHomes {
    homes: Vec<PathBuf>,
    not_read: usize,
}

/// Terminal profiles exist in the macOS app only.
#[cfg(any(target_os = "macos", test))]
fn profile_homes(home: &Path) -> ClaudeHomes {
    let found = machine_calls::terminal_profiles::counted_terminal_profile_homes(home);
    ClaudeHomes {
        homes: found.homes,
        not_read: found.not_read,
    }
}

#[cfg(not(any(target_os = "macos", test)))]
fn profile_homes(_: &Path) -> ClaudeHomes {
    ClaudeHomes::default()
}

/// The User file a session reads in a folder named by `CLAUDE_CONFIG_DIR`.
const CLAUDE_HOME_FILE: &str = "settings.json";

fn home_file_id(index: usize) -> String {
    format!("claude-home-{}", index + 1)
}

struct Bases<'a> {
    host: &'a Host,
    repository: &'a Path,
    local_checkout: &'a Path,
}

impl Bases<'_> {
    fn of(&self, base: Base) -> Option<&Path> {
        match base {
            Base::Home => self.host.home.as_deref(),
            Base::Repository => Some(self.repository),
            Base::LocalCheckout => Some(self.local_checkout),
            Base::ClaudeManaged => self.host.claude_managed.as_deref(),
            Base::CodexSystem => self.host.codex_system.as_deref(),
        }
    }
}

struct Opened {
    path: String,
    status: FileStatus,
    failure: Option<OpenFailure>,
    bytes: Option<u64>,
    modified_ms: Option<u64>,
    content: Option<Vec<u8>>,
}

fn open_settings(platform: Platform, base: &Path, relative: &[&str]) -> Opened {
    let path = display_path(platform, &base.to_string_lossy(), relative);
    match read_settings_below(base, relative) {
        Ok(read) => Opened {
            path,
            status: FileStatus::Read,
            failure: None,
            bytes: Some(read.size),
            modified_ms: read.modified_ms,
            content: Some(read.bytes),
        },
        Err(failure) => Opened {
            path,
            status: if failure == OpenFailure::Missing {
                FileStatus::Missing
            } else {
                FileStatus::Unreadable
            },
            failure: Some(failure).filter(|failure| *failure != OpenFailure::Missing),
            bytes: None,
            modified_ms: None,
            content: None,
        },
    }
}

fn scope_file(
    id: String,
    tool: Tool,
    scope: Scope,
    picked: bool,
    format: Format,
    opened: Opened,
) -> ScopeFile {
    let parsed = opened.content.as_deref().map(|bytes| match format {
        Format::ClaudeSettings => parse_claude_settings(bytes),
        Format::CodexHooks | Format::CodexConfig => parse_codex_hooks(bytes),
    });
    let status = match parsed {
        Some(None) => FileStatus::Invalid,
        _ => opened.status,
    };
    let parsed = parsed.flatten().unwrap_or_default();
    ScopeFile {
        id,
        tool,
        scope,
        real_path: (!opened.path.chars().any(char::is_control)).then(|| opened.path.clone()),
        path: opened.path,
        picked,
        status,
        failure: opened.failure,
        bytes: opened.bytes,
        modified_ms: opened.modified_ms,
        hooks: parsed.hooks,
        hooks_truncated: parsed.hooks_truncated,
        unknown_events: parsed.unknown_events,
        disable_all_hooks: parsed.disable_all_hooks,
        allow_managed_hooks_only: parsed.allow_managed_hooks_only,
        permission_counts: parsed.permission_counts,
        skip: (format == Format::ClaudeSettings && status == FileStatus::Read)
            .then_some(parsed.skip),
    }
}

fn inline_hooks(location: &Location, opened: Opened) -> InlineHooks {
    let text = opened.content.as_deref().map(std::str::from_utf8);
    let status = match text {
        Some(Err(_)) => FileStatus::Invalid,
        _ => opened.status,
    };
    let (events, unknown_events) = text.and_then(Result::ok).map_or_default(inline_hook_events);
    InlineHooks {
        id: location.id,
        tool: location.tool,
        scope: location.scope,
        path: opened.path,
        status,
        failure: opened.failure,
        events,
        unknown_events,
    }
}

fn exists_below(base: &Path, relative: &[&str]) -> bool {
    read_settings_below(base, relative).is_ok()
}

pub(super) fn read_scopes(host: &Host, repository: &Path, picked: &[PickedFile]) -> HarnessScopes {
    let layout = git::worktree_layout(repository);
    let linked = layout.as_ref().is_some_and(|layout| layout.linked);
    let main_checkout = layout.and_then(|layout| layout.main_checkout);
    let local_base = local_checkout(host.platform, repository, main_checkout.as_deref());
    let bases = Bases {
        host,
        repository,
        local_checkout: local_base,
    };
    let mut files = Vec::new();
    let mut inline = Vec::new();
    for location in scope_locations(host.platform) {
        let Some(base) = bases.of(location.base) else {
            continue;
        };
        let opened = open_settings(host.platform, base, location.relative);
        if location.format == Format::CodexConfig {
            inline.push(inline_hooks(&location, opened));
        } else {
            files.push(scope_file(
                location.id.to_string(),
                location.tool,
                location.scope,
                false,
                location.format,
                opened,
            ));
        }
    }
    let homes = host.claude_homes();
    for (index, folder) in homes.homes.iter().enumerate() {
        let opened = open_settings(host.platform, folder, &[CLAUDE_HOME_FILE]);
        let mut file = scope_file(
            home_file_id(index),
            Tool::ClaudeCode,
            Scope::User,
            false,
            Format::ClaudeSettings,
            opened,
        );
        // A profile folder's name is the terminal manager's, not Atlas's: shown without the
        // characters that could make it read as another path. `real_path` keeps it for copying.
        file.path = skip_asking::fields::shown(&file.path);
        files.push(file);
    }
    // A picked repository's own settings file is that repository's Project file, not a folder a
    // session reads as User; the rows leave it out.
    let mut not_a_folder: Vec<String> = Vec::new();
    for (index, file) in picked.iter().enumerate() {
        let Some(folder) = file.path.parent() else {
            continue;
        };
        let format = match file.tool {
            Tool::ClaudeCode => Format::ClaudeSettings,
            Tool::Codex => Format::CodexHooks,
        };
        let opened = open_settings(host.platform, folder, &[file.file_name()]);
        if file.in_repository {
            not_a_folder.push(picked_id(index));
        }
        files.push(scope_file(
            picked_id(index),
            file.tool,
            Scope::User,
            true,
            format,
            opened,
        ));
    }
    let local_relative = scope_locations(host.platform)
        .iter()
        .find(|location| location.base == Base::LocalCheckout)
        .map_or(&[][..], |location| location.relative);
    let unused_local_file = (local_base != repository && exists_below(repository, local_relative))
        .then(|| display_path(host.platform, &repository.to_string_lossy(), local_relative));
    let local_file_git = git::local_file_git(local_base);
    let skip_asking = skip_rows(
        &files,
        &not_a_folder,
        homes.not_read,
        local_file_git.as_ref(),
    );
    HarnessScopes {
        platform: host.platform,
        repository: repository.to_string_lossy().into_owned(),
        files,
        inline_hooks: inline,
        worktree: WorktreeFacts {
            linked,
            unused_local_file,
        },
        local_file_git,
        push_times: push_times::read_push_times(&SystemConfigFs, repository),
        skip_asking,
    }
}

fn skip_file(file: &ScopeFile) -> SkipFile<'_> {
    SkipFile {
        id: &file.id,
        scope: file.scope,
        status: file.status,
        fields: file.skip.as_ref(),
        disable_all_hooks: file.disable_all_hooks,
    }
}

/// The folder a User file sits in, as shown: the path without its file name.
fn folder_of(file: &ScopeFile) -> String {
    let cut = file.path.rfind(['/', '\\']).unwrap_or(file.path.len());
    skip_asking::fields::shown(&file.path[..cut])
}

/// Every Claude Code settings folder: `~/.claude`, the homes, then picked files outside any Git
/// work tree, in `files` order.
fn skip_rows(
    files: &[ScopeFile],
    not_a_folder: &[String],
    homes_not_read: usize,
    local_git: Option<&git::LocalFileGit>,
) -> SkipAsking {
    let claude = |file: &&ScopeFile| file.tool == Tool::ClaudeCode;
    let shared_ids = ["claude-managed", "claude-local", "claude-project"];
    let shared: Vec<SkipFile> = shared_ids
        .iter()
        .filter_map(|id| files.iter().filter(claude).find(|file| file.id == *id))
        .map(skip_file)
        .collect();
    let users: Vec<&ScopeFile> = files
        .iter()
        .filter(claude)
        .filter(|file| file.scope == Scope::User && !not_a_folder.contains(&file.id))
        .collect();
    let folders = users
        .iter()
        .map(|file| SettingsFolder {
            id: file.id.clone(),
            path: folder_of(file),
        })
        .collect();
    let users: Vec<SkipFile> = users.into_iter().map(skip_file).collect();
    skip_asking::skip_asking(
        &shared,
        folders,
        &users,
        homes_not_read,
        local_git.is_none_or(|git| !git.tracked),
    )
}

#[tauri::command(async)]
pub fn read_harness_scopes(
    vault_path: String,
    project_slug: String,
) -> Result<HarnessScopes, String> {
    actor_kit::blocking::in_place(|| {
        let repository = authorized_source_root(&vault_path, &project_slug)?;
        let picked = held_files().clone();
        Ok(read_scopes(&Host::current(), &repository, &picked))
    })
}

/// Not `async`: `NSOpenPanel` must run on the macOS main thread.
#[tauri::command]
pub fn pick_harness_scope_file(dialog_title: Option<String>) -> Result<PickOutcome, String> {
    let title = dialog_title
        .as_deref()
        .unwrap_or("Show another settings file");
    let Some(path) = rfd::FileDialog::new().set_title(title).pick_file() else {
        return Ok(PickOutcome::Cancelled);
    };
    let listed = Host::current().user_settings_paths();
    Ok(hold_picked(&mut held_files(), &path, &listed))
}
