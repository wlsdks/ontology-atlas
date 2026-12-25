use serde_json::Value;

use super::{ToolRule, Unasked, rule_of};

fn surface(text: &str) -> Value {
    serde_json::from_str(text).expect("the server's surface is JSON")
}

fn names(tools: &Value) -> impl Iterator<Item = &str> {
    let tools = tools.as_array().expect("tools").iter();
    tools.map(|tool| tool["name"].as_str().expect("a name"))
}

/// A retired tool is out of the server's list and still answered.
#[test]
fn every_tool_of_the_server_has_its_verdict() {
    let listed = surface(include_str!("../../mcp-server/surface/tools.json"));
    let registry = surface(include_str!("../../mcp-server/surface/registry.json"));
    let mut read = 0;
    for tool in names(&listed).chain(names(&registry["retiredTools"])) {
        assert!(
            rule_of(tool).is_some(),
            "`{tool}` has no line in `rule_of`: say when it applies without a card"
        );
        read += 1;
    }
    assert!(read > 25, "the server's surface names only {read} tools");
}

#[test]
fn a_tool_reads_here_only_when_the_server_says_that_it_does() {
    let listed = surface(include_str!("../../mcp-server/surface/tools.json"));
    for tool in listed.as_array().expect("tools") {
        let name = tool["name"].as_str().expect("a name");
        assert_eq!(
            matches!(rule_of(name), Some(ToolRule::Reads)),
            tool["annotations"]["readOnlyHint"] == true,
            "{name}"
        );
    }
}

#[test]
fn a_tool_nobody_listed_has_no_rule_and_a_removal_is_never_free() {
    assert!(rule_of("future_write").is_none());
    for tool in ["delete_concept", "merge_concepts"] {
        assert!(
            matches!(
                rule_of(tool),
                Some(ToolRule::Writes {
                    unasked: Unasked::WithinBudget { .. },
                    ..
                })
            ),
            "{tool}"
        );
    }
    assert!(matches!(
        rule_of("absorb_document"),
        Some(ToolRule::Writes {
            unasked: Unasked::Never,
            ..
        })
    ));
}
