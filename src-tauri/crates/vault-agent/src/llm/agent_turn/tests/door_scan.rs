//! The scan behind `the_only_way_to_the_network_takes_a_reservation`: what the runner's
//! production files name, by text. Every path that leaves `agent_turn/` is resolved to its full
//! `crate::` path and held to a fixed list per file, so an alias or a parent module cannot hide a
//! second way to the network.

/// A production file of `agent_turn/` as a path below `src/llm/agent_turn/` (or
/// `agent_turn.rs` itself), and its text.
pub(super) type Source = (String, String);

/// What reaches the network by name: a send, the client crate, a socket, a spawned program.
const NETWORK_NAMES: [&str; 11] = [
    "http::send",
    "http::stream",
    "send_text",
    "reqwest",
    "hyper",
    "TcpStream",
    "UdpSocket",
    "std::net",
    "tokio::net",
    "Command::new",
    "Transport for",
];

/// Every item outside `agent_turn/` a production file may name, by its full path. A new name
/// here is a reviewed change; the logged send and the key store belong to `outbound.rs` alone.
const ALLOWED_OUTSIDE: &[(&str, &str)] = &[
    ("command.rs", "atlas_contract::coded_error::coded"),
    (
        "command.rs",
        "crate::llm::local_endpoint::LOCAL_DEFAULT_BASE_URL",
    ),
    ("command.rs", "crate::llm::folder_side::Conversation"),
    ("command.rs", "crate::llm::folder_side::FolderSide"),
    ("command.rs", "crate::llm::folder_side::InstalledFolderSide"),
    ("command.rs", "crate::llm::folder_side::WriteToHold"),
    ("command.rs", "crate::llm::logged::Network"),
    ("command.rs", "crate::llm::logged::Transport"),
    ("command.rs", "crate::llm::requests"),
    ("command.rs", "crate::llm::verify::wrong_target"),
    ("compile/command.rs", "atlas_contract::coded_error::coded"),
    ("compile/command.rs", "crate::llm::folder_side::FolderSide"),
    (
        "compile/command.rs",
        "crate::llm::folder_side::InstalledFolderSide",
    ),
    ("compile/command.rs", "crate::llm::logged::Network"),
    ("compile/command.rs", "crate::llm::logged::Transport"),
    ("compile/command.rs", "crate::llm::requests"),
    ("compile/folder.rs", "crate::llm::folder_side::FolderSide"),
    ("outbound.rs", "crate::llm::chat::AgentRoute"),
    ("outbound.rs", "crate::llm::chat::AuditScopeInput"),
    ("outbound.rs", "crate::llm::chat::CHAT_TIMEOUT"),
    ("outbound.rs", "crate::llm::chat::LOCAL_CHAT_TIMEOUT"),
    ("outbound.rs", "crate::llm::chat::LocalModelRefusal"),
    ("outbound.rs", "crate::llm::chat::RequestRefusal"),
    ("outbound.rs", "crate::llm::chat::SHOW_TIMEOUT"),
    ("outbound.rs", "crate::llm::chat::agent_draft"),
    ("outbound.rs", "crate::llm::chat::agent_outcome"),
    ("outbound.rs", "crate::llm::chat::agent_route"),
    ("outbound.rs", "crate::llm::chat::refuse_remote_local_model"),
    ("outbound.rs", "crate::llm::chat::verify_draft"),
    ("outbound.rs", "crate::llm::chat::verify_outcome"),
    ("outbound.rs", "crate::llm::folder_side::FolderSide"),
    ("outbound.rs", "crate::llm::http::Failure"),
    ("outbound.rs", "crate::llm::http::Stop"),
    ("outbound.rs", "crate::llm::logged::LoggedPost"),
    ("outbound.rs", "crate::llm::logged::Sent"),
    ("outbound.rs", "crate::llm::logged::Transport"),
    ("outbound.rs", "crate::llm::logged::send_logged"),
    ("outbound.rs", "crate::llm::verify::Target"),
    ("outbound.rs", "model_calls::llm_audit"),
    ("outbound.rs", "model_calls::llm_audit::AuditOutcome"),
    ("outbound.rs", "model_calls::llm_audit::AuditToolRef"),
    ("outbound.rs", "model_calls::secrets::read_secret"),
    ("protocol.rs", "model_calls::provider_name::ProviderName"),
    ("server_tools.rs", "atlas_contract::coded_error::coded"),
    ("server_tools.rs", "crate::llm::folder_side::Conversation"),
    ("server_tools.rs", "crate::llm::folder_side::FolderSide"),
    ("server_tools.rs", "crate::llm::folder_side::ToolCall"),
    ("write_gate.rs", "crate::llm::folder_side::FolderSide"),
    ("write_gate.rs", "crate::llm::folder_side::TurnUndo"),
];

/// Production sources of `agent_turn/`; tests are left out so a test's own transport is not
/// counted.
pub(super) fn production_files() -> Vec<Source> {
    fn walk(root: &std::path::Path, dir: &std::path::Path, out: &mut Vec<Source>) {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            let name = path.file_name().unwrap().to_string_lossy().into_owned();
            if path.is_dir() {
                if name != "tests" && name != "goldens" {
                    walk(root, &path, out);
                }
            } else if name.ends_with(".rs") && name != "tests.rs" && !name.ends_with("_tests.rs") {
                let below = path.strip_prefix(root).unwrap().to_string_lossy();
                out.push((
                    below.replace('\\', "/"),
                    std::fs::read_to_string(&path).unwrap(),
                ));
            }
        }
    }
    let llm = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/llm");
    let mut files = vec![(
        "agent_turn.rs".to_string(),
        std::fs::read_to_string(llm.join("agent_turn.rs")).unwrap(),
    )];
    let root = llm.join("agent_turn");
    walk(&root, &root, &mut files);
    files
}

/// The module a file is, as path segments from `crate`.
fn module_of(file: &str) -> Vec<String> {
    let mut module: Vec<String> = ["crate", "llm", "agent_turn"].map(String::from).to_vec();
    if file != "agent_turn.rs" {
        module.extend(file.trim_end_matches(".rs").split('/').map(String::from));
    }
    module
}

fn without_comments(source: &str) -> String {
    source
        .lines()
        .map(|line| line.find("//").map_or(line, |at| &line[..at]))
        .collect::<Vec<_>>()
        .join("\n")
}

fn is_ident(character: char) -> bool {
    character.is_alphanumeric() || character == '_'
}

fn skip_space(chars: &[char], at: &mut usize) {
    while chars
        .get(*at)
        .is_some_and(|character| character.is_whitespace())
    {
        *at += 1;
    }
}

fn read_ident(chars: &[char], at: &mut usize) -> Option<String> {
    skip_space(chars, at);
    let start = *at;
    while chars.get(*at).copied().is_some_and(is_ident) {
        *at += 1;
    }
    (*at > start).then(|| chars[start..*at].iter().collect())
}

fn starts_with(chars: &[char], at: usize, text: &str) -> bool {
    text.chars()
        .enumerate()
        .all(|(offset, character)| chars.get(at + offset) == Some(&character))
}

/// The leaves of one path from `at`, `{...}` groups expanded and `as` aliases read past.
/// Linear in the path's length.
fn expand(chars: &[char], at: &mut usize) -> Vec<Vec<String>> {
    let mut segments = Vec::new();
    loop {
        skip_space(chars, at);
        match chars.get(*at) {
            Some('{') => {
                *at += 1;
                let mut leaves = Vec::new();
                loop {
                    skip_space(chars, at);
                    match chars.get(*at) {
                        Some('}') | None => {
                            *at += 1;
                            return leaves;
                        }
                        Some(',') => *at += 1,
                        _ => {
                            let before = *at;
                            for leaf in expand(chars, at) {
                                leaves.push([segments.clone(), leaf].concat());
                            }
                            if *at == before {
                                *at += 1;
                            }
                        }
                    }
                }
            }
            Some('*') => {
                *at += 1;
                segments.push("*".to_string());
                return vec![segments];
            }
            _ => {}
        }
        let Some(ident) = read_ident(chars, at) else {
            return vec![segments];
        };
        segments.push(ident);
        if starts_with(chars, *at, "::") {
            *at += 2;
            continue;
        }
        let mut after = *at;
        if read_ident(chars, &mut after).as_deref() == Some("as") {
            read_ident(chars, &mut after);
            *at = after;
        }
        return vec![segments];
    }
}

/// The crates that hold what stood beside this tree in the app: the one that sends and keeps the keys,
/// and those that reach a folder, Git or a thread.
const CRATES: [&str; 6] = [
    "model_calls",
    "granted_vault",
    "git_calls",
    "machine_calls",
    "actor_kit",
    "atlas_contract",
];

/// Every path a file names from `crate`, `super` or `self`, resolved to full `crate::` paths, and
/// every path into one of [`CRATES`].
pub(super) fn named_paths(file: &str, source: &str) -> Vec<String> {
    let chars: Vec<char> = without_comments(source).chars().collect();
    let mut paths = Vec::new();
    let mut at = 0;
    while at < chars.len() {
        let names = |head: &&str| starts_with(&chars, at, &format!("{head}::"));
        let library = CRATES.into_iter().find(names);
        let head = library.or_else(|| ["crate", "super", "self"].into_iter().find(names));
        let before_colons = at
            .checked_sub(2)
            .filter(|&two| chars[two..at] == [':', ':']);
        // `::model_calls::…` is the crate itself; after a name, the colons lead into another path.
        let from_the_root = library.is_some()
            && before_colons.is_some_and(|two| two == 0 || !is_ident(chars[two - 1]));
        let after_ident =
            at > 0 && !from_the_root && (is_ident(chars[at - 1]) || chars[at - 1] == ':');
        let before: String = chars[at.saturating_sub(3)..at].iter().collect();
        let in_visibility = before.ends_with("in ");
        if head.is_none() || after_ident || in_visibility {
            at += 1;
            continue;
        }
        for leaf in expand(&chars, &mut at) {
            let mut resolved = module_of(file);
            let mut rest = leaf.into_iter().peekable();
            match rest.peek().map(String::as_str) {
                Some("crate") => resolved.clear(),
                Some(name) if CRATES.contains(&name) => resolved.clear(),
                Some("self") => {
                    rest.next();
                }
                _ => {
                    while rest.peek().map(String::as_str) == Some("super") {
                        rest.next();
                        resolved.pop();
                    }
                }
            }
            resolved.extend(rest.filter(|segment| segment != "self"));
            paths.push(resolved.join("::"));
        }
    }
    paths
}

/// Calls of a transport's `post`, by method or by path; `Call::post` builds a request.
fn transport_posts(source: &str) -> usize {
    source.matches(".post(").count() + source.matches("::post(").count()
        - source.matches("Call::post(").count()
}

/// Whether `source` names `library` whole, as `use model_calls as m` does. A method of that name is none.
fn crate_renamed(source: &str, library: &str) -> bool {
    let code = without_comments(source);
    code.match_indices(library).any(|(at, name)| {
        let after = &code[at + name.len()..];
        let is_the_whole_word = !code[..at].ends_with(|before| is_ident(before) || before == '.')
            && !after.starts_with(is_ident);
        is_the_whole_word && !after.trim_start().starts_with("::")
    })
}

/// Where the tree could reach the network, or a key, other than through `send_logged`.
pub(super) fn second_doors(files: &[Source]) -> Vec<String> {
    let mut problems = Vec::new();
    for (file, source) in files {
        for network in NETWORK_NAMES {
            if source.contains(network) {
                problems.push(format!("{file} names {network}"));
            }
        }
        // Under another name its paths could not be told from a module's own.
        for library in CRATES {
            if crate_renamed(source, library) {
                problems.push(format!("{file} gives {library} another name"));
            }
        }
        // A transport asked to post anywhere else skips the line's host and body checks.
        if transport_posts(source) > 0 {
            problems.push(format!("{file} asks a transport to post"));
        }
        for path in named_paths(file, source) {
            let inside =
                path == "crate::llm::agent_turn" || path.starts_with("crate::llm::agent_turn::");
            if !inside && !ALLOWED_OUTSIDE.contains(&(file.as_str(), path.as_str())) {
                problems.push(format!("{file} names {path}"));
            }
        }
    }
    let Some((_, outbound)) = files.iter().find(|(file, _)| file == "outbound.rs") else {
        problems.push("no outbound.rs".into());
        return problems;
    };
    if outbound
        .matches("model_calls::secrets::read_secret(")
        .count()
        != 1
    {
        problems.push("the key is read in more than one place".into());
    }
    problems
}

/// `logged.rs`, the one file the tree's sends go through.
pub(super) fn logged_file() -> String {
    let here = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    std::fs::read_to_string(here.join("../model-calls/src/logged.rs")).unwrap()
}

/// Where `logged.rs` could send without a line, or without holding the call to it.
pub(super) fn unlogged_sends(source: &str) -> Vec<String> {
    let mut problems = Vec::new();
    let sends = source.matches("http::send(").count();
    if sends != 1 || source.contains("http::stream") || source.contains("send_text") {
        problems.push(format!("logged.rs sends in {sends} places"));
    }
    // The one `http::send` is the app transport's `post`, which needs a reserved line.
    let network_post = source
        .split("impl Transport for Network {")
        .nth(1)
        .and_then(|rest| rest.split("\n}\n").next())
        .unwrap_or_default();
    if !network_post.contains("http::send(") || !network_post.contains("_line: &AuditReservation") {
        problems.push("http::send is not inside the transport that takes the line".into());
    }
    // Only `send_logged`, which takes the line by value, asks a transport to post.
    let posts = transport_posts(source);
    let door = source
        .split("fn send_logged(")
        .nth(1)
        .and_then(|rest| rest.split("\n}\n").next())
        .unwrap_or_default();
    if posts != 1
        || !door.contains(".post(&line,")
        || !door.starts_with("\n    line: AuditReservation,")
    {
        problems.push("a transport is asked to post outside send_logged".into());
    }
    problems
}
