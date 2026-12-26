//! Whether a tool of a connected service only reads there, as far as its name says. Nothing else tells a round so
//! before the call: what a server says of its own tools never reaches the hook.

/// Not `query`: one of a database may be given anything.
const READS: [&str; 16] = [
    "browse", "count", "describe", "fetch", "find", "get", "inspect", "list", "lookup", "read",
    "retrieve", "search", "show", "status", "view", "whoami",
];
/// All that may stand before the word that reads. Of a word that is not here nobody knows what it does, and
/// one that is also a verb, as `file` and `message` are, is not here.
const NAMES_WHAT_IS_READ: [&str; 15] = [
    "api",
    "channels",
    "conversations",
    "databases",
    "documents",
    "files",
    "issues",
    "messages",
    "notion",
    "pages",
    "projects",
    "repositories",
    "tables",
    "threads",
    "users",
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

/// A name that says nothing of it, or two things, does not.
pub(super) fn says_that_it_only_reads(tool: &str) -> bool {
    let words = words(tool);
    let is = |known: &[&str], word: &String| known.contains(&word.as_str());
    let Some(reads_at) = words.iter().position(|word| is(&READS, word)) else {
        return false;
    };
    let mut before = words.iter().take(reads_at);
    !words.iter().any(|word| is(&CHANGES, word)) && before.all(|word| is(&NAMES_WHAT_IS_READ, word))
}

/// The name a tool has at its own server. `None` where it is of none of `servers`.
pub(super) fn name_at_its_server<'a>(tool: &'a str, servers: &[String]) -> Option<&'a str> {
    let of_a_server = tool.strip_prefix(super::round_judge::OF_A_SERVER)?;
    let alike = as_tools_are_named(of_a_server);
    let names = servers.iter().filter_map(|server| {
        let server = as_tools_are_named(server);
        let rest = alike.strip_prefix(&server)?.strip_prefix("__")?;
        of_a_server.get(of_a_server.len().checked_sub(rest.len())?..)
    });
    // One server may be called as another and more.
    names.min_by_key(|name| name.len())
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
            assert!(says_that_it_only_reads(reads), "{reads}");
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
            assert!(!says_that_it_only_reads(other), "{other}");
        }
    }

    #[test]
    fn a_tool_has_the_name_it_has_at_a_server_that_was_handed_over() {
        let servers = ["Issue Tracker".to_owned(), "issue_tracker__get".to_owned()];
        let name = |tool: &str| name_at_its_server(tool, &servers).map(str::to_owned);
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
