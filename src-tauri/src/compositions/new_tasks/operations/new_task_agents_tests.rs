use super::agents;

#[test]
fn new_task_agents_says_which_are_here_and_how_each_other_gets_here() {
    let told = agents(|command| command == "agy");
    let here: Vec<_> = told.iter().map(|one| (&*one.id.0, one.is_here)).collect();
    let expected = [
        ("copilot", false),
        ("opencode", false),
        ("antigravity", true),
    ];
    assert_eq!(here, expected);
    for agent in told {
        assert!(!agent.install.contains(['\n', '\r']), "{}", agent.install);
        assert!(agent.install_page.starts_with("https://"));
    }
}
