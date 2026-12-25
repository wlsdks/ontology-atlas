//! The reads and the fix edits that go without a card, in the cases the page's own rules had.

use agent_writes::{
    Arguments, Copies, HostedRequest, HostedVerdict, OpenedFolders, Placed, PlainCommand, ReadIn,
    Review, ToolName, TurnRemovals, first_path,
};
use serde_json::{Value, json};

const FILE: &str = "/code/src/app.ts";
const FOLDER: &str = "/code";
const FIX: &str = "/fix/repo/src/app.ts";

struct Asked<'a> {
    tool: Option<&'a str>,
    kind: Option<&'a str>,
    placed: Placed,
    listed: &'a [&'a str],
    review: Review,
    input: Value,
}

fn asked<'a>(tool: Option<&'a str>, kind: &'a str, placed: Placed, input: Value) -> Asked<'a> {
    Asked {
        tool,
        kind: Some(kind),
        placed,
        listed: &[],
        review: Review::Permission,
        input,
    }
}

impl Asked<'_> {
    fn verdict(&self) -> HostedVerdict {
        self.verdict_beside(Some("atlas-vault"))
    }

    fn verdict_beside(&self, atlas_server: Option<&str>) -> HostedVerdict {
        let arguments: &Arguments = self.input.as_object().expect("arguments");
        let request = HostedRequest {
            tool: self.tool,
            name_is: ToolName::Stated,
            kind: self.kind,
            review: self.review,
            path: first_path(arguments),
            listed: self.listed,
            placed: self.placed,
            arguments,
            atlas_server,
            organization_fits: None,
            removals: TurnRemovals::Counted { so_far: 0 },
        };
        let opened = OpenedFolders::new("/vault", None);
        let by_place = request.goes_by_its_place();
        by_place.unwrap_or_else(|| request.write_verdict(&opened, |_| Copies::EveryFile))
    }

    fn reads(&self) -> Option<ReadIn> {
        match self.verdict() {
            HostedVerdict::Reads { place } => Some(place),
            _ => None,
        }
    }
}

fn in_vault(kind: &str, input: Value) -> Option<ReadIn> {
    asked(None, kind, Placed::InVault, input).reads()
}

fn atlas_read(path: &str) -> Option<ReadIn> {
    let tool = Some("mcp__atlas-vault__read_source");
    asked(tool, "other", Placed::Elsewhere, json!({ "path": path })).reads()
}

fn in_code(tool: &str, kind: &str, input: Value) -> Option<ReadIn> {
    asked(Some(tool), kind, Placed::CodeFolder, input).reads()
}

#[test]
fn a_look_inside_the_open_folder_goes_and_anything_else_there_does_not() {
    let note = json!({ "file_path": "/vault/notes.md" });
    assert_eq!(in_vault("read", note.clone()), Some(ReadIn::OpenFolder));
    for placed in [Placed::HiddenInVault, Placed::FixWorktree] {
        let search = asked(None, "search", placed, note.clone());
        assert_eq!(search.reads(), Some(ReadIn::OpenFolder), "{placed:?}");
    }
    assert_eq!(in_vault("edit", note.clone()), None);
    assert_eq!(in_vault("fetch", note.clone()), None);
    let mut unknown = asked(None, "read", Placed::InVault, note.clone());
    unknown.kind = None;
    assert_eq!(unknown.verdict(), HostedVerdict::Asks);
    let outside = asked(None, "read", Placed::Elsewhere, note);
    assert_eq!(outside.verdict(), HostedVerdict::Asks);
}

#[test]
fn a_search_whose_other_words_lead_out_of_the_open_folder_asks() {
    for (name, told) in [
        ("pattern", "/Users/me/.ssh/*"),
        ("pattern", "~/.aws/*"),
        ("pattern", "../../*"),
        ("pattern", "C:\\Users\\*"),
        ("glob", "/etc/*"),
    ] {
        let input = json!({ "path": "/vault", name: told });
        assert_eq!(in_vault("search", input), None, "{told}");
    }
    let below = json!({ "path": "/vault", "pattern": "**/*.md" });
    assert_eq!(in_vault("search", below), Some(ReadIn::OpenFolder));
}

#[test]
fn an_atlas_read_goes_where_its_path_can_only_be_in_the_vault() {
    let tool = Some("mcp__atlas-vault__validate_vault");
    let without_a_path = asked(tool, "other", Placed::Elsewhere, json!({}));
    assert_eq!(without_a_path.reads(), Some(ReadIn::OpenFolder));
    let command = asked(tool, "execute", Placed::Elsewhere, json!({}));
    assert_eq!(command.reads(), None, "a command that spells the tool");
    for path in [
        "sources/a.md",
        "notes/v1.2.md",
        "a b/c.md",
        "a..b/c.md",
        "capabilities\\refund.md",
    ] {
        assert_eq!(atlas_read(path), Some(ReadIn::OpenFolder), "{path}");
    }
    for path in [
        "../secrets.md",
        "a/../../b.md",
        "a\\..\\b.md",
        "..",
        "/elsewhere/a.md",
        "C:\\Users\\x\\a.md",
        "C:a.md",
        "\\\\server\\share\\a.md",
        "\\a.md",
        "~/a.md",
        "~root/a.md",
        " /etc/passwd",
        "a.md ",
        "a.md\n/etc/passwd",
    ] {
        assert_eq!(atlas_read(path), None, "{path:?}");
    }
}

#[test]
fn an_atlas_write_and_a_tool_atlas_does_not_know_are_no_reads() {
    for tool in ["add_concepts", "a_tool_of_tomorrow"] {
        let named = format!("mcp__atlas-vault__{tool}");
        for kind in ["read", "other"] {
            let mut request = asked(Some(&named), kind, Placed::InVault, json!({}));
            assert_eq!(request.reads(), None, "{tool}");
            request.review = Review::OntologyWrite;
            assert_eq!(request.reads(), None, "{tool}");
        }
    }
}

#[test]
fn a_plain_look_into_the_code_folder_goes() {
    let read = json!({ "file_path": FILE, "offset": 1, "limit": 200 });
    assert_eq!(in_code("Read", "read", read), Some(ReadIn::CodeFolder));
    for (tool, input) in [
        (
            "Grep",
            json!({ "pattern": "createSession\\(", "glob": "*.js", "-n": true, "head_limit": 50 }),
        ),
        ("Glob", json!({ "pattern": "**/*.ts" })),
        ("Glob", json!({ "pattern": ".github/workflows/*.yml" })),
        (
            "Grep",
            json!({ "pattern": "\\.env|api_key", "glob": "*.js" }),
        ),
    ] {
        let mut input = input;
        input["path"] = json!(FOLDER);
        let told = input.to_string();
        assert_eq!(
            in_code(tool, "search", input),
            Some(ReadIn::CodeFolder),
            "{told}"
        );
    }
    let of_atlas = json!({ "rootPath": FOLDER, "sourceReads": [{ "path": "index.js" }] });
    let tool = "mcp__atlas-vault__analyze_repo_structure";
    assert_eq!(
        in_code(tool, "other", of_atlas.clone()),
        Some(ReadIn::CodeFolder)
    );
    let request = asked(Some(tool), "other", Placed::CodeFolder, of_atlas);
    assert_eq!(request.verdict_beside(None), HostedVerdict::Asks);
}

#[test]
fn a_look_into_the_code_folder_that_could_open_something_else_asks() {
    for (tool, input) in [
        ("Glob", json!({ "pattern": "/Users/me/.ssh/*" })),
        ("Glob", json!({ "pattern": "../other/**" })),
        ("Glob", json!({ "pattern": "~/.aws/*" })),
        (
            "Grep",
            json!({ "pattern": "x", "options": { "path": "/etc" } }),
        ),
        ("Grep", json!({ "pattern": "x\u{200b}" })),
        ("Grep", json!({ "pattern": "KEY", "glob": ".env" })),
        ("Glob", json!({ "pattern": "**/.*" })),
        ("Glob", json!({ "pattern": ".git/**" })),
        ("Grep", json!({ "pattern": "KEY", "glob": "**/.env*" })),
        ("Grep", json!({ "pattern": "KEY", "glob": "*.{js,.env}" })),
        ("Glob", json!({ "pattern": "config/.aws/*" })),
        ("Glob", json!({ "pattern": "**/*secret*" })),
        ("Glob", json!({ "pattern": "**/deploy_key" })),
        ("Grep", json!({ "pattern": "KEY", "glob": "*.env" })),
    ] {
        let mut input = input;
        input["path"] = json!(FOLDER);
        let told = input.to_string();
        assert_eq!(in_code(tool, "search", input), None, "{told}");
    }
    for input in [
        json!({ "file_path": FILE, "path": "/code/.env" }),
        json!({ "file_path": FILE, "pattern": "**/*" }),
        json!({ "file_path": FILE, "options": { "path": "/etc" } }),
        json!({ "file_path": format!("{FILE} ") }),
        json!({ "file_path": format!("{FILE}\u{200b}") }),
        json!({}),
    ] {
        let told = input.to_string();
        assert_eq!(in_code("Read", "read", input), None, "{told}");
    }
    let file = json!({ "file_path": FILE });
    assert_eq!(in_code("Read", "edit", file.clone()), None);
    assert_eq!(in_code("Read", "execute", file.clone()), None);
    assert_eq!(
        in_code("mcp__atlas-vault__add_concepts", "read", file.clone()),
        None
    );
    assert_eq!(in_code("mcp__other__get_concept", "read", file), None);
}

#[test]
fn a_command_is_read_only_with_the_arguments_a_rule_knows() {
    let plain = json!({ "command": "ls -la /code", "description": "List", "cwd": "/code" });
    let arguments = plain.as_object().expect("arguments");
    let command = PlainCommand::of(Some("execute"), arguments);
    let expected = PlainCommand {
        command: "ls -la /code",
        cwd: Some("/code"),
    };
    assert_eq!(command, Some(expected));
    assert_eq!(PlainCommand::of(Some("read"), arguments), None);
    assert_eq!(
        in_code("Bash", "execute", plain.clone()),
        Some(ReadIn::CodeFolder)
    );
    let unjudged = asked(Some("Bash"), "execute", Placed::Elsewhere, plain);
    assert_eq!(unjudged.verdict(), HostedVerdict::Asks);
    for input in [
        json!({ "command": "ls /code", "run_in_background": true }),
        json!({ "command": "ls /code", "dangerouslyDisableSandbox": true }),
        json!({ "command": "ls /code", "cwd": 1 }),
        json!({ "command": "" }),
        json!({ "command": ["ls"] }),
    ] {
        let told = input.to_string();
        assert_eq!(in_code("Bash", "execute", input), None, "{told}");
    }
}

#[test]
fn a_read_that_names_a_file_outside_deep_in_its_arguments_asks() {
    let read = |files: Value| {
        let input = json!({ "path": "/vault", "files": files });
        asked(Some("mcp__tickets__read"), "read", Placed::InVault, input).reads()
    };
    assert_eq!(read(json!(["a.md"])), Some(ReadIn::OpenFolder));
    assert_eq!(read(json!(["a.md", "/etc/hosts"])), None);
    assert_eq!(read(json!([{ "path": "../b.md" }])), None);
}

#[test]
fn an_edit_that_lists_a_second_file_asks() {
    const NOTE: &str = "/vault/a.md";
    let mut edit = asked(
        Some("Edit"),
        "edit",
        Placed::InVault,
        json!({ "file_path": NOTE }),
    );
    edit.listed = &[NOTE];
    let goes = matches!(edit.verdict(), HostedVerdict::Applies { .. });
    assert!(goes);
    edit.listed = &[NOTE, "/vault/sources/b.md"];
    assert_eq!(edit.verdict(), HostedVerdict::Asks);
}

#[test]
fn an_edit_in_the_fix_worktree_goes_when_the_request_names_one_file() {
    let edit = |input| asked(Some("Edit"), "edit", Placed::FixWorktree, input);
    let goes = HostedVerdict::EditsFix {
        target: "app.ts".to_string(),
    };
    let mut named = edit(json!({ "file_path": FIX, "old_string": "a" }));
    named.listed = &[FIX];
    assert_eq!(named.verdict(), goes);
    named.listed = &[FIX, "/fix/repo/other.ts"];
    assert_eq!(named.verdict(), HostedVerdict::Asks);
    named.listed = &[];
    named.placed = Placed::Elsewhere;
    assert_eq!(named.verdict(), HostedVerdict::Asks);
    for input in [
        json!({ "file_path": FIX, "path": "/etc/hosts" }),
        json!({ "file_path": "/fix/../etc/hosts" }),
        json!({ "file_path": "src/app.ts" }),
        json!({}),
    ] {
        let told = input.to_string();
        assert_eq!(edit(input).verdict(), HostedVerdict::Asks, "{told}");
    }
    let of_a_server = asked(
        Some("mcp__files__write"),
        "edit",
        Placed::FixWorktree,
        json!({ "path": FIX }),
    );
    assert_eq!(of_a_server.verdict(), HostedVerdict::Asks);
}
