use atlas_contract::wire;
use confined_files::{composed_name, folded_name, names_agent_instructions};

use crate::facts::{Fact, JudgeFacts, Placed, now};
use crate::judge::Change;
use crate::opened_folders::{OpenedFolders, climbs, hides_a_character, parts, trimmed};
use crate::tool_table::{Arguments, ToolRule, Unasked, is_confirmed, rule_of};
use crate::verdict::Because;
use crate::{path_arguments, reads_stay_inside};

/// The folder of source material every organization quote is checked against.
const SOURCES_FOLDER: &str = "sources";
/// The folder whose documents Atlas judges by their shape before any other rule.
const ORGANIZATION_FOLDER: &str = "organization";

mod reads;

pub use reads::PlainCommand;

/// The one tool of the hand that changes nothing. Any other counts as an act, also one named later.
const LOOK: &str = "look";
const EDIT: &str = "edit";
const RUN: &str = "execute";
const SWITCH_MODE: &str = "switch_mode";
/// Kinds of a tool that changes no file.
const READING_KINDS: [&str; 4] = [reads::READ, reads::SEARCH, "fetch", "think"];

#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Review {
    Permission,
    OntologyWrite,
}

impl Review {
    /// A tool of the Atlas server that no line calls a read writes.
    pub fn of(tool: Option<&str>, atlas_server: Option<&str>) -> Self {
        let tool = tool.zip(atlas_server);
        match tool.and_then(|(tool, server)| server_tool(tool, server)) {
            Some(tool) if !matches!(rule_of(tool), Some(ToolRule::Reads)) => Self::OntologyWrite,
            _ => Self::Permission,
        }
    }
}

/// The tool of `server` a machine name names, without the server.
pub(crate) fn server_tool<'a>(tool: &'a str, server: &str) -> Option<&'a str> {
    let named = tool.strip_prefix("mcp__")?;
    let named = named.strip_prefix(server).filter(|_| !server.is_empty())?;
    let tool = named.strip_prefix("__")?;
    (!tool.is_empty() && !tool.contains("__")).then_some(tool)
}

/// Whether the tool's name is the call's own, or may be the words of a shell command.
#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolName {
    Verified,
    Stated,
}

/// What a hosted agent asks over its protocol before one tool call.
#[derive(Debug, Clone, Copy)]
pub struct HostedCall<'a> {
    pub tool: Option<&'a str>,
    pub name_is: ToolName,
    pub kind: Option<&'a str>,
    pub review: Review,
    /// The first path its arguments name.
    pub path: Option<&'a str>,
    /// The files it lists beside its arguments.
    pub listed: &'a [&'a str],
    pub arguments: &'a Arguments,
    /// The name the session gave the Atlas server; `None` when it has none.
    pub atlas_server: Option<&'a str>,
    /// The name of the server by which this session's agent uses the person's apps; `None` when Atlas
    /// handed it none.
    pub hand_server: Option<&'a str>,
}

/// What a call of the hand does to an app.
pub(crate) enum HandUse {
    Looks,
    Acts,
}

enum Effect {
    RemovesNothing,
    Removes(String),
}

impl HostedCall<'_> {
    pub(crate) fn hand_use(&self) -> Option<HandUse> {
        let tool = server_tool(self.tool?, self.hand_server?)?;
        (!self.may_be_a_commands_words()).then_some(match tool {
            LOOK => HandUse::Looks,
            _ => HandUse::Acts,
        })
    }

    /// Whether it goes in one place and not in another.
    pub(crate) fn turns_on_its_place(&self) -> bool {
        const WITH_A_RULE: [Placed; 3] = [Placed::InVault, Placed::CodeFolder, Placed::FixWorktree];
        self.reads_in(Placed::Elsewhere).is_none()
            && WITH_A_RULE
                .iter()
                .any(|place| self.reads_in(*place).is_some() || self.fix_edit(*place).is_some())
    }

    /// What the request changes when its rule needs no card.
    pub(crate) fn change(
        &self,
        opened: &OpenedFolders,
        facts: &JudgeFacts<'_>,
    ) -> Result<Change, Because> {
        let (target, effect) = self.allowed(opened, facts)?;
        let is_edit = self.review == Review::Permission && self.kind == Some(EDIT);
        let edited = self.path.filter(|path| is_edit && !path.is_empty());
        Ok(Change {
            target,
            removes: match effect {
                Effect::RemovesNothing => None,
                Effect::Removes(removed) => Some(removed),
            },
            copied: edited.map(str::to_string).into_iter().collect(),
        })
    }

    /// The file, below the vault, a change names there outside `organization/`.
    pub(crate) fn changes_outside_the_organization(
        &self,
        opened: &OpenedFolders,
    ) -> Option<String> {
        if self.kind.is_some_and(|kind| READING_KINDS.contains(&kind)) {
            return None;
        }
        let names = opened.names_below_the_vault(self.path?)?;
        let mut resolved = Vec::new();
        let climbs_out = names.iter().any(|name| match *name {
            "." => false,
            ".." => resolved.pop().is_none(),
            name => {
                resolved.push(name);
                false
            }
        });
        let stays = !climbs_out
            && resolved
                .first()
                .is_some_and(|folder| folded_name(folder) == ORGANIZATION_FOLDER);
        (!stays).then(|| names.join("/"))
    }

    fn allowed(
        &self,
        opened: &OpenedFolders,
        facts: &JudgeFacts<'_>,
    ) -> Result<(String, Effect), Because> {
        if self.kind == Some(SWITCH_MODE) {
            return Err(Because::Rule);
        }
        let Some(tool) = self.atlas_tool() else {
            return Ok((self.vault_edit(opened, facts)?, Effect::RemovesNothing));
        };
        self.of_the_atlas_server(tool, opened)
            .map(|effect| (tool.to_string(), effect))
            .ok_or(Because::Rule)
    }

    fn of_the_atlas_server(&self, tool: &str, opened: &OpenedFolders) -> Option<Effect> {
        if self.may_be_a_commands_words() {
            return None;
        }
        match (self.review, rule_of(tool)?) {
            (Review::Permission, ToolRule::Reads) => {
                reads_stay_inside(self.arguments, opened).then_some(Effect::RemovesNothing)
            }
            (Review::OntologyWrite, ToolRule::Writes { unasked, .. }) => {
                self.atlas_write(&unasked, opened)
            }
            _ => None,
        }
    }

    /// A shell call's title is its command, which may spell a tool's name.
    fn may_be_a_commands_words(&self) -> bool {
        self.kind == Some(RUN) && self.name_is == ToolName::Stated
    }

    /// The tool of the Atlas server the request names, without its server.
    fn atlas_tool(&self) -> Option<&str> {
        server_tool(self.tool?, self.atlas_server?)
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
    pub(crate) fn fix_edit(&self, placed: Placed) -> Option<String> {
        let is_of_a_server = self.tool.is_some_and(|tool| tool.starts_with("mcp__"));
        if self.review != Review::Permission
            || self.kind != Some(EDIT)
            || placed != Placed::FixWorktree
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

    /// The file an edit of plain Markdown in the vault changes, by a tool of the agent's own.
    fn vault_edit(
        &self,
        opened: &OpenedFolders,
        facts: &JudgeFacts<'_>,
    ) -> Result<String, Because> {
        let is_of_a_server = self.tool.is_some_and(|tool| tool.starts_with("mcp__"));
        if self.review != Review::Permission
            || self.kind != Some(EDIT)
            || is_of_a_server
            || !self.path_arguments_agree()
        {
            return Err(Because::Rule);
        }
        let placed = now(facts.place).map_err(|why| Because::Unknown {
            fact: Fact::Place,
            why,
        })?;
        if placed != Placed::InVault {
            return Err(Because::Rule);
        }
        let names = self.markdown_below(opened).ok_or(Because::Rule)?;
        let (Some(folder), Some(file)) = (names.first(), names.last()) else {
            return Err(Because::Rule);
        };
        match folded_name(folder).as_str() {
            SOURCES_FOLDER => Err(Because::Rule),
            ORGANIZATION_FOLDER => now(facts.organization_fits)
                .map_err(|why| Because::Unknown {
                    fact: Fact::OrganizationFits,
                    why,
                })?
                .filter(|fits| composed_name(fits) == composed_name(&names.join("/")))
                .map(str::to_string)
                .ok_or(Because::Rule),
            _ => Ok((*file).to_string()),
        }
    }

    /// The names of the one plain Markdown file the request edits, from the vault down.
    fn markdown_below(&self, opened: &OpenedFolders) -> Option<Vec<&str>> {
        let path = self
            .path
            .filter(|path| !climbs(path) && self.lists_only(path))?;
        let root = opened.vault().trim_end_matches('/');
        if !root.starts_with('/') {
            return None;
        }
        let below = path.strip_prefix(root)?.strip_prefix('/')?;
        let names: Vec<&str> = parts(below).filter(|name| !name.is_empty()).collect();
        names
            .last()
            .is_some_and(|file| is_plain_markdown(&names, file))
            .then_some(names)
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
