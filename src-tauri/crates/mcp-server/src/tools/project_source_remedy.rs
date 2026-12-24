//! `agent_brief.projectSourceRemedy`: the exact call that performs the next action a project's
//! source view names, so an agent runs it and a screen renders one button from the same table. The
//! action ids are the receipt's; this adds no vocabulary.

use project_source::SourceView;
use serde::Serialize;

const CONTRACT: &str = "projectSourceRemedy:v1";
const CONNECT_TOOL: &str = "connect_project_source";
const DISCONNECT_TOOL: &str = "disconnect_project_source";

/// What a person still has to supply before the remedy can run: nothing (one confirmed call
/// finishes it), a folder chosen by hand, or meaning written into a node.
#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
enum RequiresHuman {
    None,
    PathChoice,
    Authoring,
}

#[derive(Clone, Copy)]
struct Remedy {
    tool: &'static str,
    automatable: bool,
    requires_human: RequiresHuman,
    infer_root: bool,
}

#[expect(
    clippy::option_option,
    reason = "the outer None is not asked or not read, the inner None is asked and empty"
)]
/// The remedy of each action the receipt names; `Some(None)` is an action that needs no call.
fn remedy_of(action_id: &str) -> Option<Option<Remedy>> {
    let connect = |infer_root| Remedy {
        tool: CONNECT_TOOL,
        automatable: true,
        requires_human: RequiresHuman::None,
        infer_root,
    };
    let author = Remedy {
        tool: "patch_concept",
        automatable: false,
        requires_human: RequiresHuman::Authoring,
        infer_root: false,
    };
    Some(Some(match action_id {
        "connect_source" | "repair_source_binding" => connect(true),
        "measure_source" | "remeasure_source" => connect(false),
        "review_inventory_limit" => Remedy {
            tool: CONNECT_TOOL,
            automatable: false,
            requires_human: RequiresHuman::PathChoice,
            infer_root: false,
        },
        "record_source_role" | "repair_source_path" => author,
        "use_current_evidence" => return Some(None),
        _ => return None,
    }))
}

#[derive(Serialize)]
#[serde(untagged)]
enum CallArguments<'a> {
    Connect {
        #[serde(rename = "projectSlug")]
        project_slug: &'a str,
        confirm: bool,
    },
    Patch {
        slug: &'a str,
    },
}

#[derive(Serialize)]
struct Call<'a> {
    name: &'static str,
    arguments: CallArguments<'a>,
}

#[derive(Serialize)]
struct Undo<'a> {
    tool: Call<'a>,
}

#[expect(
    clippy::struct_excessive_bools,
    reason = "each flag is an independent fact the answer reports, not a state of one machine"
)]
#[derive(Serialize)]
pub struct ProjectSourceRemedy<'a> {
    contract: &'static str,
    #[serde(rename = "actionId")]
    action_id: &'a str,
    resolvable: bool,
    automatable: bool,
    #[serde(rename = "requiresHuman")]
    requires_human: RequiresHuman,
    #[serde(rename = "requiresConfirm")]
    requires_confirm: bool,
    #[serde(rename = "inferRoot")]
    infer_root: bool,
    tool: Option<Call<'a>>,
    undo: Option<Undo<'a>>,
}

/// Reversal is part of the prescription: disconnecting undoes a connect.
fn disconnect(project_slug: &str) -> Undo<'_> {
    Undo {
        tool: Call {
            name: DISCONNECT_TOOL,
            arguments: CallArguments::Connect {
                project_slug,
                confirm: true,
            },
        },
    }
}

pub fn project_source_remedy(view: &SourceView) -> ProjectSourceRemedy<'_> {
    let action_id = view.next_action.id.as_str();
    let project_slug = view.project_slug.as_str();
    let unresolvable = |undo| ProjectSourceRemedy {
        contract: CONTRACT,
        action_id,
        resolvable: false,
        automatable: false,
        requires_human: RequiresHuman::None,
        requires_confirm: false,
        infer_root: false,
        tool: None,
        undo,
    };
    let remedy = match remedy_of(action_id) {
        None => return unresolvable(None),
        Some(None) => return unresolvable(Some(disconnect(project_slug))),
        Some(Some(remedy)) => remedy,
    };
    let connects = remedy.tool == CONNECT_TOOL;
    let arguments = if connects {
        CallArguments::Connect {
            project_slug,
            confirm: true,
        }
    } else {
        CallArguments::Patch {
            slug: view.next_action.target.as_deref().unwrap_or(project_slug),
        }
    };
    ProjectSourceRemedy {
        contract: CONTRACT,
        action_id,
        resolvable: true,
        automatable: remedy.automatable,
        requires_human: remedy.requires_human,
        requires_confirm: connects,
        infer_root: remedy.infer_root,
        tool: Some(Call {
            name: remedy.tool,
            arguments,
        }),
        undo: connects.then(|| disconnect(project_slug)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use project_source::ActionRef;

    fn view(action: &str, target: Option<&str>) -> SourceView {
        SourceView {
            contract_version: 1,
            project_slug: "shop".to_string(),
            status: "bound".to_string(),
            currentness: "unavailable",
            measured_at: None,
            top_gap: None,
            next_action: ActionRef {
                id: action.to_string(),
                target: target.map(str::to_string),
            },
            binding_cardinality: 0,
            receipt: None,
            live: None,
        }
    }

    fn json(view: &SourceView) -> serde_json::Value {
        serde_json::to_value(project_source_remedy(view)).expect("serializes")
    }

    #[test]
    fn a_connect_action_names_the_confirmed_call_and_its_undo() {
        let remedy = json(&view("connect_source", None));
        assert_eq!(remedy["resolvable"], true);
        assert_eq!(remedy["inferRoot"], true);
        assert_eq!(remedy["requiresConfirm"], true);
        assert_eq!(
            remedy["tool"],
            serde_json::json!({"name": "connect_project_source", "arguments": {"projectSlug": "shop", "confirm": true}})
        );
        assert_eq!(remedy["undo"]["tool"]["name"], "disconnect_project_source");
    }

    #[test]
    fn an_authoring_action_patches_its_target_and_has_no_undo() {
        let remedy = json(&view("repair_source_path", Some("capabilities/pay")));
        assert_eq!(remedy["requiresHuman"], "authoring");
        assert_eq!(remedy["requiresConfirm"], false);
        assert_eq!(
            remedy["tool"]["arguments"],
            serde_json::json!({"slug": "capabilities/pay"})
        );
        assert_eq!(remedy["undo"], serde_json::Value::Null);
    }

    #[test]
    fn current_evidence_needs_no_call_and_an_unknown_action_has_no_remedy() {
        let current = json(&view("use_current_evidence", None));
        assert_eq!(current["resolvable"], false);
        assert_eq!(current["tool"], serde_json::Value::Null);
        assert_eq!(current["undo"]["tool"]["name"], "disconnect_project_source");
        let unknown = json(&view("something_else", None));
        assert_eq!(unknown["undo"], serde_json::Value::Null);
    }

    #[test]
    fn every_action_a_source_view_can_name_has_a_remedy_this_server_runs() {
        let surface = crate::surface::Surface::embedded();
        let served = surface.allowed_tool_names();
        for action in project_source::SOURCE_ACTION_IDS {
            let remedy = remedy_of(action);
            assert!(remedy.is_some(), "{action} is not in the remedy table");
            let Some(remedy) = remedy.flatten() else {
                assert_eq!(action, "use_current_evidence", "{action} names no call");
                continue;
            };
            assert!(served.contains(&remedy.tool), "{action} -> {}", remedy.tool);
        }
        assert!(served.contains(&DISCONNECT_TOOL));
    }
}
