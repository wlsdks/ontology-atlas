use super::*;

#[test]
fn a_start_takes_what_was_told_lately_and_whoever_looks_asks_anew() {
    let folder = tempfile::tempdir().unwrap();
    let asked = folder.path().join("asked");
    let told = [
        r#"{"id":2,"result":{"data":[{"model":"luna","isDefault":true}]}}"#,
        r#"{"id":3,"result":{"config":{}}}"#,
        r#"{"id":4,"result":{"account":{"type":"chatgpt"}}}"#,
    ];
    let line = format!(
        "echo >> '{}'; printf '%s\\n' '{}'; cat > /dev/null",
        asked.display(),
        told.join("' '")
    );
    let models = CodexModels::by(Box::new(move |_, _| {
        let mut shell = Command::new("/bin/sh");
        shell.args(["-c", &line]);
        Some(shell)
    }));
    for (wants, many) in [
        (Wants::Lately, 1),
        (Wants::Lately, 1),
        (Wants::AsItIsNow, 2),
        (Wants::Lately, 2),
    ] {
        assert!(models.of(folder.path(), wants).is_some());
        assert_eq!(std::fs::read(&asked).unwrap().len(), many);
    }
    assert!(models.of(Path::new("/another"), Wants::Lately).is_some());
    assert_eq!(std::fs::read(&asked).unwrap().len(), 3);
}
