use super::*;
use crate::vault::grants::EnforcedScope;
use std::cell::Cell;

const FAKE_SERVER_TEST: &str = "vault_agent_tools::tests::fake_mcp_server";
const SLEEPER_TEST: &str =
    "vault_agent_tools::tests::a_started_child_sleeps_until_its_parent_is_done";
/// How long the program the fake server starts holds the inherited pipe open.
const SLEEPER_HOLDS: Duration = Duration::from_secs(15);

/// Started by the fake server with its stdout: a program that outlives the server and keeps the
/// pipe open, as a `git` the real server ran could.
#[test]
fn a_started_child_sleeps_until_its_parent_is_done() {
    if std::env::var_os("ATLAS_FAKE_SLEEPER").is_some() {
        std::thread::sleep(SLEEPER_HOLDS);
    }
}

fn temp_dir(label: &str) -> crate::test_folder::TestFolder {
    crate::test_folder::TestFolder::canonical(&format!("agent-tools-{label}"))
}

/// In a vault, the replies the fake server gives its calls in order, instead of its echo:
/// `[{ "text", "isError"?, "holdMs"? }]`.
pub(crate) const SCRIPTED_REPLIES: &str = "fake-mcp-replies.json";
/// In a vault, one line per call the fake server received: `{ "name", "arguments" }`.
pub(crate) const RECEIVED_CALLS: &str = "fake-mcp-calls.jsonl";
/// In a vault, makes the fake server end on `initialize` without an answer.
const ENDS_ON_START: &str = "fake-mcp-ends-on-start";

/// This test binary, started again to run only `fake_mcp_server`: a stand-in for the bundled
/// program on every platform, with no other program to build.
pub(crate) fn fake_program() -> Result<Program, String> {
    Ok(Program {
        path: std::env::current_exe().map_err(|error| error.to_string())?,
        args: vec![
            FAKE_SERVER_TEST.into(),
            "--exact".into(),
            "--nocapture".into(),
            "--test-threads=1".into(),
        ],
        client: "anthropic".into(),
    })
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// Answers `initialize` and echoes each `tools/call`, but only inside a child this module started:
/// the cleared environment holds the two variables the bridge sets and nothing else.
#[test]
fn fake_mcp_server() {
    let (Some(vault), Some(profile)) = (
        std::env::var_os("OATLAS_VAULT"),
        std::env::var_os("OATLAS_TOOL_PROFILE"),
    ) else {
        return;
    };
    let stdin = std::io::stdin();
    let mut stdout = std::io::stdout();
    let mut client = Value::Null;
    let vault_dir = PathBuf::from(&vault);
    let scripted: Option<Vec<Value>> = std::fs::read_to_string(vault_dir.join(SCRIPTED_REPLIES))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok());
    let mut calls = 0usize;
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        let Ok(request) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        let Some(id) = request.get("id").cloned() else {
            continue;
        };
        let result = match request.get("method").and_then(Value::as_str) {
            Some("initialize") if vault_dir.join(ENDS_ON_START).exists() => {
                std::process::exit(0);
            }
            Some("initialize") => {
                client = request
                    .pointer("/params/clientInfo/name")
                    .cloned()
                    .unwrap_or(Value::Null);
                json!({"protocolVersion":"2024-11-05","capabilities":{"tools":{}}})
            }
            // Ends without an answer, as a server that crashed mid-call does.
            Some("tools/call")
                if request.pointer("/params/arguments/exit") == Some(&json!(true)) =>
            {
                std::process::exit(0);
            }
            // Answers the id with neither a result nor an error.
            Some("tools/call")
                if request.pointer("/params/arguments/bare") == Some(&json!(true)) =>
            {
                writeln!(stdout, "\n{}", json!({"jsonrpc":"2.0","id":id})).unwrap();
                stdout.flush().unwrap();
                continue;
            }
            // `refuse: true` answers -32602, as the server does for params that are not a call;
            // `refuse: <code>` answers that code.
            Some("tools/call") if request.pointer("/params/arguments/refuse").is_some() => {
                let code = request
                    .pointer("/params/arguments/refuse")
                    .and_then(Value::as_i64)
                    .unwrap_or(-32602);
                writeln!(
                    stdout,
                    "\n{}",
                    json!({"jsonrpc":"2.0","id":id,"error":{"code":code,"message":"refused"}})
                )
                .unwrap();
                stdout.flush().unwrap();
                continue;
            }
            Some("tools/call") => {
                let mut log = std::fs::OpenOptions::new()
                    .create(true)
                    .append(true)
                    .open(vault_dir.join(RECEIVED_CALLS))
                    .unwrap();
                writeln!(
                    log,
                    "{}",
                    json!({"name": request.pointer("/params/name"), "arguments": request.pointer("/params/arguments")})
                )
                .unwrap();
                calls += 1;
                if let Some(step) = scripted.as_ref().and_then(|steps| steps.get(calls - 1)) {
                    if let Some(hold) = step.get("holdMs").and_then(Value::as_u64) {
                        std::thread::sleep(Duration::from_millis(hold));
                    }
                    let answer = json!({
                        "content": [{"type": "text", "text": step["text"]}],
                        "isError": step.get("isError").cloned().unwrap_or(json!(false)),
                    });
                    writeln!(
                        stdout,
                        "\n{}",
                        json!({"jsonrpc":"2.0","id":id,"result":answer})
                    )
                    .unwrap();
                    stdout.flush().unwrap();
                    continue;
                }
                if request.pointer("/params/arguments/sleeper") == Some(&json!(true)) {
                    // Left running on purpose: it must outlive this server, and ends by itself.
                    #[expect(clippy::zombie_processes, reason = "it must outlive this server")]
                    std::process::Command::new(std::env::current_exe().unwrap())
                        .args([SLEEPER_TEST, "--exact", "--nocapture", "--test-threads=1"])
                        .env("ATLAS_FAKE_SLEEPER", "1")
                        .spawn()
                        .unwrap();
                }
                let echoed = json!({
                    "repoRoot": std::env::var_os("OATLAS_REPO_ROOT").map(|root| root.to_string_lossy().into_owned()),
                    "name": request.pointer("/params/name"),
                    "arguments": request.pointer("/params/arguments"),
                    "vault": vault.to_string_lossy(),
                    "profile": profile.to_string_lossy(),
                    "home": std::env::var_os("HOME").is_some(),
                    "client": client,
                    "padding": "x".repeat(
                        request.pointer("/params/arguments/padding").and_then(Value::as_u64).map_or(0, |length| usize::try_from(length).unwrap())
                    ),
                });
                json!({"content":[{"type":"text","text": echoed.to_string()}]})
            }
            _ => json!({}),
        };
        // The test harness has already written "test <name> ... " without a line end.
        writeln!(
            stdout,
            "\n{}",
            json!({"jsonrpc":"2.0","id":id,"result":result})
        )
        .unwrap();
        stdout.flush().unwrap();
    }
}

fn never_started() -> impl FnOnce() -> Result<Program, String> {
    || panic!("a refused call must not start a child")
}

#[test]
fn the_allowlist_is_the_construction_profile_and_get_constellation() {
    let names: Vec<&str> = allowed_tools()
        .iter()
        .map(|tool| tool.name.as_str())
        .collect();
    assert_eq!(names.len(), 16, "{names:?}");
    assert!(names.contains(&"get_constellation"));
    assert!(names.contains(&"read_source"));
    assert!(names.contains(&"add_concepts"));
    for removed in [
        "delete_concept",
        "merge_concepts",
        "rename_concept",
        "absorb_document",
    ] {
        assert!(!names.contains(&removed), "{removed} is not the agent's");
    }
    let connect = allowed_tools()
        .iter()
        .find(|tool| tool.name == "connect_project_source")
        .unwrap();
    assert!(connect.previews && !connect.read_only);
    assert!(
        allowed_tools()
            .iter()
            .find(|tool| tool.name == "list_concepts")
            .unwrap()
            .read_only
    );
}

#[test]
fn a_tool_off_the_allowlist_is_refused_before_a_child_starts() {
    let vault = temp_dir("refused");
    let conversations = Conversations::default();
    for name in [
        "delete_concept",
        "merge_concepts",
        "rename_concept",
        "absorb_document",
        "tools/list",
    ] {
        let refused = conversations
            .call(
                never_started(),
                "main",
                "c1",
                &vault.to_string_lossy(),
                name,
                &json!({}),
            )
            .unwrap_err();
        assert!(refused.starts_with("tool-not-allowed"), "{refused}");
    }
    assert!(conversations.child_of("main", "c1").is_none());
}

#[test]
fn a_folder_that_is_not_a_granted_vault_is_refused_before_a_child_starts() {
    let granted = temp_dir("granted");
    let other = temp_dir("other");
    let _scope = EnforcedScope::granting(std::slice::from_ref(&granted));
    let conversations = Conversations::default();
    let refused = conversations
        .call(
            never_started(),
            "main",
            "c1",
            &other.to_string_lossy(),
            "list_concepts",
            &json!({}),
        )
        .unwrap_err();
    assert_eq!(refused, "vault-root-not-granted");
    assert!(conversations.child_of("main", "c1").is_none());
}

#[test]
fn a_call_reaches_the_child_with_only_the_vault_and_the_profile_in_its_environment() {
    let vault = temp_dir("call");
    let conversations = Conversations::default();
    let reply = conversations
        .call(
            fake_program,
            "main",
            "c1",
            &vault.to_string_lossy(),
            "list_concepts",
            &json!({"limit": 3}),
        )
        .unwrap();
    let echoed: Value = serde_json::from_str(&reply.text).unwrap();
    assert_eq!(echoed["name"], "list_concepts");
    assert_eq!(echoed["arguments"]["limit"], 3);
    let spelled = confined_files::real_path(&vault).unwrap();
    assert_eq!(echoed["vault"], spelled.to_string_lossy().as_ref());
    assert_eq!(echoed["profile"], "construction");
    assert_eq!(
        echoed["home"], false,
        "the app's environment is not passed on"
    );
    assert_eq!(
        echoed["client"], "anthropic",
        "the provider names the writer"
    );
    assert_eq!(
        echoed["repoRoot"],
        Value::Null,
        "a vault Atlas did not make names no project"
    );
    assert!(!reply.is_error && !reply.text.contains("cut this reply"));
    conversations.close("main", "c1");
}

#[cfg(unix)]
fn running(pid: u32) -> bool {
    // Signal 0 checks the process without touching it; a reaped child is gone.
    i32::try_from(pid)
        .ok()
        .and_then(rustix::process::Pid::from_raw)
        .is_some_and(|pid| rustix::process::test_kill_process(pid).is_ok())
}

#[test]
fn the_child_is_killed_when_the_conversation_names_another_vault() {
    let first = temp_dir("first");
    let second = temp_dir("second");
    let conversations = Conversations::default();
    conversations
        .call(
            fake_program,
            "main",
            "c1",
            &first.to_string_lossy(),
            "list_concepts",
            &json!({}),
        )
        .unwrap();
    let (vault, old_pid) = conversations.child_of("main", "c1").unwrap();
    assert_eq!(vault, first);
    #[cfg(unix)]
    assert!(running(old_pid));

    let starts = Cell::new(0);
    conversations
        .call(
            || {
                starts.set(starts.get() + 1);
                fake_program()
            },
            "main",
            "c1",
            &second.to_string_lossy(),
            "list_concepts",
            &json!({}),
        )
        .unwrap();
    let (vault, new_pid) = conversations.child_of("main", "c1").unwrap();
    assert_eq!(vault, second);
    assert_eq!(starts.get(), 1);
    assert_ne!(old_pid, new_pid);
    #[cfg(unix)]
    assert!(!running(old_pid), "the first vault's child must be gone");

    conversations.close("main", "c1");
    assert!(conversations.child_of("main", "c1").is_none());
    #[cfg(unix)]
    assert!(
        !running(new_pid),
        "a closed conversation's child must be gone"
    );
}

#[test]
fn the_same_conversation_and_vault_keep_one_child() {
    let vault = temp_dir("same");
    let conversations = Conversations::default();
    conversations
        .call(
            fake_program,
            "main",
            "c1",
            &vault.to_string_lossy(),
            "list_concepts",
            &json!({}),
        )
        .unwrap();
    let (_, pid) = conversations.child_of("main", "c1").unwrap();
    conversations
        .call(
            never_started(),
            "main",
            "c1",
            &vault.to_string_lossy(),
            "get_concepts",
            &json!({}),
        )
        .unwrap();
    assert_eq!(conversations.child_of("main", "c1").unwrap().1, pid);
    conversations.close_window(Some("main"));
    assert!(conversations.child_of("main", "c1").is_none());
}

#[test]
fn a_long_reply_is_cut_and_the_cut_is_said() {
    let vault = temp_dir("long");
    let conversations = Conversations::default();
    let reply = conversations
        .call(
            fake_program,
            "main",
            "c1",
            &vault.to_string_lossy(),
            "list_concepts",
            &json!({"padding": 9000}),
        )
        .unwrap();
    assert!(
        reply
            .text
            .contains(&format!("cut this reply at {REPLY_CHAR_CAP}"))
    );
    assert!(reply.text.chars().count() < REPLY_CHAR_CAP + 200);
    conversations.close("main", "c1");
}

#[test]
fn every_reply_a_body_carries_is_found_for_the_audit() {
    let vault = temp_dir("audit");
    let conversations = Conversations::default();
    let reply = conversations
        .call(
            fake_program,
            "main",
            "c1",
            &vault.to_string_lossy(),
            "read_source",
            &json!({"path": "src/a \"quoted\".ts"}),
        )
        .unwrap();
    // How a provider body carries it: a JSON string, here behind the OpenAI error prefix.
    let body = json!({"messages":[{"role":"tool","content": format!("ERROR: {}", reply.text)}]})
        .to_string();
    let found = conversations.replies_in(&body);
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].tool, "read_source");
    assert_eq!(found[0].chars, reply.text.chars().count());
    assert_eq!(found[0].sha256, sha256_hex(&reply.text));

    assert!(conversations.replies_in(r#"{"messages":[]}"#).is_empty());
    conversations.close("main", "c1");
    assert!(
        conversations.replies_in(&body).is_empty(),
        "a closed conversation is forgotten"
    );
}

#[test]
fn a_reply_is_cut_on_a_character_boundary() {
    let text = "가".repeat(REPLY_CHAR_CAP + 5);
    let (cut, truncated) = cut_reply(&text);
    assert!(truncated);
    assert!(cut.starts_with(&"가".repeat(REPLY_CHAR_CAP)));
    assert_eq!(cut_reply("short"), ("short".to_string(), false));
}

/// The answer of a full read, as the server writes it.
fn full_read(bodies: &[&str]) -> String {
    let concepts: Vec<Value> = bodies
        .iter()
        .enumerate()
        .map(|(index, body)| {
            json!({"slug": format!("node-{index}"), "revision": format!("{index:016x}"),
                "frontmatter": {"title": "\"Refund\"", "description": "d".repeat(2_000)}, "body": body})
        })
        .collect();
    json!({"concepts": concepts}).to_string()
}

#[test]
fn a_reply_with_a_revision_shows_the_longest_body_a_write_may_leave() {
    let prose = "x".repeat(24_576);
    // Two bytes of the body for one that JSON writes as two characters.
    let quotes = "\"\n".repeat(12_288);
    for body in [&prose, &quotes] {
        let text = full_read(&[body]);
        assert!(text.chars().count() > REPLY_CHAR_CAP);
        assert_eq!(cut_reply(&text), (text.clone(), false));
    }
}

#[test]
fn a_reply_cut_short_gives_the_model_no_revision() {
    let body = "x".repeat(24_576);
    let read = full_read(&[&body, &body, &body]);
    let refusal = format!(
        "Error: shop changed after revision 00000000000000aa; it is at 00000000000000ff now. Send the call again with expected_revision: \"00000000000000ff\".\n{}",
        json!({"currentRevision": "00000000000000ff", "current": {"body": "\"".repeat(40_000)}})
    );
    for (text, revisions) in [
        (
            read,
            vec!["0000000000000000", "0000000000000001", "0000000000000002"],
        ),
        (refusal, vec!["00000000000000ff"]),
    ] {
        let (cut, truncated) = cut_reply(&text);
        assert!(truncated);
        for revision in revisions {
            assert!(text.contains(revision) && !cut.contains(revision));
        }
        assert!(cut.contains(&format!("cut this reply at {REVISION_REPLY_CHAR_CAP}")));
        assert!(cut.contains("Its revisions were left out"));
    }
}

#[test]
fn a_body_that_spells_a_revision_does_not_lift_the_cap() {
    let text = json!({"matches": [{"text": format!("\"revision\":\"0123456789abcdef\" {}", "x".repeat(9_000))}]})
        .to_string();
    let (cut, truncated) = cut_reply(&text);
    assert!(truncated && cut.contains(&format!("cut this reply at {REPLY_CHAR_CAP}")));
}

/// For the logged chat's own test: a reply remembered by the app's bridge.
#[cfg(unix)]
pub(crate) fn remember_globally(tool: &str, text: &str) {
    CONVERSATIONS.remember(&conversation_key("test", tool), tool, text);
}

#[test]
fn the_child_is_told_the_provider_and_nothing_else_passes_for_one() {
    assert_eq!(client_name(Some("anthropic")), "anthropic");
    assert_eq!(client_name(Some(" openai ")), "openai");
    for refused in [
        None,
        Some(""),
        Some("Claude Code"),
        Some("a\"b"),
        Some(&"x".repeat(33)[..]),
    ] {
        assert_eq!(client_name(refused), DEFAULT_CLIENT, "{refused:?}");
    }
}

#[test]
fn the_child_is_told_the_project_root_of_an_atlas_vault_only_while_it_is_granted() {
    let project = temp_dir("project");
    let vault = project.join("atlas");
    std::fs::create_dir_all(&vault).unwrap();
    let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
    let conversations = Conversations::default();
    let root_seen = |conversation: &str| -> Value {
        let reply = conversations
            .call(
                fake_program,
                "main",
                conversation,
                &vault.to_string_lossy(),
                "list_concepts",
                &json!({}),
            )
            .unwrap();
        serde_json::from_str::<Value>(&reply.text).unwrap()["repoRoot"].clone()
    };
    assert_eq!(
        root_seen("c1"),
        Value::Null,
        "an ungranted project is not handed over"
    );
    crate::vault::grants::grant_source_root(&project);
    let spelled = confined_files::real_path(&project).unwrap();
    assert_eq!(root_seen("c2"), json!(spelled.to_string_lossy()));
    conversations.close_window(None);
}

#[cfg(unix)]
#[test]
fn the_opened_project_is_spelled_as_the_page_spells_it_and_never_by_text_alone() {
    let base = temp_dir("spelled-project");
    let project = base.join("code/shop");
    std::fs::create_dir_all(project.join("atlas")).unwrap();
    let _scope = EnforcedScope::granting(std::slice::from_ref(&project));
    let linked = base.join("linked");
    std::os::unix::fs::symlink(base.join("code"), &linked).unwrap();
    let home = base.join("home");
    std::fs::create_dir_all(&home).unwrap();
    std::os::unix::fs::symlink(project.join("atlas"), home.join("atlas")).unwrap();
    let text = |path: &Path| path.to_string_lossy().into_owned();
    for (label, map, named) in [
        ("as it is", project.join("atlas"), project.clone()),
        (
            "through a link",
            linked.join("shop/atlas"),
            linked.join("shop"),
        ),
        (
            "from a link to the map alone",
            home.join("atlas"),
            project.clone(),
        ),
    ] {
        assert_eq!(opened_project(&text(&map)), Some(text(&named)), "{label}");
    }
    // The page's rules compare text, so a connection of that project names it the same way.
    bind_projects(&project.join("atlas"), &[&text(&project)]);
    assert_eq!(
        folder_to_connect(&text(&linked.join("shop/atlas")), Some("projects/0")),
        Some(text(&linked.join("shop")))
    );
}

/// Names the home folder the tests below start this binary again with, as `fake_program` does.
const PLANTED_HOME: &str = "ATLAS_PLANTED_HOME";

#[test]
fn reports_the_opened_projects_of_a_planted_home() {
    let Some(home) = std::env::var_os(PLANTED_HOME).map(PathBuf::from) else {
        return;
    };
    let container = home.join("Ontology Atlas");
    let _scope = EnforcedScope::granting(std::slice::from_ref(&container));
    for (label, vault) in [("directly", "atlas"), ("in a folder", "shop/atlas")] {
        println!("\nmade {label}: {:?}", project_root(&container.join(vault)));
    }
    let around = home.parent().unwrap();
    for (label, project) in [
        ("in the home folder", home.clone()),
        ("beside the home folder", around.to_path_buf()),
        ("in a project beside it", around.join("shop")),
    ] {
        crate::vault::grants::grant_source_root(&project);
        println!("\nmade {label}: {:?}", project_root(&project.join("atlas")));
    }
}

/// What the test above answers for `home` as the home folder, by the label it prints.
fn opened_projects_of_a_planted_home(home: &Path) -> impl Fn(&str) -> String {
    let reported = Command::new(std::env::current_exe().unwrap())
        .args([
            "vault_agent_tools::tests::reports_the_opened_projects_of_a_planted_home",
            "--exact",
            "--nocapture",
        ])
        .env(PLANTED_HOME, home)
        .env("HOME", home)
        .env("USERPROFILE", home)
        .output()
        .unwrap();
    let reported = String::from_utf8(reported.stdout).unwrap();
    move |label| {
        reported
            .lines()
            .find_map(|line| line.strip_prefix(&format!("made {label}: ")))
            .unwrap_or_else(|| panic!("no answer: {reported}"))
            .to_string()
    }
}

/// The app grants `~/Ontology Atlas` to itself at every launch, and it holds other maps.
#[test]
fn the_folder_the_app_makes_maps_in_is_nobodys_opened_project() {
    let home = temp_dir("planted-home");
    let container = home.join("Ontology Atlas");
    std::fs::create_dir_all(container.join("atlas")).unwrap();
    std::fs::create_dir_all(container.join("shop/atlas")).unwrap();
    let answer = opened_projects_of_a_planted_home(&home);
    assert_eq!(
        answer("in a folder"),
        format!("{:?}", Some(container.join("shop")))
    );
    assert_eq!(answer("directly"), "None");
}

/// Granted or not: the page names this project as the code an agent may read.
#[test]
fn neither_the_home_folder_nor_one_that_holds_it_is_an_opened_project() {
    let base = temp_dir("planted-people");
    let around = base.join("people");
    let home = around.join("dana");
    for map in ["dana/atlas", "atlas", "shop/atlas"] {
        std::fs::create_dir_all(around.join(map)).unwrap();
    }
    let answer = opened_projects_of_a_planted_home(&home);
    assert_eq!(answer("in the home folder"), "None");
    assert_eq!(answer("beside the home folder"), "None");
    assert_eq!(
        answer("in a project beside it"),
        format!("{:?}", Some(around.join("shop")))
    );
}

/// A secret-named or dot folder under the grant would make its files read as plain code.
#[test]
fn a_project_inside_a_secret_or_dot_folder_is_not_handed_over() {
    let root = temp_dir("hidden-parent");
    for parent in ["app", "secrets", ".private"] {
        std::fs::create_dir_all(root.join(parent).join("atlas")).unwrap();
    }
    let _scope = EnforcedScope::granting(&[root.join("app").join("atlas")]);
    crate::vault::grants::grant_source_root(&root);
    assert_eq!(
        project_root(&root.join("app").join("atlas")),
        Some(root.join("app"))
    );
    for parent in ["secrets", ".private"] {
        assert_eq!(
            project_root(&root.join(parent).join("atlas")),
            None,
            "{parent}"
        );
    }
}

#[test]
fn a_json_rpc_error_keeps_the_child_and_a_close_does_not_wait_on_a_program_it_started() {
    let vault = temp_dir("keeps");
    let conversations = Conversations::default();
    let refused = conversations.call(
        fake_program,
        "main",
        "c1",
        &vault.to_string_lossy(),
        "list_concepts",
        &json!({"refuse": true}),
    );
    assert!(refused.unwrap_err().starts_with("tools-refused"));
    let (_, pid) = conversations
        .child_of("main", "c1")
        .expect("the child still serves");
    conversations
        .call(
            never_started(),
            "main",
            "c1",
            &vault.to_string_lossy(),
            "list_concepts",
            &json!({"sleeper": true}),
        )
        .unwrap();
    assert_eq!(conversations.child_of("main", "c1").unwrap().1, pid);
    // The program the server started holds the pipe for 15 s; a close returns long before.
    let started = Instant::now();
    conversations.close("main", "c1");
    assert!(
        started.elapsed() < Duration::from_secs(5),
        "close waited {:?}",
        started.elapsed()
    );
}

#[test]
fn a_server_that_ends_mid_call_leaves_the_change_unconfirmed_not_unwritten() {
    let vault = temp_dir("ends");
    let conversations = Conversations::default();
    let gone = conversations
        .call(
            fake_program,
            "main",
            "c1",
            &vault.to_string_lossy(),
            "list_concepts",
            &json!({"exit": true}),
        )
        .unwrap_err();
    assert_eq!(gone, "tools-ended: the server ended");
    assert!(conversations.child_of("main", "c1").is_none());
}

#[test]
fn an_answer_without_a_result_leaves_the_change_unconfirmed() {
    let vault = temp_dir("bare");
    let conversations = Conversations::default();
    let bare = conversations
        .call(
            fake_program,
            "main",
            "c1",
            &vault.to_string_lossy(),
            "list_concepts",
            &json!({"bare": true}),
        )
        .unwrap_err();
    assert_eq!(bare, "tools-ended: an answer without a result");
    assert!(conversations.child_of("main", "c1").is_none());
}

#[test]
fn a_server_that_ends_before_it_starts_wrote_nothing() {
    let vault = temp_dir("ends-on-start");
    std::fs::write(vault.join(ENDS_ON_START), "").unwrap();
    let conversations = Conversations::default();
    let unstarted = conversations
        .call(
            fake_program,
            "main",
            "c1",
            &vault.to_string_lossy(),
            "list_concepts",
            &json!({}),
        )
        .unwrap_err();
    assert_eq!(unstarted, "tools-unavailable: the server ended");
    assert!(!vault.join(RECEIVED_CALLS).exists(), "no call reached it");
}

#[test]
fn an_internal_error_after_a_call_went_out_leaves_the_write_unconfirmed() {
    let vault = temp_dir("internal");
    let conversations = Conversations::default();
    let failed = conversations
        .call(
            fake_program,
            "main",
            "c1",
            &vault.to_string_lossy(),
            "list_concepts",
            &json!({"refuse": -32603}),
        )
        .unwrap_err();
    assert!(failed.starts_with("tools-ended: "), "{failed}");
}

#[test]
fn a_handler_that_stopped_unexpectedly_on_apply_is_unconfirmed_and_a_refusal_is_not() {
    let vault = temp_dir("stopped");
    std::fs::write(
        vault.join(SCRIPTED_REPLIES),
        json!([
            {"text": "Error: Tool \"patch_concept\" stopped unexpectedly: boom", "isError": true},
            {"text": "Error: Tool \"patch_concept\" stopped unexpectedly: boom", "isError": false},
            {"text": "Error: read it first.", "isError": true},
        ])
        .to_string(),
    )
    .unwrap();
    let conversations = Conversations::default();
    let vault_path = vault.to_string_lossy().into_owned();
    let apply = |id: &str| {
        conversations.hold("main", "c1", &vault, id, "patch_concept", "{}".into());
        conversations.apply_held(fake_program, "main", "c1", &vault_path, id)
    };
    assert_eq!(
        apply("h1").unwrap_err(),
        "tools-ended: the tool stopped unexpectedly"
    );
    assert!(
        !apply("h2").unwrap().is_error,
        "only an error reply is read"
    );
    let refused = apply("h3").unwrap();
    assert!(refused.is_error);
    assert_eq!(refused.text, "Error: read it first.");
}

#[test]
fn a_held_write_the_server_answered_without_writing_is_not_applied() {
    let long_title = "x".repeat(REPLY_CHAR_CAP);
    let nothing = [
        json!({"ok": true, "changed": false, "confirmed": false}).to_string(),
        json!({"ok": true, "slug": "elements/a", "changed": false}).to_string(),
        json!({"concepts": [{"slug": "elements/a", "ok": false, "error": long_title}]}).to_string(),
        json!({"relations": [{"ok": true, "alreadyExists": true, "changed": false}, {"ok": false}]})
            .to_string(),
        json!({"concepts": []}).to_string(),
    ];
    let written = [
        json!({"ok": true, "changed": true, "confirmed": true}).to_string(),
        json!({"concepts": [{"ok": false}, {"ok": true, "changed": true}]}).to_string(),
        json!({"ok": true, "patches": [{"ok": true, "changed": true}]}).to_string(),
        "Bound it.".to_string(),
    ];
    let vault = temp_dir("nothing-written");
    let replies: Vec<Value> = nothing
        .iter()
        .chain(&written)
        .map(|text| json!({"text": text}))
        .collect();
    std::fs::write(
        vault.join(SCRIPTED_REPLIES),
        Value::Array(replies).to_string(),
    )
    .unwrap();
    let conversations = Conversations::default();
    let vault_path = vault.to_string_lossy().into_owned();
    let apply = || {
        conversations.hold("main", "c1", &vault, "h", "patch_concept", "{}".into());
        conversations.apply_held(fake_program, "main", "c1", &vault_path, "h")
    };
    for text in &nothing {
        let refused = apply().map(|reply| reply.text);
        assert_eq!(
            refused,
            Err("tools-wrote-nothing: patch_concept".to_string()),
            "{text:.80}"
        );
    }
    for text in &written {
        assert!(apply().is_ok(), "{text}");
    }
    conversations.close("main", "c1");
}

fn git_repository(folder: &Path) {
    let made = Command::new("git")
        .args(["init", "-q"])
        .current_dir(folder)
        .status()
        .unwrap();
    assert!(made.success(), "git init");
}

/// The repository root the child is told, if any; without one it asks Git from the vault.
fn told_repository(vault: &Path) -> Option<PathBuf> {
    child_environment(vault)
        .into_iter()
        .find(|(name, _)| name == "OATLAS_REPO_ROOT")
        .map(|(_, value)| PathBuf::from(value))
}

/// Git answers with a home folder kept in Git from any folder below it. The app takes no such
/// folder for a repository (`git::find_repo_root`), so it is not the server's to read either. A
/// bundle stands in for home here: the app refuses both alike.
#[test]
fn a_repository_the_app_refuses_is_not_the_childs_to_read() {
    let base = temp_dir("refused-repository");
    let refused = base.join("Home.app");
    let vault = refused.join("notes");
    std::fs::create_dir_all(&vault).unwrap();
    git_repository(&refused);
    let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
    assert_eq!(
        told_repository(&vault),
        Some(confined_files::real_path(&vault).unwrap())
    );
    let told = child_environment(&vault);
    let folder = |wanted: &str| told.iter().find(|(name, _)| name == wanted).unwrap();
    assert_eq!(
        folder("OATLAS_VAULT").1,
        folder("OATLAS_REPO_ROOT").1,
        "one folder in one spelling, so the server can tell that they are one"
    );
}

/// The map's own record of which folder each project's code is in, as anyone may have written it.
fn bind_projects(vault: &Path, roots: &[&str]) {
    let bindings: Vec<Value> = roots
        .iter()
        .enumerate()
        .map(|(at, root)| {
            json!({
                "projectSlug": format!("projects/{at}"),
                "sourceId": "source-1",
                "rootPath": root,
                "kind": "git",
                "boundAt": "2026-12-01T00:00:00.000Z",
                "receipt": null,
            })
        })
        .collect();
    std::fs::create_dir_all(vault.join(".ontology-atlas")).unwrap();
    std::fs::write(
        vault.join(".ontology-atlas/project-sources.json"),
        json!({"contractVersion": 1, "bindings": bindings}).to_string(),
    )
    .unwrap();
}

/// The calls whose answer describes the folder a project is bound to, though they name no path.
fn calls_that_read_a_bound_folder() -> Vec<(&'static str, Value)> {
    vec![
        ("query_ontology", json!({"operation": "agent_brief"})),
        ("query_ontology", json!({"operation": "health"})),
        ("query_ontology", json!({"operation": "workspace_brief"})),
        (
            "finalize_project_meaning",
            json!({"projectSlug": "projects/0", "confirm": true}),
        ),
    ]
}

#[test]
fn a_folder_the_map_names_and_the_person_never_opened_is_not_read() {
    let base = temp_dir("unopened-binding");
    let vault = base.join("map");
    let private = base.join("private");
    std::fs::create_dir_all(&vault).unwrap();
    std::fs::create_dir_all(&private).unwrap();
    let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
    let vault_path = vault.to_string_lossy().into_owned();
    let conversations = Conversations::default();
    let inside = vault.to_string_lossy().into_owned();
    for roots in [
        vec![&*private.to_string_lossy()],
        vec!["../private"],
        vec![inside.as_str(), &*private.to_string_lossy()],
    ] {
        bind_projects(&vault, &roots);
        for (name, arguments) in calls_that_read_a_bound_folder() {
            let refused = conversations
                .call(fake_program, "main", "c1", &vault_path, name, &arguments)
                .map(|reply| reply.text);
            assert_eq!(
                refused,
                Err("path_outside_opened_folders".to_string()),
                "{roots:?} {arguments}"
            );
        }
        conversations.hold(
            "main",
            "c1",
            &vault,
            "h",
            "finalize_project_meaning",
            json!({"projectSlug": "projects/0", "confirm": true}).to_string(),
        );
        assert_eq!(
            conversations
                .apply_held(fake_program, "main", "c1", &vault_path, "h")
                .map(|reply| reply.text),
            Err("source-root-not-granted: finalize_project_meaning".to_string()),
        );
        for (name, arguments) in [
            ("query_ontology", json!({"operation": "neighbors"})),
            ("list_concepts", json!({})),
        ] {
            conversations
                .call(fake_program, "main", "c1", &vault_path, name, &arguments)
                .unwrap_or_else(|error| panic!("{name}: {error}"));
        }
    }
    conversations.close("main", "c1");
}

#[test]
fn a_map_bound_to_nothing_or_to_an_opened_folder_answers_every_call() {
    let shop = temp_dir("opened-binding");
    let vault = shop.join("docs/map");
    std::fs::create_dir_all(&vault).unwrap();
    git_repository(&shop);
    let picked = temp_dir("picked-binding");
    let _scope = EnforcedScope::granting(&[vault.clone(), picked.to_path_buf()]);
    let vault_path = vault.to_string_lossy().into_owned();
    let conversations = Conversations::default();
    let deleted = picked.join("deleted");
    let every_call = |bound: &str| {
        for (name, arguments) in calls_that_read_a_bound_folder() {
            conversations
                .call(fake_program, "main", "c1", &vault_path, name, &arguments)
                .unwrap_or_else(|error| panic!("{bound} {name}: {error}"));
        }
    };
    every_call("nothing");
    for root in [&*shop, &*picked, deleted.as_path()] {
        let root = root.to_string_lossy();
        bind_projects(&vault, &[&root]);
        every_call(&root);
    }
    conversations.close("main", "c1");
}

/// `shop` was connected, then renamed to `store`, and `store` opened: the record still says `shop`.
#[test]
fn a_project_folder_renamed_since_it_was_connected_keeps_its_briefs_and_must_be_named_again() {
    let base = temp_dir("renamed-project");
    let store = base.join("store");
    let map = store.join("atlas");
    std::fs::create_dir_all(&map).unwrap();
    let _scope = EnforcedScope::granting(std::slice::from_ref(&store));
    let vault_path = map.to_string_lossy().into_owned();
    let conversations = Conversations::default();
    let gone = base.join("shop").to_string_lossy().into_owned();
    let opened = store.to_string_lossy().into_owned();
    // Alone, and as a second project's row beside one that is opened.
    for roots in [vec![gone.as_str()], vec![opened.as_str(), gone.as_str()]] {
        bind_projects(&map, &roots);
        for (name, arguments) in calls_that_read_a_bound_folder() {
            conversations
                .call(fake_program, "main", "c1", &vault_path, name, &arguments)
                .unwrap_or_else(|error| panic!("{} rows, {arguments}: {error}", roots.len()));
        }
    }
    conversations.close("main", "c1");
    assert_eq!(
        folder_to_connect(&vault_path, Some("projects/1")),
        None,
        "neither the folder that is gone nor, unasked, the opened one: its disk may be unplugged"
    );
    assert_eq!(
        folder_to_connect(&vault_path, Some("projects/0")),
        Some(opened)
    );
}

/// Connected after the folder was opened, so no launch has granted the repository yet.
#[test]
fn a_map_inside_its_connected_repository_is_built_from_that_repository() {
    let repository = temp_dir("connected-repository");
    git_repository(&repository);
    let vault = repository.join("docs/ontology");
    bind_projects(&vault, &[&repository.to_string_lossy()]);
    let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
    assert_eq!(
        told_repository(&vault),
        None,
        "the child is held to the map"
    );
    let mut git = Command::new("git");
    git.args(["rev-parse", "--show-toplevel"])
        .current_dir(&vault);
    git.env_clear().envs(child_environment(&vault));
    let top = String::from_utf8(git.output().unwrap().stdout).unwrap();
    assert_eq!(
        crate::verbatim::canonicalize(PathBuf::from(top.trim())).unwrap(),
        crate::verbatim::canonicalize(&repository).unwrap()
    );
}

#[test]
fn a_build_is_offered_only_for_code_the_server_will_read() {
    use code_reach::{ConnectedCode, code_reach};
    let base = temp_dir("code-reach");
    let shop = base.join("shop");
    std::fs::create_dir_all(&shop).unwrap();
    git_repository(&shop);
    let map_in = |place: &str| {
        let map = base.join(place);
        std::fs::create_dir_all(&map).unwrap();
        map
    };
    let inside = map_in("shop/docs/map");
    let nested = map_in("shop/docs/own-history");
    git_repository(&nested);
    let beside = map_in("notes");
    let _scope = EnforcedScope::granting(std::slice::from_ref(&*base));
    let reach = |map: &Path| code_reach(&map.to_string_lossy()).unwrap().code;
    for map in [&inside, &nested, &beside] {
        assert_eq!(reach(map), ConnectedCode::None, "{map:?}");
        bind_projects(map, &[&shop.to_string_lossy()]);
    }
    assert_eq!(reach(&inside), ConnectedCode::Connected);
    assert_eq!(
        reach(&nested),
        ConnectedCode::OutOfReach,
        "a map with a history of its own is all the server would survey"
    );
    assert_eq!(reach(&beside), ConnectedCode::OutOfReach);
    let packaged = map_in("shop/docs/of-a-package");
    bind_projects(&packaged, &[&map_in("shop/packages/api").to_string_lossy()]);
    assert_eq!(
        reach(&packaged),
        ConnectedCode::OutOfReach,
        "the server would survey the whole repository, not the package that is connected"
    );
    std::fs::write(beside.join(".ontology-atlas/project-sources.json"), "{").unwrap();
    assert_eq!(reach(&beside), ConnectedCode::Unknown);

    #[cfg(unix)]
    {
        let linked = base.join("linked");
        std::os::unix::fs::symlink(&shop, &linked).unwrap();
        assert_eq!(reach(&linked.join("docs/map")), ConnectedCode::Connected);
    }
}

/// The map alone was opened, and the project around it, with no Git, is connected afterwards.
#[test]
fn a_project_connected_after_its_map_was_opened_is_readable_at_once() {
    use code_reach::{ConnectedCode, code_reach};
    let project = temp_dir("connected-later");
    let map = project.join("atlas");
    std::fs::create_dir_all(&map).unwrap();
    let _scope = EnforcedScope::granting(std::slice::from_ref(&map));
    let code = || code_reach(&map.to_string_lossy()).unwrap().code;
    assert_eq!(code(), ConnectedCode::None);
    crate::vault::grants::grant_source_root(&project);
    bind_projects(&map, &[&project.to_string_lossy()]);
    assert_eq!(code(), ConnectedCode::Connected);
}

#[test]
fn the_reach_says_when_the_map_was_last_finalized_and_nothing_of_a_damaged_record() {
    let map = temp_dir("finalized-at");
    let _scope = EnforcedScope::granting(std::slice::from_ref(&*map));
    let finalized = || {
        code_reach::code_reach(&map.to_string_lossy())
            .unwrap()
            .finalized_at
    };
    assert_eq!(finalized(), None);
    let receipt = |project: &str, at: &str| {
        json!({
            "version": project_meaning::RECEIPT_VERSION,
            "evaluator": project_meaning::COMPETENCY_EVALUATOR,
            "markdownContract": "projectCompetencyMarkdown:v1",
            "projectSlug": project,
            "bodyDigest": project_meaning::body_digest("# P"),
            "graphHash": "project-graph-v1:0badf00d",
            "sourceFingerprint": "sha256:abc",
            "measuredAt": at,
        })
    };
    std::fs::create_dir_all(map.join(".ontology-atlas")).unwrap();
    let record = map.join(".ontology-atlas/project-meaning.json");
    let receipts = [
        receipt("projects/a", "2026-12-23T01:00:00.000Z"),
        receipt("projects/b", "2026-12-22T09:00:00.000Z"),
    ];
    let state = json!({"version": project_meaning::RECEIPT_VERSION, "receipts": receipts});
    std::fs::write(&record, state.to_string()).unwrap();
    assert_eq!(finalized().as_deref(), Some("2026-12-23T01:00:00.000Z"));
    std::fs::write(&record, "{").unwrap();
    assert_eq!(finalized(), None);
}

#[test]
fn a_vault_path_that_does_not_resolve_is_coded_before_a_child_starts() {
    let vault = temp_dir("unresolvable");
    let missing = vault.join("gone");
    let conversations = Conversations::default();
    let failed = conversations
        .call(
            never_started(),
            "main",
            "c1",
            &missing.to_string_lossy(),
            "list_concepts",
            &json!({}),
        )
        .unwrap_err();
    assert!(failed.starts_with("vault-path-unresolvable: "), "{failed}");
}

#[test]
fn a_lost_answer_is_unconfirmed_only_once_a_change_went_out() {
    // Deadlines of 30 and 120 s are too long to wait for here; each pair is read from the rule.
    for lost in [Lost::Late, Lost::Ended, Lost::NoResult] {
        let start = unanswered(Asked::Start, "initialize", lost);
        assert!(start.starts_with("tools-unavailable: "), "{start}");
    }
    assert_eq!(
        unanswered(Asked::Change, "tools/call", Lost::Late),
        "tools-timed-out: tools/call"
    );
    let internal = json!({"code": -32603, "message": "Internal error"});
    for lost in [Lost::Ended, Lost::NoResult, Lost::Failed(&internal)] {
        let change = unanswered(Asked::Change, "tools/call", lost);
        assert!(change.starts_with("tools-ended: "), "{change}");
    }
    let start = unanswered(Asked::Start, "initialize", Lost::Failed(&internal));
    assert!(start.starts_with("tools-refused: "), "{start}");
}

#[test]
fn the_child_environment_names_no_proxy_or_other_inherited_variable() {
    let vault = temp_dir("env");
    let names: Vec<String> = child_environment(&vault)
        .into_iter()
        .map(|(name, _)| name)
        .collect();
    let inherited: &[&str] = if cfg!(windows) {
        &["PATH", "SystemRoot", "SystemDrive", "TEMP", "TMP"]
    } else {
        &["PATH"]
    };
    for name in &names {
        assert!(
            inherited.contains(&name.as_str()) || name.starts_with("OATLAS_"),
            "{name} reaches the bundled server"
        );
    }
}
