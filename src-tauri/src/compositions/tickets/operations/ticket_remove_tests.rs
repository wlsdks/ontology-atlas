use serde_json::json;

use crate::compositions::tickets::shop_tests::Shop;

#[test]
fn a_ticket_is_removed_and_put_back_as_it_was_and_its_branch_stays() {
    let shop = Shop::new();
    shop.worktree("pay");
    let number = shop.begin("pay", &["src/"]);
    let before = shop.text(number);
    let press = |number: &str, how: &str| {
        let ended = shop.press("ticket_remove", json!({ "number": number, "how": how }));
        ended.map(|ended| ended["kind"].as_str().unwrap().to_string())
    };
    assert_eq!(press("T-1", "put-back"), Err("ticket-not-there"));
    assert_eq!(press("T-1", "remove"), Ok("done".into()));
    assert!(!shop.store().file_of(number).exists());
    assert_eq!(press("T-1", "remove"), Err("ticket-not-there"));
    assert_eq!(press("T-1", "put-back"), Ok("done".into()));
    assert_eq!(shop.text(number), before);
    assert_eq!(press("T-1", "put-back"), Err("ticket-not-there"), "once");
    shop.git("shop", &["rev-parse", "--verify", "refs/heads/pay"]);
    shop.edit(number, |text| text.replace("ticket/v1", "ticket/v2"));
    assert_eq!(press("T-1", "remove"), Err("ticket-newer"));
    shop.edit(number, |_| "no ticket".into());
    assert_eq!(press("T-1", "remove"), Err("ticket-damaged"));
    assert_eq!(shop.text(number), "no ticket");
}
