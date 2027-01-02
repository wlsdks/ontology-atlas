use serde_json::{Value, json};

use crate::compositions::tickets::operations::TicketsRule;
use crate::compositions::tickets::rule::RULE;
use crate::compositions::tickets::shop_tests::Shop;

fn shown(shop: &Shop) -> Value {
    shop.told::<TicketsRule>(json!({}))
}

fn add(shop: &Shop) {
    let seen = shown(shop)["seen"].take();
    let ended = shop.press("tickets_rule_add", json!({ "seen": seen }));
    assert_eq!(ended.unwrap()["kind"], "done");
}

fn take_back(shop: &Shop) -> Result<Value, &'static str> {
    let ended = shop.press("tickets_rule_take_back", json!({}));
    ended.map(|mut ended| ended["kind"].take())
}

fn text(shop: &Shop, file: &str) -> Option<String> {
    std::fs::read_to_string(shop.at("shop").join(file)).ok()
}

#[test]
fn every_text_comes_back_to_the_byte_each_time() {
    for before in [
        "",
        "# Shop",
        "# Shop\n",
        "# Shop\n\n",
        "# Shop\n\n\n",
        "# Shop\r\n\r\nBe kind.",
        "# Shop\r\n",
        "# Shop\r\n\r\n",
    ] {
        let shop = Shop::new();
        shop.write("shop", "AGENTS.md", before);
        for _ in 0..2 {
            add(&shop);
            assert_eq!(shown(&shop)["takesBackFrom"], json!(["AGENTS.md"]));
            assert_eq!(take_back(&shop), Ok(json!("done")));
            assert_eq!(text(&shop, "AGENTS.md").as_deref(), Some(before));
            assert_eq!(shown(&shop)["takesBackFrom"], json!([]));
        }
        assert_eq!(take_back(&shop), Err("tickets-rule-nothing-added"));
    }
}

#[test]
fn a_file_the_press_made_goes_and_the_one_beside_it_is_as_before() {
    let shop = Shop::new();
    shop.write("shop", "CLAUDE.md", "# Claude\n");
    add(&shop);
    let both = json!(["AGENTS.md", "CLAUDE.md"]);
    assert_eq!(shown(&shop)["takesBackFrom"], both);
    assert_eq!(take_back(&shop), Ok(json!("done")));
    assert_eq!(text(&shop, "AGENTS.md"), None);
    assert_eq!(text(&shop, "CLAUDE.md").as_deref(), Some("# Claude\n"));
    assert_eq!(shown(&shop)["files"], both);
}

#[test]
fn what_was_written_since_stays() {
    for (before, now, left) in [
        (None, format!("{RULE}\nBe kind.\n"), "Be kind.\n"),
        (
            Some("# Shop\n"),
            format!("# Our shop\n\n{RULE}\nBe kind.\n"),
            "# Our shop\n\nBe kind.\n",
        ),
        (
            Some("# Shop\n"),
            format!("# Our shop\n\n{RULE}"),
            "# Our shop\n",
        ),
    ] {
        let shop = Shop::new();
        if let Some(before) = before {
            shop.write("shop", "AGENTS.md", before);
        }
        add(&shop);
        shop.write("shop", "AGENTS.md", &now);
        assert_eq!(take_back(&shop), Ok(json!("done")));
        assert_eq!(text(&shop, "AGENTS.md").as_deref(), Some(left));
    }
}

#[test]
fn a_rule_that_was_reworded_or_that_stood_there_already_is_not_taken() {
    let shop = Shop::new();
    shop.write("shop", "AGENTS.md", RULE);
    assert_eq!(shown(&shop)["takesBackFrom"], json!([]));
    assert_eq!(take_back(&shop), Err("tickets-rule-nothing-added"));

    let shop = Shop::new();
    add(&shop);
    let own = RULE.replace("needs none", "needs one too");
    shop.write("shop", "AGENTS.md", &own);
    assert_eq!(shown(&shop)["takesBackFrom"], json!([]));
    assert_eq!(take_back(&shop), Err("tickets-rule-nothing-added"));
    assert_eq!(text(&shop, "AGENTS.md"), Some(own));
}

#[cfg(unix)]
#[test]
fn a_file_that_was_led_out_of_the_repository_since_is_not_written() {
    let shop = Shop::new();
    add(&shop);
    shop.write("elsewhere", "notes.md", RULE);
    std::fs::remove_file(shop.at("shop/AGENTS.md")).unwrap();
    std::os::unix::fs::symlink(shop.at("elsewhere/notes.md"), shop.at("shop/AGENTS.md")).unwrap();
    assert_eq!(take_back(&shop), Err("tickets-rule-nothing-added"));
    assert_eq!(text(&shop, "../elsewhere/notes.md").as_deref(), Some(RULE));
}

#[test]
fn each_worktree_gets_its_own_undo() {
    let shop = Shop::new();
    shop.write("shop", "AGENTS.md", "# Shop\n");
    shop.worktree("pay");
    shop.write("pay", "AGENTS.md", "# Pay\n");
    for folder in ["shop", "pay"] {
        let seen = shop.told_of::<TicketsRule>(folder, json!({}))["seen"].take();
        let ended = shop.press_in(folder, "tickets_rule_add", json!({ "seen": seen }));
        assert_eq!(ended.unwrap()["kind"], "done");
    }
    let ended = shop.press_in("pay", "tickets_rule_take_back", json!({}));
    assert_eq!(ended.unwrap()["kind"], "done");
    assert_eq!(text(&shop, "../pay/AGENTS.md").as_deref(), Some("# Pay\n"));
    assert!(text(&shop, "AGENTS.md").unwrap().ends_with(RULE));
    assert_eq!(take_back(&shop), Ok(json!("done")));
    assert_eq!(text(&shop, "AGENTS.md").as_deref(), Some("# Shop\n"));
}

#[test]
fn a_file_with_other_words_by_now_is_named_and_can_be_taken_later() {
    let shop = Shop::new();
    shop.write("shop", "CLAUDE.md", "# Claude\n");
    add(&shop);
    let added = text(&shop, "CLAUDE.md").unwrap();
    shop.write(
        "shop",
        "CLAUDE.md",
        &added.replace("needs none", "needs one"),
    );
    let ended = shop.press("tickets_rule_take_back", json!({})).unwrap();
    assert_eq!(
        ended["did"],
        json!({ "from": ["AGENTS.md"], "left": ["CLAUDE.md"] })
    );
    shop.write("shop", "CLAUDE.md", &added);
    assert_eq!(shown(&shop)["takesBackFrom"], json!(["CLAUDE.md"]));
    assert_eq!(take_back(&shop), Ok(json!("done")));
    assert_eq!(text(&shop, "CLAUDE.md").as_deref(), Some("# Claude\n"));
}

#[cfg(unix)]
#[test]
fn one_file_under_both_names_by_now_is_written_once_and_never_removed() {
    for (before, left) in [(None, ""), (Some("# Shop\n"), "# Shop\n")] {
        let shop = Shop::new();
        if let Some(before) = before {
            shop.write("shop", "AGENTS.md", before);
        }
        shop.write("shop", "CLAUDE.md", "# Claude\n");
        add(&shop);
        std::fs::remove_file(shop.at("shop/CLAUDE.md")).unwrap();
        std::os::unix::fs::symlink("AGENTS.md", shop.at("shop/CLAUDE.md")).unwrap();
        let ended = shop.press("tickets_rule_take_back", json!({})).unwrap();
        assert_eq!(ended["did"], json!({ "from": ["AGENTS.md"], "left": [] }));
        assert_eq!(text(&shop, "AGENTS.md").as_deref(), Some(left));
    }
}
