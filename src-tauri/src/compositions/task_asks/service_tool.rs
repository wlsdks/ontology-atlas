//! Whether a tool of a connected service only reads there, as far as its name says. Nothing else tells a round so
//! before the call: what a server says of its own tools never reaches the hook.

/// Not `query`: one of a database may be given anything.
const READS: [&str; 16] = [
    "browse", "count", "describe", "fetch", "find", "get", "inspect", "list", "lookup", "read",
    "retrieve", "search", "show", "status", "view", "whoami",
];
/// What may stand before the word that reads, beside the name of the service. Of a word that is not here nobody
/// knows what it does, and one that is a verb in the name of a tool, as `file`, `message` or `pull`, is not here.
const NAMES_WHAT_IS_READ: [&str; 28] = [
    "actions",
    "api",
    "channel",
    "channels",
    "conversation",
    "conversations",
    "custom",
    "database",
    "databases",
    "documents",
    "files",
    "issue",
    "issues",
    "messages",
    "page",
    "pages",
    "project",
    "projects",
    "properties",
    "repositories",
    "repository",
    "ruleset",
    "tables",
    "task",
    "tasks",
    "threads",
    "user",
    "users",
];
/// Services whose tools begin with their name, whatever the person calls the connector.
const SERVICES: [&str; 8] = [
    "asana",
    "confluence",
    "figma",
    "github",
    "jira",
    "linear",
    "notion",
    "slack",
];
/// Any of them in a name says that the tool changes something, or that it does more than one thing.
const CHANGES: [&str; 73] = [
    "accept",
    "acknowledge",
    "add",
    "and",
    "append",
    "apply",
    "approve",
    "archive",
    "assign",
    "attach",
    "ban",
    "cancel",
    "clear",
    "clone",
    "close",
    "complete",
    "configure",
    "convert",
    "create",
    "delete",
    "deploy",
    "destroy",
    "disable",
    "dismiss",
    "duplicate",
    "edit",
    "enable",
    "exec",
    "execute",
    "insert",
    "install",
    "invite",
    "invoke",
    "join",
    "leave",
    "manage",
    "mark",
    "merge",
    "modify",
    "move",
    "mutate",
    "or",
    "overwrite",
    "patch",
    "publish",
    "purge",
    "put",
    "reject",
    "remove",
    "rename",
    "reopen",
    "replace",
    "reset",
    "resolve",
    "restore",
    "revert",
    "save",
    "send",
    "set",
    "start",
    "stop",
    "submit",
    "subscribe",
    "sync",
    "then",
    "trigger",
    "unarchive",
    "unlink",
    "update",
    "upload",
    "upsert",
    "write",
    "zap",
];

/// `getIssue`, `get_issue` and `get-issue` are the same words.
fn words(name: &str) -> Vec<String> {
    let letters: Vec<char> = name.chars().collect();
    let mut words = vec![String::new()];
    for (at, &letter) in letters.iter().enumerate() {
        let before = at.checked_sub(1).and_then(|at| letters.get(at));
        let after = letters.get(at + 1);
        let begins_a_word = letter.is_uppercase()
            && (before.is_some_and(|before| before.is_lowercase() || before.is_numeric())
                || after.is_some_and(|after| after.is_lowercase()));
        if begins_a_word || !letter.is_alphanumeric() {
            words.push(String::new());
        }
        if let (true, Some(word)) = (letter.is_alphanumeric(), words.last_mut()) {
            word.extend(letter.to_lowercase());
        }
    }
    words.retain(|word| !word.is_empty());
    words
}

/// Whether these words name nothing but what is read.
fn name_what_is_read(mut words: &[String]) -> bool {
    loop {
        words = match words {
            [] => return true,
            [pull, request, rest @ ..] if pull == "pull" && request.starts_with("request") => rest,
            [word, rest @ ..] if NAMES_WHAT_IS_READ.contains(&word.as_str()) => rest,
            _ => return false,
        };
    }
}

/// `words` without the name of its service in front.
fn after_its_service<'a>(words: &'a [String], server: &str) -> &'a [String] {
    if let [first, rest @ ..] = words
        && SERVICES.contains(&first.as_str())
    {
        return rest;
    }
    let server = as_tools_are_named(server).replace('_', "");
    let mut ends = 1..=words.len();
    let named = ends.find(|end| {
        words
            .get(..*end)
            .is_some_and(|words| words.concat() == server)
    });
    named.and_then(|end| words.get(end..)).unwrap_or(words)
}

/// A tool of a connected service, by the name it has there.
#[derive(Debug, PartialEq, Eq)]
pub(super) struct ServiceTool<'a> {
    name: &'a str,
    /// As the person calls it.
    server: &'a str,
}

impl<'a> ServiceTool<'a> {
    /// `None` where `tool` is of none of `servers`.
    pub(super) fn of(tool: &'a str, servers: &'a [String]) -> Option<Self> {
        let of_a_server = tool.strip_prefix(super::round_judge::OF_A_SERVER)?;
        let alike = as_tools_are_named(of_a_server);
        let tools = servers.iter().filter_map(|server| {
            let as_named = as_tools_are_named(server);
            let rest = alike.strip_prefix(&as_named)?.strip_prefix("__")?;
            let name = of_a_server.get(of_a_server.len().checked_sub(rest.len())?..)?;
            Some(Self { name, server })
        });
        // One server may be called as another and more.
        tools.min_by_key(|tool| tool.name.len())
    }

    /// A name that says nothing of it, or two things, does not.
    pub(super) fn says_that_it_only_reads(&self) -> bool {
        let words = words(self.name);
        let is = |known: &[&str], word: &String| known.contains(&word.as_str());
        let own = after_its_service(&words, self.server);
        let reads_at = own.iter().position(|word| is(&READS, word));
        let before = reads_at.and_then(|at| own.get(..at));
        !words.iter().any(|word| is(&CHANGES, word)) && before.is_some_and(name_what_is_read)
    }
}

/// As a tool of the server is called: two names that differ in nothing else are one there.
pub(super) fn as_tools_are_named(server: &str) -> String {
    let letters = server.trim().chars();
    letters
        .map(|letter| match letter {
            _ if letter.is_ascii_alphanumeric() => letter.to_ascii_lowercase(),
            _ => '_',
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reads_at(server: &str, name: &str) -> bool {
        ServiceTool { name, server }.says_that_it_only_reads()
    }

    #[test]
    fn a_tool_reads_only_where_its_name_says_so_and_says_nothing_else() {
        for reads in [
            "search",
            "get_issue",
            "getIssue",
            "API-get-page",
            "notion-search",
            "list_updates",
            "read_file",
            "get_workflow_run",
            "list_release_notes",
            "fetchURL",
            "describeHTTPStatus",
            "conversations_list",
            "get_post",
            "get_commit",
        ] {
            assert!(reads_at("Tracker", reads), "{reads}");
        }
        // Of the servers that Atlas offers, each by the name of its own list of tools.
        for reads in [
            "issue_read",
            "pull_request_read",
            "repository_ruleset_read",
            "custom_properties_read",
            "projects_get",
            "projects_list",
            "actions_get",
            "actions_list",
            "get_job_logs",
            "list_issues",
            "search_code",
        ] {
            assert!(reads_at("GitHub", reads), "{reads}");
        }
        for (service, reads) in [
            ("Slack", "slack_list_channels"),
            ("Our Slack", "slack_read_channel"),
            ("linear", "linear_list_issues"),
            ("Asana", "asana_get_task"),
            ("Ticket Desk", "ticket_desk_list"),
            ("Ticket Desk", "ticketdesk_search"),
        ] {
            assert!(reads_at(service, reads), "{reads}");
        }
        for other in [
            "delete_issue",
            "send_message",
            "sendMessage",
            "get_or_create_page",
            "find_and_replace",
            "mark_as_read",
            "read_then_archive",
            "search_replace",
            "run_query",
            "post_search",
            "getAndDeleteIssue",
            "issue",
            "",
            "getdelete",
            "updateListItem",
            "execute_read",
            "comment_on_view",
            "resolve_and_get",
            "copy_list",
            "drop_view",
            "kill_query",
            "terminate_and_list",
            "truncate_list",
            "grant_view",
            "revokeView",
            "promote_status",
            "message_list",
            "query",
            "query_database",
        ] {
            assert!(!reads_at("Tracker", other), "{other}");
        }
        for changes in [
            "issue_write",
            "sub_issue_write",
            "label_write",
            "projects_write",
            "actions_run_trigger",
            "pull_request_review_write",
            "assign_copilot_to_issue",
            "request_copilot_review",
            "pull_view",
            "request_list",
            "issue_refund_status",
            "fork_repository",
            "star_repository",
            "github_drop_view",
            "ticket_desk_drop_view",
        ] {
            assert!(!reads_at("GitHub", changes), "{changes}");
        }
        assert!(!reads_at("Ticket Desk", "desk_list"), "a part of a name");
    }

    #[test]
    fn a_tool_has_the_name_it_has_at_a_server_that_was_handed_over() {
        let servers = ["Issue Tracker".to_owned(), "issue_tracker__get".to_owned()];
        let name = |tool: &str| ServiceTool::of(tool, &servers).map(|tool| tool.name.to_owned());
        assert_eq!(
            name("mcp__Issue_Tracker__search").as_deref(),
            Some("search")
        );
        assert_eq!(
            name("mcp__issue-tracker__get__delete").as_deref(),
            Some("delete")
        );
        assert_eq!(name("mcp__other__search"), None);
        assert_eq!(name("search"), None);
    }
}
