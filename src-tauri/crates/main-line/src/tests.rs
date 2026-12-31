use super::*;

fn line_of(named: Option<&str>, tips: &[(&str, &str)]) -> Option<MainLine> {
    MainLine::first_there(named.map(str::to_string), |name| {
        let found = tips.iter().find(|(known, _)| *known == name);
        found.map(|(_, tip)| (*tip).to_string())
    })
}

#[test]
fn the_branch_origin_names_goes_before_the_usual_names_where_it_is_anywhere() {
    let both = [
        ("refs/heads/main", "a"),
        ("refs/remotes/origin/develop", "b"),
    ];
    let named = line_of(Some("develop"), &both).unwrap();
    assert_eq!((named.branch.as_str(), named.here), ("develop", None));
    assert_eq!(line_of(None, &both).unwrap().branch, "main");
    assert_eq!(line_of(Some("gone"), &both).unwrap().branch, "main");
    assert_eq!(
        line_of(None, &[("refs/heads/master", "c")]).unwrap().branch,
        "master"
    );
    assert_eq!(line_of(None, &[("refs/heads/topic", "d")]), None);
}

#[test]
fn both_sides_of_main_count_where_they_stand_apart() {
    let apart = line_of(
        None,
        &[("refs/heads/main", "a"), ("refs/remotes/origin/main", "b")],
    )
    .unwrap();
    assert_eq!(apart.tips(), ["a", "b"]);
    assert_eq!(
        apart.names(),
        ["refs/heads/main", "refs/remotes/origin/main"]
    );
    let together = line_of(
        None,
        &[("refs/heads/main", "a"), ("refs/remotes/origin/main", "a")],
    )
    .unwrap();
    assert_eq!(together.tips(), ["a"]);
    let fetched = line_of(None, &[("refs/remotes/origin/main", "b")]).unwrap();
    assert_eq!(fetched.name_here(), None);
    assert_eq!(
        fetched.name_on_origin().as_deref(),
        Some("refs/remotes/origin/main")
    );
}

#[test]
fn a_git_that_failed_is_not_an_origin_that_names_none() {
    let named = |answer: Result<Option<&str>, ()>| {
        named_by_origin(|_: &[&str]| answer.map(|it| it.map(str::to_string)))
    };
    assert_eq!(
        named(Ok(Some("refs/remotes/origin/develop\n"))),
        Ok(Some("develop".to_string()))
    );
    assert_eq!(named(Ok(None)), Ok(None));
    assert_eq!(named(Err(())), Err(()));
}
