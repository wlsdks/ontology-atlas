//! The tool surface the server advertises: every tool's name, description, input and output
//! schema and annotations, the `initialize` instructions, and which tools each mode shows.
//!
//! The files in `surface/` are the authored source; they began as the JavaScript registry's output
//! and are now edited by hand. Each tool is sent to the agent as the text those files hold, never
//! read and written again. `pnpm docs:surface:check` is red when the documents stop matching
//! what this program lists.

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use answer_format::utf16;
use indexmap::IndexMap;
use serde::de::IgnoredAny;
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;

use crate::runtime::{Modes, ToolProfile};

const TOOLS_JSON: &str = include_str!("../surface/tools.json");
const REGISTRY_JSON: &str = include_str!("../surface/registry.json");
const INSTRUCTIONS: &str = include_str!("../surface/instructions.txt");
/// The one tool outside `tools.json`: only a server the app started for a fix lists it.
const FIX_TOOL_JSON: &str = include_str!("../surface/fix-tool.json");

/// The name of the fix session's command tool.
pub const FIX_TOOL: &str = fix_sandbox::COMMAND_TOOL;

/// One advertised tool, as `tools/list` shows it.
#[derive(Debug)]
pub struct ToolDef {
    pub name: String,
    /// The tool as the generator wrote it, which is how `tools/list` sends it.
    advertised: &'static RawValue,
    /// The names of the arguments the tool accepts, in schema order.
    pub argument_names: Vec<String>,
    /// The `readOnlyHint` annotation: a read tool.
    pub read_only: bool,
}

impl ToolDef {
    fn read(advertised: &'static RawValue) -> Result<Self, serde_json::Error> {
        let header: ToolHeader = serde_json::from_str(advertised.get())?;
        Ok(Self {
            name: header.name,
            advertised,
            argument_names: header.input_schema.properties.keys().cloned().collect(),
            read_only: header.annotations.read_only,
        })
    }

    /// The tool exactly as `tools/list` sends it, for the hash that tells a client the set changed.
    pub fn advertised_text(&self) -> &'static str {
        self.advertised.get()
    }
}

/// What the server reads of a tool in `surface/tools.json`.
#[derive(Deserialize)]
struct ToolHeader {
    name: String,
    #[serde(rename = "inputSchema", default)]
    input_schema: InputSchema,
    #[serde(default)]
    annotations: Annotations,
}

#[derive(Default, Deserialize)]
struct InputSchema {
    #[serde(default)]
    properties: IndexMap<String, IgnoredAny>,
}

#[derive(Default, Deserialize)]
struct Annotations {
    #[serde(rename = "readOnlyHint", default)]
    read_only: bool,
}

/// `surface/registry.json`.
#[derive(Deserialize)]
struct Registry {
    #[serde(rename = "serverName")]
    server_name: String,
    #[serde(rename = "serverVersion")]
    server_version: String,
    #[serde(rename = "readTools")]
    read_tools: HashSet<String>,
    #[serde(rename = "constructionTools")]
    construction_tools: HashSet<String>,
    #[serde(rename = "retiredTools")]
    retired_tools: Vec<RetiredTool>,
    #[serde(rename = "topLevelNonBlankArguments")]
    non_blank: HashMap<String, Vec<String>>,
}

#[derive(Deserialize)]
struct RetiredTool {
    name: String,
    replacement: String,
}

#[derive(Debug)]
pub struct Surface {
    tools: Vec<ToolDef>,
    by_name: HashMap<String, usize>,
    read_tools: HashSet<String>,
    retired: HashMap<String, String>,
    construction: HashSet<String>,
    non_blank: HashMap<String, Vec<String>>,
    /// `run_in_fix_worktree`, kept apart from `tools` so no other launch names it anywhere.
    fix_tool: ToolDef,
    pub server_name: String,
    pub server_version: String,
}

/// The `tools/list` result.
#[derive(Serialize)]
pub struct ToolsList<'a> {
    tools: Vec<&'a RawValue>,
}

#[derive(Debug, thiserror::Error)]
#[error("the embedded tool surface is unreadable: {0}")]
struct SurfaceError(#[from] serde_json::Error);

impl Surface {
    fn load() -> Result<Self, SurfaceError> {
        let registry: Registry = serde_json::from_str(REGISTRY_JSON)?;
        let adverts: Vec<&'static RawValue> = serde_json::from_str(TOOLS_JSON)?;
        let mut tools = Vec::with_capacity(adverts.len());
        let mut by_name = HashMap::with_capacity(adverts.len());
        for advertised in adverts {
            let tool = ToolDef::read(advertised)?;
            by_name.insert(tool.name.clone(), tools.len());
            tools.push(tool);
        }
        let fix_tool = ToolDef::read(serde_json::from_str(FIX_TOOL_JSON)?)?;
        Ok(Self {
            tools,
            by_name,
            read_tools: registry.read_tools,
            retired: registry
                .retired_tools
                .into_iter()
                .map(|tool| (tool.name, tool.replacement))
                .collect(),
            construction: registry.construction_tools,
            non_blank: registry.non_blank,
            fix_tool,
            server_name: registry.server_name,
            server_version: registry.server_version,
        })
    }

    /// The embedded surface, read on first use. The files are compiled in, so a failure is a defect
    /// of the build that the surface tests find, not a state a running server is in.
    pub fn embedded() -> &'static Surface {
        static SURFACE: OnceLock<Surface> = OnceLock::new();
        SURFACE.get_or_init(|| Surface::load().expect("the embedded tool surface is valid"))
    }

    /// A tool by name, retired ones included: the registry stays complete so the unknown-tool hint
    /// and the read-only guard see every name.
    pub fn tool(&self, name: &str) -> Option<&ToolDef> {
        self.by_name
            .get(name)
            .and_then(|position| self.tools.get(*position))
    }

    /// Every registered tool, retired ones included, that is not a read tool: the tools that write.
    #[cfg(test)]
    pub fn write_tool_names(&self) -> Vec<&str> {
        self.tools
            .iter()
            .filter(|tool| !self.read_tools.contains(&tool.name))
            .map(|tool| tool.name.as_str())
            .collect()
    }

    /// The tool that replaces a retired one, in the words the answer's note uses.
    pub fn retired_replacement(&self, name: &str) -> Option<&str> {
        self.retired.get(name).map(String::as_str)
    }

    /// The replacement of a retired name that has no tool behind it any more: a call to it runs
    /// nothing and is answered with this.
    pub fn retired_and_gone(&self, name: &str) -> Option<&str> {
        self.retired_replacement(name)
            .filter(|_| self.tool(name).is_none())
    }

    /// The arguments of `name` whose non-blank rule the server enforces before the handler runs.
    pub fn top_level_non_blank_arguments(&self, name: &str) -> &[String] {
        self.non_blank.get(name).map_or(&[], Vec::as_slice)
    }

    /// The names an unknown-tool error lists: every registered tool that is not retired, sorted.
    pub fn allowed_tool_names(&self) -> Vec<&str> {
        let mut names: Vec<&str> = self
            .tools
            .iter()
            .filter(|tool| !self.retired.contains_key(&tool.name))
            .map(|tool| tool.name.as_str())
            .collect();
        utf16::sort(&mut names);
        names
    }

    /// The tools `tools/list` shows under `modes`: not retired, read tools only in read-only mode,
    /// and only the construction set under that profile; then the fix tool in a fix session.
    pub fn tools_for_list(&self, modes: &Modes) -> Vec<&ToolDef> {
        self.tools
            .iter()
            .filter(|tool| {
                !self.retired.contains_key(&tool.name)
                    && (!modes.read_only || self.read_tools.contains(&tool.name))
                    && (modes.profile == ToolProfile::Full
                        || self.construction.contains(&tool.name))
            })
            .chain(modes.fix_commands.then_some(&self.fix_tool))
            .collect()
    }

    /// `run_in_fix_worktree`, whose arguments a fix session's call is checked against.
    pub fn fix_tool(&self) -> &ToolDef {
        &self.fix_tool
    }

    /// The `tools/list` result: each listed tool exactly as the registry advertises it.
    pub fn tools_list(&self, modes: &Modes) -> ToolsList<'_> {
        ToolsList {
            tools: self
                .tools_for_list(modes)
                .into_iter()
                .map(|tool| tool.advertised)
                .collect(),
        }
    }

    /// The `initialize` instructions: the identity line, the construction card and the guide
    /// pointer. `tools/list` is the tool inventory.
    pub fn instructions(&self) -> &'static str {
        INSTRUCTIONS
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use answer_format::json::to_string;

    fn surface() -> &'static Surface {
        Surface::embedded()
    }

    #[test]
    fn the_full_surface_lists_twenty_four_tools_and_hides_the_retired_ones() {
        let listed = surface().tools_for_list(&Modes::FULL);
        assert_eq!(listed.len(), 24);
        let read = listed.iter().filter(|tool| tool.read_only).count();
        assert_eq!((read, listed.len() - read), (13, 11));
        for retired in [
            "get_concept",
            "add_concept",
            "add_relation",
            "find_path",
            "find_neighbors",
            "list_kinds",
        ] {
            assert!(
                surface().tool(retired).is_some(),
                "{retired} is still registered"
            );
            assert!(
                listed.iter().all(|tool| tool.name != retired),
                "{retired} is not listed"
            );
            assert!(surface().retired_replacement(retired).is_some());
            assert_eq!(
                surface().retired_and_gone(retired),
                None,
                "{retired} still runs"
            );
        }
        for gone in [
            "git_status",
            "git_history",
            "git_snapshot",
            "list_constellations",
            "find_evidence",
            "find_orphans",
            "query_concepts",
            "replace_relation",
            "reclassify_concept",
        ] {
            assert!(surface().tool(gone).is_none(), "{gone} has no tool");
            assert!(
                surface().retired_and_gone(gone).is_some(),
                "{gone} answers tool_retired"
            );
        }
    }

    #[test]
    fn only_a_fix_session_lists_the_fix_tool_and_lists_it_last() {
        let named = |modes: &Modes| -> Vec<String> {
            surface()
                .tools_for_list(modes)
                .iter()
                .map(|tool| tool.name.clone())
                .collect()
        };
        assert_eq!(surface().fix_tool().name, FIX_TOOL);
        assert!(!named(&Modes::FULL).iter().any(|name| name == FIX_TOOL));
        assert!(surface().tool(FIX_TOOL).is_none());
        for profile in [ToolProfile::Full, ToolProfile::Construction] {
            let fix = Modes {
                fix_commands: true,
                profile,
                ..Modes::FULL
            };
            assert_eq!(named(&fix).last().map(String::as_str), Some(FIX_TOOL));
        }
    }

    #[test]
    fn read_only_mode_shows_read_tools_only_and_the_construction_profile_fifteen() {
        let read_only = Modes {
            read_only: true,
            ..Modes::FULL
        };
        assert!(
            surface()
                .tools_for_list(&read_only)
                .iter()
                .all(|tool| tool.read_only)
        );
        let construction = Modes {
            profile: ToolProfile::Construction,
            ..Modes::FULL
        };
        assert_eq!(surface().tools_for_list(&construction).len(), 15);
    }

    #[test]
    fn the_instructions_fit_the_window_a_host_may_keep_and_carry_no_inventory() {
        let instructions = surface().instructions();
        assert!(instructions.chars().count() <= 2048);
        assert!(instructions.contains("## Construction card"));
        assert!(instructions.contains("connection_info({guide})"));
        assert!(!instructions.contains("## Tool inventory"));
    }

    #[test]
    fn the_listed_answer_is_the_advertised_tools_joined_in_order() {
        let json = to_string(&surface().tools_list(&Modes::FULL)).expect("writes");
        assert!(json.starts_with("{\"tools\":[{\"name\":\"connection_info\""));
        assert!(json.ends_with("}]}"));
        let parsed: serde_json::Value = serde_json::from_str(&json).expect("valid JSON");
        assert_eq!(parsed["tools"].as_array().map(Vec::len), Some(24));
        let advertised: Vec<&str> = TOOLS_JSON
            .lines()
            .filter(|line| line.starts_with('{'))
            .collect();
        assert_eq!(advertised.len(), 24 + 6);
        assert!(
            json.contains(
                advertised
                    .first()
                    .copied()
                    .unwrap_or_default()
                    .trim_end_matches(',')
            )
        );
    }

    #[test]
    fn an_unknown_tool_lists_every_registered_name_that_is_not_retired_in_utf16_order() {
        let names = surface().allowed_tool_names();
        assert_eq!(names.len(), 24);
        assert!(names.windows(2).all(|pair| pair.first() < pair.get(1)));
    }

    #[test]
    fn a_tool_knows_its_arguments_in_schema_order() {
        let tool = surface().tool("list_concepts").expect("registered");
        assert_eq!(
            tool.argument_names,
            [
                "kind", "domain", "since", "offset", "mentions", "filter", "summary", "limit"
            ]
        );
        assert!(
            surface()
                .tool("list_kinds")
                .expect("registered")
                .argument_names
                .is_empty()
        );
    }

    /// A repair sentence is what an agent does next, so a tool it names must answer. A word that is
    /// a registered or retired tool, or that starts the way tool names do, must be a live tool.
    #[test]
    fn every_remedy_names_only_live_tools() {
        const TOOL_VERBS: [&str; 23] = [
            "absorb",
            "add",
            "analyze",
            "compile",
            "connect",
            "delete",
            "disconnect",
            "finalize",
            "find",
            "get",
            "git",
            "index",
            "infer",
            "inspect",
            "list",
            "merge",
            "patch",
            "query",
            "read",
            "reclassify",
            "remove",
            "rename",
            "validate",
        ];
        let live = surface().allowed_tool_names();
        let remedies = build_depth::REMEDIES
            .iter()
            .chain(meaning_findings::REMEDIES.iter());
        for (code, text) in remedies {
            for word in text
                .split(|character: char| !(character.is_ascii_alphanumeric() || character == '_'))
            {
                let Some((verb, _)) = word.split_once('_') else {
                    continue;
                };
                let names_a_tool = surface().tool(word).is_some()
                    || surface().retired_replacement(word).is_some()
                    || TOOL_VERBS.contains(&verb);
                assert!(
                    !names_a_tool || live.contains(&word),
                    "the remedy of {code} names {word}, which is not a live tool"
                );
            }
        }
    }
}
