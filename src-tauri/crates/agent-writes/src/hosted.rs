use atlas_contract::wire;
use confined_files::{composed_name, folded_name, names_agent_instructions};

use crate::facts::Copies;
use crate::opened_folders::{OpenedFolders, climbs, hides_a_character, parts, trimmed};
use crate::tool_table::{Arguments, ToolRule, Unasked, is_confirmed, rule_of};
use crate::{path_arguments, reads_stay_inside};

/// Concept files one turn may remove without a card. A turn that followed words planted in a note
/// could empty a vault, so the next removal waits on one card that lists them all.
pub const REMOVALS_WITHOUT_CARD: u32 = 5;

/// The folder of source material every organization quote is checked against.
const SOURCES_FOLDER: &str = "sources";
/// The folder whose documents Atlas judges by their shape before any other rule.
const ORGANIZATION_FOLDER: &str = "organization";

mod reads;

pub use reads::PlainCommand;

const EDIT: &str = "edit";
const RUN: &str = "execute";
const SWITCH_MODE: &str = "switch_mode";

#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Review {
    Permission,
    OntologyWrite,
}

/// Where the session's own check places the path of the request once links resolve.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Placed {
    InVault,
    /// In a dot folder of the vault.
    HiddenInVault,
    /// In the code folder connected to the vault; of a command, that it only reads there.
    CodeFolder,
    /// In the worktree of the fix this session was started for.
    FixWorktree,
    /// In another folder, or nobody can tell.
    Elsewhere,
}

/// Whether the tool's name is the call's own, or may be the words of a shell command.
#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolName {
    Verified,
    Stated,
}

/// The concept files the turn has removed without a card.
#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TurnRemovals {
    Counted {
        so_far: u32,
    },
    /// The person allowed the rest of this turn's removals on its card.
    RestAllowed {},
}

/// What a hosted agent (Claude, Codex) asks over its protocol before one tool call.
#[derive(Debug, Clone, Copy)]
pub struct HostedRequest<'a> {
    pub tool: Option<&'a str>,
    pub name_is: ToolName,
    pub kind: Option<&'a str>,
    pub review: Review,
    /// The first path its arguments name.
    pub path: Option<&'a str>,
    /// The files it lists beside its arguments.
    pub listed: &'a [&'a str],
    pub placed: Placed,
    pub arguments: &'a Arguments,
    /// The name the session gave the Atlas server; `None` when it has none.
    pub atlas_server: Option<&'a str>,
    /// The organization document Atlas's judge found fitting for this very request, below the vault.
    pub organization_fits: Option<&'a str>,
    pub removals: TurnRemovals,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReadIn {
    OpenFolder,
    CodeFolder,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HostedVerdict {
    Asks,
    /// It changes nothing, so it goes whatever the setting.
    Reads {
        place: ReadIn,
    },
    /// An edit in the fix's own worktree. It goes by the setting and needs no undo of the turn:
    /// deleting the worktree takes it back.
    EditsFix {
        target: String,
    },
    /// It would apply, and the turn has removed as many as go without a card.
    AsksOverBudget {
        target: String,
        removes: String,
    },
    Applies {
        /// What the conversation says was applied.
        target: String,
        /// The concept a confirmed removal deletes, which counts against the turn.
        removes: Option<String>,
    },
}

struct Allowed {
    target: String,
    effect: Effect,
}

enum Effect {
    RemovesNothing,
    Removes(String),
}

impl HostedRequest<'_> {
    /// The answer the place of its files alone gives, whichever folder is open.
    pub fn goes_by_its_place(&self) -> Option<HostedVerdict> {
        let read = self.reads_in().map(|place| HostedVerdict::Reads { place });
        read.or_else(|| {
            let target = self.fix_edit()?;
            Some(HostedVerdict::EditsFix { target })
        })
    }

    /// What the rule says while Ask before every write is off and the turn can be undone. Both are the
    /// caller's to read once it has this answer: they may change while it is asked. `copies_of` is
    /// asked about the one file an edit names.
    pub fn write_verdict(
        &self,
        opened: &OpenedFolders,
        copies_of: impl FnOnce(&str) -> Copies,
    ) -> HostedVerdict {
        let Some(Allowed { target, effect }) = self.allowed(opened) else {
            return HostedVerdict::Asks;
        };
        let is_edit = self.review == Review::Permission && self.kind == Some(EDIT);
        let edited = self.path.filter(|path| is_edit && !path.is_empty());
        if edited.is_some_and(|file| copies_of(file) != Copies::EveryFile) {
            return HostedVerdict::Asks;
        }
        match (effect, self.removals) {
            (Effect::RemovesNothing, _) => HostedVerdict::Applies {
                target,
                removes: None,
            },
            (Effect::Removes(removes), TurnRemovals::Counted { so_far })
                if so_far >= REMOVALS_WITHOUT_CARD =>
            {
                HostedVerdict::AsksOverBudget { target, removes }
            }
            (Effect::Removes(removes), _) => HostedVerdict::Applies {
                target,
                removes: Some(removes),
            },
        }
    }

    fn allowed(&self, opened: &OpenedFolders) -> Option<Allowed> {
        if self.kind == Some(SWITCH_MODE) {
            return None;
        }
        let Some(tool) = self.atlas_tool() else {
            return self.vault_edit(opened).map(|target| Allowed {
                target,
                effect: Effect::RemovesNothing,
            });
        };
        if self.may_be_a_commands_words() {
            return None;
        }
        let effect = match (self.review, rule_of(tool)?) {
            (Review::Permission, ToolRule::Reads) if reads_stay_inside(self.arguments, opened) => {
                Effect::RemovesNothing
            }
            (Review::OntologyWrite, ToolRule::Writes { unasked, .. }) => {
                self.atlas_write(&unasked, opened)?
            }
            _ => return None,
        };
        Some(Allowed {
            target: tool.to_string(),
            effect,
        })
    }

    /// A shell call's title is its command, which may spell a tool's name.
    fn may_be_a_commands_words(&self) -> bool {
        self.kind == Some(RUN) && self.name_is == ToolName::Stated
    }

    /// The tool of the Atlas server the request names, without its server.
    fn atlas_tool(&self) -> Option<&str> {
        let server = self.atlas_server.filter(|server| !server.is_empty())?;
        let named = self.tool?.strip_prefix("mcp__")?;
        let tool = named.strip_prefix(server)?.strip_prefix("__")?;
        (!tool.is_empty() && !tool.contains("__")).then_some(tool)
    }

    fn atlas_write(&self, unasked: &Unasked, opened: &OpenedFolders) -> Option<Effect> {
        match unasked {
            Unasked::Always => Some(Effect::RemovesNothing),
            Unasked::When(may) => may(self.arguments, opened).then_some(Effect::RemovesNothing),
            Unasked::WithinBudget { removed, when } => {
                let removed = self.arguments.get(*removed)?.as_str()?;
                if !when(self.arguments) || trimmed(removed).is_empty() {
                    return None;
                }
                // Unconfirmed, the tool only says what it would do.
                Some(if is_confirmed(self.arguments) {
                    Effect::Removes(removed.to_string())
                } else {
                    Effect::RemovesNothing
                })
            }
            Unasked::Never => None,
        }
    }

    /// The file an edit in the fix's own worktree changes, when nothing in the request names another.
    fn fix_edit(&self) -> Option<String> {
        let is_of_a_server = self.tool.is_some_and(|tool| tool.starts_with("mcp__"));
        if self.review != Review::Permission
            || self.kind != Some(EDIT)
            || self.placed != Placed::FixWorktree
            || is_of_a_server
        {
            return None;
        }
        let path = self
            .path
            .filter(|path| path.starts_with('/') && !climbs(path))?;
        let names_it = path_arguments(self.arguments).all(|told| told.as_str() == Some(path));
        let file = path.rsplit('/').next().filter(|file| !file.is_empty())?;
        (names_it && self.lists_only(path)).then(|| file.to_string())
    }

    fn lists_only(&self, path: &str) -> bool {
        self.listed.iter().all(|listed| *listed == path)
    }

    /// An edit of a plain Markdown file in the vault, by a tool of the agent's own.
    fn vault_edit(&self, opened: &OpenedFolders) -> Option<String> {
        let is_of_a_server = self.tool.is_some_and(|tool| tool.starts_with("mcp__"));
        if self.review != Review::Permission
            || self.kind != Some(EDIT)
            || is_of_a_server
            || self.placed != Placed::InVault
            || !self.path_arguments_agree()
        {
            return None;
        }
        let path = self
            .path
            .filter(|path| !climbs(path) && self.lists_only(path))?;
        let root = opened.vault().trim_end_matches('/');
        if !root.starts_with('/') {
            return None;
        }
        let below = path.strip_prefix(root)?.strip_prefix('/')?;
        let names: Vec<&str> = parts(below).filter(|name| !name.is_empty()).collect();
        let [folder, ..] = names.as_slice() else {
            return None;
        };
        let file = names
            .last()
            .filter(|file| is_plain_markdown(&names, file))?;
        match folded_name(folder).as_str() {
            SOURCES_FOLDER => None,
            ORGANIZATION_FOLDER => self
                .organization_fits
                .filter(|fits| composed_name(fits) == composed_name(&names.join("/")))
                .map(str::to_string),
            _ => Some((*file).to_string()),
        }
    }

    /// Or the judged path may not be the written one.
    fn path_arguments_agree(&self) -> bool {
        let mut paths = path_arguments(self.arguments);
        paths
            .next()
            .is_none_or(|first| first.is_string() && paths.all(|path| path == first))
    }
}

/// Never a dot-prefixed or hidden-character part, another extension (a repository opened as a vault
/// holds a Makefile too) or a file coding agents load as their instructions.
fn is_plain_markdown(names: &[&str], file: &str) -> bool {
    names
        .iter()
        .all(|name| !name.starts_with('.') && !hides_a_character(name))
        && file
            .strip_suffix(".md")
            .is_some_and(|stem| !names_agent_instructions(stem))
}
