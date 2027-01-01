//! Keys of the person's in the terminal while a question stands there.

use super::*;

/// What was told of `keys`, and where between it the program had each.
fn told_of_keys(looks_at_a_key: LooksAtAKey, keys: &[&str], told: usize) -> Vec<String> {
    let did = asked_where_a_key(looks_at_a_key, |scene, _| {
        for key in keys {
            let has = || scene.kept.lock().unwrap().push(format!("has {key:?}"));
            scene.door().passes(key, has);
        }
        until("told of each", || {
            let did = scene.did();
            did.iter().filter(|one| one.starts_with("a may")).count() == told
        });
    });
    did[3..].to_vec()
}

#[test]
fn a_key_that_may_answer_goes_once_what_stands_was_looked_at() {
    let looks = vec![Duration::from_millis(60)];
    let told = told_of_keys(
        LooksAtAKey::For(Arc::new(Mutex::new(looks))),
        &["\t", "1"],
        1,
    );
    assert_eq!(told, [r#"has "\t""#, "a may go on", r#"has "1""#]);
}

#[test]
fn a_key_waits_for_a_slow_look_once_and_not_again_until_one_was_quick() {
    let slow = Duration::from_millis(600);
    let quick = Duration::ZERO;
    let looks = LooksAtAKey::For(Arc::new(Mutex::new(vec![quick, quick, slow])));
    let did = asked_where_a_key(looks, |scene, _| {
        let passes = |key: &str| {
            let began = Instant::now();
            scene.door().passes(key, || ());
            began.elapsed()
        };
        let waited = passes("1");
        assert!(
            waited >= Duration::from_millis(250) && waited < slow,
            "{waited:?}"
        );
        // The look at the first goes on.
        let waited = passes("2");
        assert!(waited < Duration::from_millis(200), "{waited:?}");
        until("both looks", || scene.did().len() == 5);
    });
    assert_eq!(did[3..], ["a may go on", "a may go on"]);
}

#[test]
fn among_many_keys_only_the_first_few_and_each_return_are_looked_at() {
    let keys = ["x", "1", "y", "z", "\r"];
    let told = told_of_keys(LooksAtAKey::TooLate, &keys, keys.len());
    let told: Vec<&String> = told.iter().filter(|one| !one.starts_with("has")).collect();
    let (looked_at, unseen) = ("a may have gone on", "a may have gone unseen");
    assert_eq!(told, [looked_at, looked_at, looked_at, unseen, looked_at]);
}

#[test]
fn a_key_waits_for_no_call_that_writes_nothing() {
    let scene = Scene::new(ByName {
        never_says_no: true,
        begins_after: Duration::from_secs(3),
        ..ByName::default()
    });
    scene.prompt("read");
    let read = call("a", "Read");
    scene.tells(&read);
    until("its step", || scene.step("a").is_some());
    let mut hook = scene.starts(&asks_about(&read));
    asked(&scene);
    let pressed = Instant::now();
    scene.door().passes("1", || ());
    let waited = pressed.elapsed();
    assert!(waited < Duration::from_millis(200), "{waited:?}");
    assert!(scene.did().is_empty(), "whoever looks was busy meanwhile");
    hook.kill().unwrap();
    hook.wait().unwrap();
}
