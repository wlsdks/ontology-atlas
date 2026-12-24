use super::Layout;

const ODD: &str = "{ \"a\" :1,\r\n\t\"b\":\t[ ] ,\"a\": { \"deep\":[1 , 2] }\n}";

#[test]
fn a_text_taken_apart_and_put_together_is_the_same_text() {
    for text in [ODD, "{}", "{ \n }", "{\"\\u0061\":1e999}"] {
        assert_eq!(Layout::object(text, "").unwrap().to_string(), text);
    }
    for text in ["[]", "[ ]", "[1 ,\n 2\n]", "[[],{},\"],\"]"] {
        assert_eq!(Layout::list(text, "").unwrap().to_string(), text);
    }
    assert!(Layout::list(ODD, "").is_none() && Layout::object("[]", "").is_none());
    assert!(Layout::object("{} ,", "").is_none());
}

#[test]
fn a_key_that_stands_twice_is_its_last_one() {
    let mut odd = Layout::object(ODD, "").unwrap();
    assert_eq!(odd.get("a"), Some("{ \"deep\":[1 , 2] }"));
    odd.set("a", "2".into());
    assert_eq!(odd.to_string(), "{ \"a\" :1,\r\n\t\"b\":\t[ ] ,\"a\": 2\n}");
    odd.unset("a");
    assert_eq!(odd.to_string(), "{\r\n\t\"b\":\t[ ]\n}");
}

#[test]
fn a_new_item_is_spaced_as_the_last_one() {
    let crlf = "[\r\n\t1,\r\n\t2\r\n]";
    let mut list = Layout::list(crlf, "").unwrap();
    let value = list.write(&["x"]);
    list.fill(&[false, false], vec![value]);
    assert_eq!(
        list.to_string(),
        "[\r\n\t1,\r\n\t2,\r\n\t[\r\n\t  \"x\"\r\n\t]\r\n]"
    );

    let mut empty = Layout::list("[ ]", "\n  ").unwrap();
    empty.fill(&[], vec!["1".into(), "2".into()]);
    assert_eq!(empty.to_string(), "[\n    1,\n    2\n  ]");

    let mut line = Layout::object("{\"a\":1}", "").unwrap();
    line.set("b", line.write(&[1, 2]));
    assert_eq!(line.to_string(), "{\"a\":1,\"b\":[1,2]}");
}

#[test]
fn values_take_the_places_of_ours_and_the_rest_stays() {
    let filled = |values: &[&str]| {
        let mut list = Layout::list("[1, null, 2 ]", "").unwrap();
        list.fill(
            &[true, false, true],
            values.iter().map(|value| (*value).to_owned()).collect(),
        );
        list.to_string()
    };
    assert_eq!(filled(&["7", "8"]), "[7, null, 8 ]");
    assert_eq!(filled(&["7"]), "[7, null ]");
    assert_eq!(filled(&[]), "[ null ]");
    assert_eq!(filled(&["7", "8", "9"]), "[7, null, 8,9 ]");
}
