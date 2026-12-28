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
fn the_rule_stands_after_what_the_only_file_there_says_in_its_line_ends() {
    let shop = Shop::new();
    shop.write("shop", "CLAUDE.md", "# Shop\r\n\r\nBe kind.");
    let seen = shown(&shop);
    assert_eq!(
        (&seen["files"], &seen["isNew"]),
        (&json!(["CLAUDE.md"]), &json!(false))
    );
    assert_eq!(add(&shop, &seen), Ok(json!("done")));
    let rule = RULE.replace('\n', "\r\n");
    let whole = format!("# Shop\r\n\r\nBe kind.\r\n\r\n{rule}");
    assert_eq!(text(&shop, "CLAUDE.md"), whole);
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
