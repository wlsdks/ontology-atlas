//! Replays every save in `tests/fixtures/editor-save-golden.json` (written by
//! `scripts/vault/write-editor-save-golden.mjs` from the app's TypeScript editors) through the
//! matching vault-edit operation, as `patch_concept` and `add_concepts` call it, and fails on any
//! byte difference that `KNOWN` does not name. vault-edit's bytes are what agents write, so a new
//! difference is named here, never fixed in vault-edit to pass.

#![expect(
    clippy::panic,
    clippy::indexing_slicing,
    reason = "the fixture reader's helpers outside a test fail it on malformed JSON"
)]

use vault_edit::{
    KeyChange, NewNode, Setting, edit_frontmatter, new_file, new_node_fields, replace_body,
    stored_setting,
};

mod json {
    //! A reader for the fixture's JSON: the crate links no JSON parser and a test adds none.

    #[derive(Debug, Clone, PartialEq)]
    pub enum Json {
        Null,
        Bool(bool),
        Number(f64),
        Text(String),
        List(Vec<Json>),
        Object(Vec<(String, Json)>),
    }

    impl Json {
        pub fn get(&self, key: &str) -> Option<&Json> {
            match self {
                Json::Object(members) => members
                    .iter()
                    .find(|(held, _)| held == key)
                    .map(|(_, value)| value),
                _ => None,
            }
        }

        pub fn text(&self, key: &str) -> Option<&str> {
            match self.get(key) {
                Some(Json::Text(text)) => Some(text),
                _ => None,
            }
        }
    }

    pub fn parse(text: &str) -> Json {
        let mut reader = Reader {
            chars: text.chars().collect(),
            at: 0,
        };
        let value = reader.value();
        reader.space();
        assert_eq!(reader.at, reader.chars.len(), "trailing text after JSON");
        value
    }

    struct Reader {
        chars: Vec<char>,
        at: usize,
    }

    impl Reader {
        fn peek(&self) -> char {
            self.chars.get(self.at).copied().unwrap_or('\0')
        }

        fn next(&mut self) -> char {
            let current = self.peek();
            self.at += 1;
            current
        }

        fn space(&mut self) {
            while matches!(self.peek(), ' ' | '\n' | '\r' | '\t') {
                self.at += 1;
            }
        }

        fn expect(&mut self, word: &str) {
            for wanted in word.chars() {
                assert_eq!(self.next(), wanted, "malformed JSON at {}", self.at);
            }
        }

        fn value(&mut self) -> Json {
            self.space();
            match self.peek() {
                '{' => self.object(),
                '[' => self.list(),
                '"' => Json::Text(self.string()),
                't' => {
                    self.expect("true");
                    Json::Bool(true)
                }
                'f' => {
                    self.expect("false");
                    Json::Bool(false)
                }
                'n' => {
                    self.expect("null");
                    Json::Null
                }
                _ => self.number(),
            }
        }

        fn object(&mut self) -> Json {
            self.expect("{");
            let mut members = Vec::new();
            self.space();
            if self.peek() == '}' {
                self.at += 1;
                return Json::Object(members);
            }
            loop {
                self.space();
                let key = self.string();
                self.space();
                self.expect(":");
                members.push((key, self.value()));
                self.space();
                match self.next() {
                    ',' => continue,
                    '}' => return Json::Object(members),
                    other => panic!("malformed JSON object at {}: {other:?}", self.at),
                }
            }
        }

        fn list(&mut self) -> Json {
            self.expect("[");
            let mut items = Vec::new();
            self.space();
            if self.peek() == ']' {
                self.at += 1;
                return Json::List(items);
            }
            loop {
                items.push(self.value());
                self.space();
                match self.next() {
                    ',' => continue,
                    ']' => return Json::List(items),
                    other => panic!("malformed JSON list at {}: {other:?}", self.at),
                }
            }
        }

        fn hex4(&mut self) -> u32 {
            let digits: String = (0..4).map(|_| self.next()).collect();
            u32::from_str_radix(&digits, 16).expect("a \\u escape has four hex digits")
        }

        fn string(&mut self) -> String {
            self.expect("\"");
            let mut text = String::new();
            loop {
                match self.next() {
                    '"' => return text,
                    '\\' => match self.next() {
                        'n' => text.push('\n'),
                        't' => text.push('\t'),
                        'r' => text.push('\r'),
                        'b' => text.push('\u{8}'),
                        'f' => text.push('\u{c}'),
                        'u' => {
                            let high = self.hex4();
                            let code = if (0xD800..0xDC00).contains(&high) {
                                self.expect("\\u");
                                let low = self.hex4();
                                0x10000 + ((high - 0xD800) << 10) + (low - 0xDC00)
                            } else {
                                high
                            };
                            text.push(char::from_u32(code).expect("a valid code point"));
                        }
                        other => text.push(other),
                    },
                    '\0' => panic!("unterminated JSON string"),
                    other => text.push(other),
                }
            }
        }

        fn number(&mut self) -> Json {
            let start = self.at;
            while matches!(self.peek(), '-' | '+' | '.' | 'e' | 'E' | '0'..='9') {
                self.at += 1;
            }
            let digits: String = self.chars[start..self.at].iter().collect();
            Json::Number(digits.parse().expect("a JSON number"))
        }
    }
}

use json::Json;

fn setting_of(value: &Json) -> Setting {
    match value {
        Json::Null => Setting::Null,
        Json::Bool(flag) => Setting::Bool(*flag),
        Json::Number(number) => Setting::Number(*number),
        Json::Text(text) => Setting::text(text),
        Json::List(items) => Setting::List(items.iter().map(setting_of).collect()),
        Json::Object(members) => Setting::Map(
            members
                .iter()
                .map(|(key, member)| (key.clone(), setting_of(member)))
                .collect(),
        ),
    }
}

/// The changes `patch_concept` makes of the same updates: `null` removes, a graph list is stored
/// normalized.
fn key_changes(updates: &Json) -> Vec<KeyChange> {
    let Json::List(pairs) = updates else {
        panic!("updates are a list of [key, value] pairs");
    };
    pairs
        .iter()
        .map(|pair| match pair {
            Json::List(entry) => match entry.as_slice() {
                [Json::Text(key), Json::Null] => KeyChange::remove(key.clone()),
                [Json::Text(key), value] => {
                    KeyChange::set(key.clone(), stored_setting(key, setting_of(value)))
                }
                _ => panic!("an update is a [key, value] pair"),
            },
            _ => panic!("an update is a [key, value] pair"),
        })
        .collect()
}

fn refused(refusal: impl std::fmt::Display) -> String {
    format!("<refused: {refusal}>")
}

fn new_node_of(args: &Json) -> NewNode {
    let text = |key: &str| args.text(key).map(str::to_string);
    let display_names = match args.get("localeLabels") {
        Some(Json::Object(labels)) => labels
            .iter()
            .filter_map(|(locale, name)| match name {
                Json::Text(name) => Some((format!("display_{locale}"), name.trim().to_string())),
                _ => None,
            })
            .collect(),
        _ => Vec::new(),
    };
    NewNode {
        slug: text("slug").unwrap_or_default(),
        kind: text("kind").unwrap_or_default(),
        title: text("title").unwrap_or_default(),
        domain: text("domain"),
        display_names,
        created_by: text("createdBy").unwrap_or_default(),
        ..NewNode::default()
    }
}

/// What vault-edit writes for one case.
fn replayed(case: &Json, inputs: &Json) -> String {
    let input = || {
        let name = case.text("input").expect("a case names its input");
        inputs.text(name).expect("the named input exists")
    };
    match case.text("op").expect("a case has an op") {
        "frontmatter" | "relation" => {
            let changes = key_changes(case.get("updates").expect("updates"));
            edit_frontmatter(input(), &changes).unwrap_or_else(refused)
        }
        "body" => replace_body(input(), case.text("body").expect("a body")).unwrap_or_else(refused),
        "newNode" => {
            let args = case.get("args").expect("args");
            let uid = args.text("uid").expect("a uid");
            let fields = new_node_fields(&new_node_of(args), uid).expect("a creatable kind");
            new_file(fields.entries(), case.text("body").expect("a body"))
        }
        other => panic!("unknown op {other}"),
    }
}

fn golden() -> Json {
    json::parse(include_str!(
        "../../../../tests/fixtures/editor-save-golden.json"
    ))
}

/// One known way vault-edit's bytes differ from the TypeScript editor's: in a case it names, the
/// Rust output holds `rust` where the TypeScript output holds `ts`, and nothing else differs.
struct Known {
    /// `edit` (a frontmatter or relation save), `body` or `newNode`.
    op: &'static str,
    name: &'static str,
    ts: &'static str,
    rust: &'static str,
}

const REFUSED_UNCLOSED: &str = "<refused: the frontmatter opens with --- and never closes, so no line of it can be changed safely. Close it with a --- line, then retry.>";

/// Every known difference, one byte pair each. A case passes when swapping some of these fragments
/// (`rust` for `ts`, first occurrence, in list order) turns the Rust bytes into the TypeScript bytes.
/// Both outputs end in `END_OF_FILE` while they are compared, so a fragment can name the file's end.
const KNOWN: &[Known] = &[
    Known {
        op: "edit",
        name: "graph list order: patch_concept sorts a relation list, the editor writes it as given",
        ts: "relates: [elements/z, elements/a]",
        rust: "relates: [elements/a, elements/z]",
    },
    Known {
        op: "edit",
        name: "multi-line value: the editor writes one escaped quoted line, vault-edit a |- block",
        ts: "note: \"first line\\nsecond line\"",
        rust: "note: |-\n  first line\n  second line",
    },
    Known {
        op: "edit",
        name: "multi-line value: the editor writes one escaped quoted line, vault-edit a |- block",
        ts: "note: \"first line\\nsecond line\"",
        rust: "note: |-\r\n  first line\r\n  second line",
    },
    Known {
        op: "edit",
        name: "frontmatter edit, gap after the fence: the editor writes one blank line, vault-edit keeps the file's",
        ts: "\n---\n\n\u{0}",
        rust: "\n---\n\u{0}",
    },
    Known {
        op: "edit",
        name: "frontmatter edit, gap after the fence: the editor writes one blank line, vault-edit keeps the file's",
        ts: "\n---\n\nBody",
        rust: "\n---\nBody",
    },
    Known {
        op: "edit",
        name: "frontmatter edit, gap after the fence: the editor writes one blank line, vault-edit keeps the file's",
        ts: "\n---\n\n\u{0}",
        rust: "\n---\u{0}",
    },
    Known {
        op: "edit",
        name: "frontmatter edit, gap after the fence: the editor writes one blank line, vault-edit keeps the file's",
        ts: "\n---\n\nBody",
        rust: "\n---\n\n\n\nBody",
    },
    Known {
        op: "edit",
        name: "frontmatter edit on a file without one: vault-edit drops the text's leading blank lines",
        ts: "---\n\n\n\n# Heading",
        rust: "---\n\n# Heading",
    },
    Known {
        op: "edit",
        name: "nested key: vault-edit refuses a key the vault reads from an indented line, the editor writes a margin key",
        ts: "---\ntitle: Renamed note\nblocks:\n  - id: due\n    kind: start\n    when: promise-nears-due\n    days: 2\n  - id: record\n    kind: read\n    what: record-around\n  - id: reminder\n    kind: ai-step\n    title: 짧은 알림 쓰기",
        rust: "<refused: line 13 of the frontmatter writes `title` indented, and the vault reads that line as the top-level `title`, so this change would not be what a read shows. Move that line to the left margin, or rename the nested key, then retry.>",
    },
    Known {
        op: "edit",
        name: "unclosed frontmatter, edit: vault-edit refuses, the editor writes a new block above the whole file",
        ts: "---\ntitle: Renamed note\nstatus: draft\n---\n\n---\nslug: elements/open\nkind: element\ntitle: Open\n\nBody\n",
        rust: REFUSED_UNCLOSED,
    },
    Known {
        op: "body",
        name: "unclosed frontmatter, body: vault-edit refuses, the editor replaces the whole file",
        ts: "# New body\n\nText.\n",
        rust: REFUSED_UNCLOSED,
    },
    Known {
        op: "body",
        name: "body without frontmatter: vault-edit adds an empty block, the editor writes the body alone",
        ts: "",
        rust: "---\n---\n\n",
    },
    Known {
        op: "body",
        name: "body end: the editor ends the file with one line ending, vault-edit writes the body as given",
        ts: "Text.\n\u{0}",
        rust: "Text.\u{0}",
    },
    Known {
        op: "body",
        name: "body end: the editor ends the file with one line ending, vault-edit writes the body as given",
        ts: "Text.\r\n\u{0}",
        rust: "Text.\u{0}",
    },
    Known {
        op: "body",
        name: "body edges: the editor trims spaces and blank lines around a body, vault-edit only leading newlines",
        ts: "# Padded body\n\nText.\n",
        rust: "  # Padded body\n\nText.  \n\n",
    },
    Known {
        op: "body",
        name: "body edges: the editor trims spaces and blank lines around a body, vault-edit only leading newlines",
        ts: "# Padded body\r\n\r\nText.\r\n",
        rust: "  # Padded body\r\n\r\nText.  \r\n\r\n",
    },
    Known {
        op: "body",
        name: "empty body: the editor ends at the closing fence, vault-edit adds a blank line",
        ts: "\n---\n\u{0}",
        rust: "\n---\n\n\u{0}",
    },
    Known {
        op: "body",
        name: "empty body: the editor ends at the closing fence, vault-edit adds a blank line",
        ts: "\r\n---\r\n\u{0}",
        rust: "\r\n---\r\n\r\n\u{0}",
    },
    Known {
        op: "newNode",
        name: "new node: vault-edit writes the kind's empty default lists",
        ts: "",
        rust: "domains: []\ncapabilities: []\nelements: []\n",
    },
    Known {
        op: "newNode",
        name: "new node: vault-edit writes the kind's empty default lists",
        ts: "",
        rust: "capabilities: []\n",
    },
    Known {
        op: "newNode",
        name: "new node: vault-edit writes the kind's empty default lists",
        ts: "",
        rust: "elements: []\n",
    },
    Known {
        op: "newNode",
        name: "new node: the editor writes domain before title and labels, vault-edit after them",
        ts: "domain: domains/billing\ntitle: \"Pay: by card\"\n",
        rust: "title: \"Pay: by card\"\ndomain: domains/billing\n",
    },
    Known {
        op: "newNode",
        name: "new node: the editor writes domain before title and labels, vault-edit after them",
        ts: "domain: domains/billing\ntitle: Card form\ndisplay_de: Kartenmaske für Zahlungen\ndisplay_en: Card form\n",
        rust: "title: Card form\ndisplay_de: Kartenmaske für Zahlungen\ndisplay_en: Card form\ndomain: domains/billing\n",
    },
    Known {
        op: "newNode",
        name: "new node: the editor writes domain before title and labels, vault-edit after them",
        ts: "domain: Billing\ntitle: \"Quote \\\"this\\\"\"\n",
        rust: "title: \"Quote \\\"this\\\"\"\ndomain: Billing\n",
    },
    Known {
        op: "newNode",
        name: "new node domain: the editor slugifies a bare domain, vault-edit writes it as given",
        ts: "domain: billing\n",
        rust: "domain: Billing\n",
    },
    Known {
        op: "newNode",
        name: "new node without an author: the editor omits created_by, vault-edit writes it empty",
        ts: "",
        rust: "created_by: \n",
    },
];

const MOST_FRAGMENTS_PER_CASE: usize = 4;
const END_OF_FILE: char = '\u{0}';

/// The entries of `KNOWN` for `op` that turn `rust` into `ts`, fewest first; `None` when none do.
/// O(C(k, 4) × output) for the k entries whose fragment occurs in the output.
fn explanation(op: &str, ts: &str, rust: &str) -> Option<Vec<usize>> {
    if ts == rust {
        return Some(Vec::new());
    }
    let of_op = |at: &usize| KNOWN[*at].op == op;
    if rust.starts_with("<refused:") {
        return (0..KNOWN.len())
            .filter(of_op)
            .find(|&at| KNOWN[at].rust == rust)
            .map(|at| vec![at]);
    }
    let applicable: Vec<usize> = (0..KNOWN.len())
        .filter(of_op)
        .filter(|&at| !KNOWN[at].rust.starts_with("<refused:") && rust.contains(KNOWN[at].rust))
        .collect();
    for size in 1..=MOST_FRAGMENTS_PER_CASE.min(applicable.len()) {
        let mut picked: Vec<usize> = (0..size).collect();
        loop {
            let chosen: Vec<usize> = picked.iter().map(|&at| applicable[at]).collect();
            let swapped = chosen.iter().fold(rust.to_string(), |text, &at| {
                text.replacen(KNOWN[at].rust, KNOWN[at].ts, 1)
            });
            if swapped == ts {
                return Some(chosen);
            }
            let Some(slot) = (0..size)
                .rev()
                .find(|&slot| picked[slot] < applicable.len() - size + slot)
            else {
                break;
            };
            picked[slot] += 1;
            for next in slot + 1..size {
                picked[next] = picked[next - 1] + 1;
            }
        }
    }
    None
}

#[test]
fn every_editor_save_is_vault_edit_bytes_or_a_named_difference() {
    let golden = golden();
    let inputs = golden.get("inputs").expect("inputs");
    let Some(Json::List(cases)) = golden.get("cases") else {
        panic!("the fixture has a list of cases");
    };
    let mut counts = vec![0usize; KNOWN.len()];
    let mut unnamed = Vec::new();
    for case in cases {
        let ts = case.text("output").expect("an output");
        let rust = replayed(case, inputs);
        let ended = |text: &str| {
            if text.starts_with("<refused:") {
                text.to_string()
            } else {
                format!("{text}{END_OF_FILE}")
            }
        };
        let op = match case.text("op").expect("a case has an op") {
            "frontmatter" | "relation" => "edit",
            other => other,
        };
        match explanation(op, &ended(ts), &ended(&rust)) {
            Some(used) => used.into_iter().for_each(|at| counts[at] += 1),
            None => unnamed.push(format!(
                "{}\n  ts:   {ts:?}\n  rust: {rust:?}",
                case.text("id").unwrap_or_default()
            )),
        }
    }
    let mut names: Vec<&str> = KNOWN.iter().map(|known| known.name).collect();
    names.dedup();
    for name in names {
        let count: usize = (0..KNOWN.len())
            .filter(|&at| KNOWN[at].name == name)
            .map(|at| counts[at])
            .sum();
        println!("{count:>4}  {name}");
    }
    assert!(
        unnamed.is_empty(),
        "{} of {} saves differ in a way no entry names:\n{}",
        unnamed.len(),
        cases.len(),
        unnamed.join("\n")
    );
    let stale: Vec<String> = (0..KNOWN.len())
        .filter(|&at| counts[at] == 0)
        .map(|at| {
            format!(
                "{}: {:?} -> {:?}",
                KNOWN[at].name, KNOWN[at].rust, KNOWN[at].ts
            )
        })
        .collect();
    assert!(
        stale.is_empty(),
        "entries no case uses any more:\n{}",
        stale.join("\n")
    );
}
