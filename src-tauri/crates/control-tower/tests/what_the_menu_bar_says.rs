//! What the menu bar says as readings come, fail and come again.

use atlas_contract::{Count, Moment};
use control_tower::{
    Agent, AgentId, Answer, Doing, IconState, NotRead, Sentence, Source, Standing, Tower,
};

fn at(seconds: i64) -> Moment {
    Moment::at_epoch_ms(1_798_000_000_000 + seconds * 1000).expect("a moment that can be written")
}

fn agent(id: &str, project: &str, doing: Doing) -> Agent {
    Agent {
        id: AgentId(id.to_string()),
        project: project.to_string(),
        title: None,
        doing,
    }
}

fn sessions() -> Tower {
    Tower::of([Source::Sessions])
}

fn waits(count: u64) -> (IconState, Sentence) {
    let count = Count::of(count);
    (
        IconState::NeedsYou { waits: count },
        Sentence::Waits { count },
    )
}

fn said(answer: &Answer) -> (IconState, Sentence) {
    (answer.icon, answer.sentence)
}

fn order(answer: &Answer) -> Vec<(&str, Vec<&str>)> {
    let projects = answer.projects.iter();
    let named = projects.map(|project| {
        let rows = project.rows.iter().map(|row| row.agent.as_str());
        (project.name.as_str(), rows.collect())
    });
    named.collect()
}

#[test]
fn a_wait_in_the_project_that_is_not_in_front_is_shown_with_its_project() {
    let mut tower = sessions();
    let read = vec![
        agent("1", "atlas", Doing::Works),
        agent("2", "shop", Doing::WaitsForLeave),
        agent("3", "atlas", Doing::Replied),
    ];
    tower.read(Source::Sessions, Ok(read), at(0));
    let answer = tower.answer();
    assert_eq!(said(&answer), waits(1));
    assert_eq!(
        order(&answer),
        [("shop", vec!["2"]), ("atlas", vec!["1", "3"])]
    );
}

#[test]
fn a_list_that_fails_twice_is_trouble_and_never_nothing_waits() {
    for before in [
        vec![],
        vec![agent("1", "atlas", Doing::Works)],
        vec![agent("1", "atlas", Doing::WaitsForAnswer)],
    ] {
        let mut tower = sessions();
        tower.read(Source::Sessions, Ok(before.clone()), at(0));
        let first = tower.answer();
        tower.read(Source::Sessions, Err(NotRead), at(10));
        assert_eq!(tower.answer(), first, "one failure changes nothing yet");
        tower.read(Source::Sessions, Err(NotRead), at(20));
        let answer = tower.answer();
        let last_read_at = Some(at(0));
        assert_eq!(
            said(&answer),
            (IconState::Trouble, Sentence::Lost { last_read_at })
        );
        let rows = answer.projects.iter().flat_map(|project| &project.rows);
        let standings: Vec<Standing> = rows.map(|row| row.standing).collect();
        assert_eq!(
            standings,
            vec![Standing::LastSeen { at: at(0) }; before.len()]
        );
    }
}

#[test]
fn a_reading_that_comes_again_is_believed_at_once() {
    let mut tower = sessions();
    for second in [0, 10, 20] {
        tower.read(Source::Sessions, Err(NotRead), at(second));
    }
    let last_read_at = None;
    assert_eq!(
        said(&tower.answer()),
        (IconState::Trouble, Sentence::Lost { last_read_at })
    );
    tower.read(Source::Sessions, Ok(vec![]), at(30));
    assert_eq!(said(&tower.answer()), (IconState::Quiet, Sentence::Quiet));
}

#[test]
fn a_wait_that_is_known_is_told_though_another_reading_is_lost() {
    let mut tower = Tower::of([Source::Sessions, Source::Chats]);
    let chat = agent("chat", "atlas", Doing::WaitsForLeave);
    tower.read(Source::Chats, Ok(vec![chat]), at(0));
    for second in [0, 10] {
        tower.read(Source::Sessions, Err(NotRead), at(second));
    }
    assert_eq!(said(&tower.answer()), waits(1));
}

#[test]
fn nothing_is_called_quiet_before_every_source_was_read() {
    let mut tower = Tower::of([Source::Sessions, Source::Chats]);
    assert_eq!(tower.answer().sentence, Sentence::NotReadYet);
    let works = agent("chat", "atlas", Doing::Works);
    tower.read(Source::Chats, Ok(vec![works]), at(0));
    let answer = tower.answer();
    assert_eq!(said(&answer), (IconState::Working, Sentence::NotReadYet));
    tower.read(Source::Sessions, Ok(vec![]), at(1));
    let count = Count::of(1);
    assert_eq!(
        said(&tower.answer()),
        (IconState::Working, Sentence::Works { count })
    );
}

#[test]
fn since_is_kept_while_an_agent_does_the_same_and_begins_anew_when_it_does_another() {
    let mut tower = sessions();
    let since = |tower: &Tower| tower.answer().projects[0].rows[0].since_at;
    for (second, doing, expected) in [
        (0, Doing::Works, 0),
        (10, Doing::WaitsForLeave, 10),
        (400, Doing::WaitsForLeave, 10),
        (410, Doing::Works, 410),
    ] {
        tower.read(
            Source::Sessions,
            Ok(vec![agent("1", "atlas", doing)]),
            at(second),
        );
        assert_eq!(since(&tower), at(expected), "at {second} s");
    }
}

#[test]
fn the_longest_wait_stands_first_and_then_the_last_change() {
    let mut tower = sessions();
    let mut agents = Vec::new();
    for (second, id, doing) in [
        (0, "old work", Doing::Works),
        (10, "old wait", Doing::WaitsForAnswer),
        (20, "new wait", Doing::WaitsForLeave),
        (30, "new work", Doing::Replied),
    ] {
        agents.push(agent(id, "atlas", doing));
        tower.read(Source::Sessions, Ok(agents.clone()), at(second));
    }
    let answer = tower.answer();
    assert_eq!(said(&answer), waits(2));
    assert_eq!(
        order(&answer),
        [(
            "atlas",
            vec!["old wait", "new wait", "new work", "old work"]
        )]
    );
}

#[test]
fn an_agent_that_failed_is_trouble_until_it_is_gone() {
    let mut tower = sessions();
    let failed = vec![
        agent("1", "atlas", Doing::Failed),
        agent("2", "atlas", Doing::Works),
    ];
    tower.read(Source::Sessions, Ok(failed), at(0));
    let count = Count::of(1);
    assert_eq!(
        said(&tower.answer()),
        (IconState::Trouble, Sentence::Failed { count })
    );
    tower.read(Source::Sessions, Ok(vec![]), at(10));
    assert_eq!(said(&tower.answer()), (IconState::Quiet, Sentence::Quiet));
}
