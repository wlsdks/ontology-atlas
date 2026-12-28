use serde_json::{Value, json};

use crate::compositions::tickets::shop_tests::Shop;

#[test]
fn a_line_is_not_needed_and_open_again_and_the_rest_is_named() {
    let shop = Shop::new();
    shop.worktree("pay");
    let number = shop.begin("pay", &["src/"]);
    shop.close(number, &[("one", "dark mode"), ("two", "names")]);
    let press = |lines: &[(&str, &str)], how: &str| {
        let lines = lines
            .iter()
            .map(|(ticket, line)| json!({ "ticket": ticket, "line": line }));
        let lines: Vec<Value> = lines.collect();
        let ended = shop.press("ticket_settle", json!({ "lines": lines, "how": how }));
        ended.unwrap()["did"]["notSettled"].take()
    };
    let open = || {
        let ticket = shop.ticket(number);
        let lines: Vec<String> = ticket
            .open_lines()
            .map(|left| left.line.to_string())
            .collect();
        lines
    };
    let both = [("T-1", "L1"), ("T-1", "L2")];
    assert_eq!(press(&both, "not-needed"), json!([]));
    assert_eq!(open(), Vec::<String>::new());
    assert_eq!(press(&[("T-1", "L1")], "undo"), json!([]));
    assert_eq!(open(), ["L1"]);
    let not = press(&[("T-1", "L2"), ("T-1", "L3"), ("T-7", "L1")], "not-needed");
    let why: Vec<&str> = not
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|line| line["why"].as_str())
        .collect();
    assert_eq!(why, ["already-settled", "gone", "gone"]);
}
