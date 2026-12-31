use serde_json::{Value, json};

use crate::compositions::tickets::operations::TicketsRule;
use crate::compositions::tickets::rule::RULE;
use crate::compositions::tickets::shop_tests::Shop;

fn shown(shop: &Shop) -> Value {
    shop.told::<TicketsRule>(json!({}))
}

fn add(shop: &Shop, shown: &Value) -> Result<Value, &'static str> {
    let ended = shop.press("tickets_rule_add", json!({ "seen": shown["seen"] }));
    ended.map(|mut ended| ended["kind"].take())
}

fn text(shop: &Shop, file: &str) -> String {
    std::fs::read_to_string(shop.at("shop").join(file)).unwrap()
}

#[test]
fn the_rule_makes_the_file_and_is_added_once() {
    let shop = Shop::new();
    let before = shown(&shop);
    assert_eq!(
        (&before["files"], &before["isNew"], &before["havingIt"]),
        (&json!(["AGENTS.md"]), &json!(true), &json!([]))
    );
    assert_eq!(add(&shop, &before), Ok(json!("done")));
    assert_eq!(text(&shop, "AGENTS.md"), RULE);
    assert_eq!(before["text"], RULE);
    let after = shown(&shop);
    assert_eq!(
        (&after["files"], &after["isNew"], &after["havingIt"]),
        (&json!([]), &json!(false), &json!(["AGENTS.md"]))
    );
    assert_eq!(add(&shop, &after), Err("tickets-rule-already-there"));
    assert_eq!(text(&shop, "AGENTS.md"), RULE);
}

#[test]
fn a_rule_in_the_projects_own_words_is_shown_as_it_stands_there() {
    let there = |text: &str| {
        let shop = Shop::new();
        shop.write("shop", "AGENTS.md", text);
        shown(&shop)["linesThere"].take()
    };
    assert_eq!(there("# Shop\n\nBe kind.\n"), Value::Null);
    let own = "# Shop\r\n\r\nWork begins with\r\n`start_ticket`, always.\r\n\r\nBe kind.\r\n";
    assert_eq!(
        there(own),
        json!("Work begins with\n`start_ticket`, always.")
    );
    assert_eq!(there("call start_ticket"), json!("call start_ticket"));
    let long = format!(
        "{}`start_ticket` first\n{}",
        "a line\n".repeat(40),
        "after\n".repeat(40)
    );
    let lines = there(&long);
    let lines: Vec<&str> = lines.as_str().unwrap().lines().collect();
    assert_eq!((lines.len(), lines[0]), (12, "`start_ticket` first"));
}

#[test]
fn a_lone_claude_md_gets_the_rule_in_its_line_ends_and_an_agents_md_beside_it() {
    let shop = Shop::new();
    shop.write("shop", "CLAUDE.md", "# Shop\r\n\r\nBe kind.");
    let seen = shown(&shop);
    assert_eq!(
        (&seen["files"], &seen["isNew"]),
        (&json!(["AGENTS.md", "CLAUDE.md"]), &json!(false))
    );
    assert_eq!(add(&shop, &seen), Ok(json!("done")));
    assert_eq!(text(&shop, "AGENTS.md"), RULE);
    let rule = RULE.replace('\n', "\r\n");
    let whole = format!("# Shop\r\n\r\nBe kind.\r\n\r\n{rule}");
    assert_eq!(text(&shop, "CLAUDE.md"), whole);
}

#[test]
fn an_agents_md_is_still_made_where_a_lone_claude_md_has_the_rule_or_imports_it() {
    for (claude, having_it) in [(RULE, json!(["CLAUDE.md"])), ("@AGENTS.md\n", json!([]))] {
        let shop = Shop::new();
        shop.write("shop", "CLAUDE.md", claude);
        let seen = shown(&shop);
        assert_eq!(
            (&seen["files"], &seen["isNew"], &seen["havingIt"]),
            (&json!(["AGENTS.md"]), &json!(true), &having_it)
        );
        assert_eq!(add(&shop, &seen), Ok(json!("done")));
        assert_eq!(text(&shop, "AGENTS.md"), RULE);
        assert_eq!(text(&shop, "CLAUDE.md"), claude);
        assert_eq!(shown(&shop)["files"], json!([]));
    }
}

#[cfg(unix)]
#[test]
fn a_link_is_named_by_the_file_it_leads_to_and_another_target_is_another_file() {
    let shop = Shop::new();
    let link = shop.at("shop/AGENTS.md");
    let to = |target: &str| std::os::unix::fs::symlink(target, &link).unwrap();
    shop.write("shop", "docs/agents.md", "# Theirs\n");
    shop.write("shop", "docs/others.md", "# Theirs\n");
    to("docs/agents.md");
    let seen = shown(&shop);
    assert_eq!(seen["files"], json!(["docs/agents.md"]));

    std::fs::remove_file(&link).unwrap();
    to("docs/others.md");
    assert_eq!(add(&shop, &seen), Err("tickets-rule-file-changed"));
    let seen = shown(&shop);
    assert_eq!(seen["files"], json!(["docs/others.md"]));
    assert_eq!(add(&shop, &seen), Ok(json!("done")));
    assert_eq!(shown(&shop)["havingIt"], json!(["docs/others.md"]));
    assert_eq!(text(&shop, "docs/agents.md"), "# Theirs\n");
    assert_eq!(text(&shop, "docs/others.md"), format!("# Theirs\n\n{RULE}"));
    assert!(link.is_symlink());
}

#[test]
fn each_file_an_agent_reads_by_itself_gets_the_rule() {
    let shop = Shop::new();
    shop.write("shop", "AGENTS.md", "# Theirs\n");
    shop.write("shop", "CLAUDE.md", "# Claude\n\nAs `@AGENTS.md` says.\n");
    let both = shown(&shop);
    assert_eq!(both["files"], json!(["AGENTS.md", "CLAUDE.md"]));

    // As a program leaves them that ended between the two.
    shop.write("shop", "AGENTS.md", &format!("# Theirs\n\n{RULE}"));
    assert_eq!(add(&shop, &both), Err("tickets-rule-file-changed"));
    let one = shown(&shop);
    assert_eq!(
        (&one["files"], &one["havingIt"]),
        (&json!(["CLAUDE.md"]), &json!(["AGENTS.md"]))
    );
    assert_eq!(add(&shop, &one), Ok(json!("done")));
    let claude = format!("# Claude\n\nAs `@AGENTS.md` says.\n\n{RULE}");
    assert_eq!(text(&shop, "CLAUDE.md"), claude);
    assert_eq!(text(&shop, "AGENTS.md"), format!("# Theirs\n\n{RULE}"));
    let whole = shown(&shop);
    assert_eq!(
        (&whole["files"], &whole["havingIt"]),
        (&json!([]), &json!(["AGENTS.md", "CLAUDE.md"]))
    );
}

#[test]
fn one_press_adds_it_to_both() {
    let shop = Shop::new();
    shop.write("shop", "AGENTS.md", "# Theirs\n");
    shop.write("shop", "CLAUDE.md", "# Claude\n");
    assert_eq!(add(&shop, &shown(&shop)), Ok(json!("done")));
    for (file, title) in [("AGENTS.md", "# Theirs"), ("CLAUDE.md", "# Claude")] {
        assert_eq!(text(&shop, file), format!("{title}\n\n{RULE}"));
    }
}

#[test]
fn a_file_that_imports_the_other_has_what_that_one_says() {
    let shop = Shop::new();
    shop.write("shop", "AGENTS.md", "# Theirs\n");
    shop.write("shop", "CLAUDE.md", "@AGENTS.md\n\nBe kind.\n");
    let seen = shown(&shop);
    assert_eq!(seen["files"], json!(["AGENTS.md"]));
    assert_eq!(add(&shop, &seen), Ok(json!("done")));
    assert_eq!(shown(&shop)["files"], json!([]));
    assert_eq!(text(&shop, "CLAUDE.md"), "@AGENTS.md\n\nBe kind.\n");
}

#[cfg(unix)]
#[test]
fn a_file_that_is_a_link_to_the_other_is_written_once() {
    let shop = Shop::new();
    shop.write("shop", "AGENTS.md", "# Theirs\n");
    std::os::unix::fs::symlink("AGENTS.md", shop.at("shop/CLAUDE.md")).unwrap();
    let seen = shown(&shop);
    assert_eq!(seen["files"], json!(["AGENTS.md"]));
    assert_eq!(add(&shop, &seen), Ok(json!("done")));
    assert_eq!(text(&shop, "CLAUDE.md"), format!("# Theirs\n\n{RULE}"));
}

#[test]
fn a_file_that_changed_since_it_was_shown_stays_as_it_is() {
    let shop = Shop::new();
    let of_no_file = shown(&shop);
    shop.write("shop", "AGENTS.md", "# Theirs\n");
    assert_eq!(add(&shop, &of_no_file), Err("tickets-rule-file-changed"));
    let of_theirs = shown(&shop);
    shop.write("shop", "AGENTS.md", "# Theirs, edited\n");
    assert_eq!(add(&shop, &of_theirs), Err("tickets-rule-file-changed"));
    assert_eq!(text(&shop, "AGENTS.md"), "# Theirs, edited\n");
}

#[cfg(unix)]
#[test]
fn a_file_that_leads_out_of_the_repository_is_not_read_and_not_written() {
    let shop = Shop::new();
    shop.write("elsewhere", "notes.md", "theirs\n");
    std::os::unix::fs::symlink(shop.at("elsewhere/notes.md"), shop.at("shop/AGENTS.md")).unwrap();
    assert_eq!(
        shown(&shop),
        json!({ "kind": "file-unread", "file": "AGENTS.md" })
    );
    let nothing = json!({ "seen": "" });
    assert_eq!(add(&shop, &nothing), Err("tickets-rule-file-unread"));
    assert_eq!(text(&shop, "../elsewhere/notes.md"), "theirs\n");
}
